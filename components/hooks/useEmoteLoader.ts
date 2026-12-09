import { useEffect, useRef, useCallback } from 'react';
import { supportsOffscreenCanvas } from '../../utils/browserCompat';
import { createLogger } from '../../utils/logger';
import { evictLru } from '../../utils/lruCache';
import { toEmoteRequestUrl } from '../../utils/emoteUrl';
import { WorkerCallbackMap } from './types';

const log = createLogger('useEmoteLoader');
const IMAGE_LOAD_TIMEOUT_MS = 5000;
const FETCH_FALLBACK_TIMEOUT_MS = 20000;

function generateFallbackUrl(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 24;
  canvas.height = 24;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#6366f1';
    ctx.fillRect(0, 0, 24, 24);
  }
  return canvas.toDataURL();
}

export function applyHiddenImageStyles(img: HTMLImageElement) {
  img.className = 'anim-source-img';
  img.style.position = 'absolute';
  img.style.top = '0';
  img.style.left = '0';
  img.style.width = 'auto';
  img.style.height = 'auto';
  img.style.opacity = '0';
  img.style.pointerEvents = 'none';
  img.style.display = 'block';
}

export function configureImageLoading(img: HTMLImageElement) {
  img.decoding = 'async';
  img.loading = 'eager';
}

// The display src can be a short-lived object URL or a proxy path. Keep the
// successful canonical provider URL for animation detection and decoding.
const loadedEmoteSources = new WeakMap<HTMLImageElement, string>();
export function getLoadedEmoteSource(img: HTMLImageElement, requestedUrl: string): string {
  return loadedEmoteSources.get(img) ?? requestedUrl;
}

export function useEmoteLoader() {
  const workerRef = useRef<Worker | null>(null);
  const workerCallbacksRef = useRef<WorkerCallbackMap>(new Map());
  const hiddenContainerRef = useRef<HTMLDivElement>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());

  useEffect(() => {
    if (supportsOffscreenCanvas() && typeof createImageBitmap !== 'undefined') {
      workerRef.current = new Worker(
        new URL('../../utils/emoteProcessor.worker.ts', import.meta.url),
        { type: 'module' }
      );
      workerRef.current.onmessage = (e) => {
        const cb = workerCallbacksRef.current.get(e.data.id);
        if (!cb) return;
        workerCallbacksRef.current.delete(e.data.id);
        if (e.data.type === 'processed') cb.resolve(e.data);
        else cb.reject(new Error(e.data.error || 'Worker failed'));
      };
      workerRef.current.onerror = (e) => {
        workerCallbacksRef.current.forEach((cb) => cb.reject(e));
        workerCallbacksRef.current.clear();
        workerRef.current?.terminate();
        workerRef.current = null;
      };
    }
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  const inflightRef = useRef<Map<string, Promise<HTMLImageElement>>>(new Map());

  useEffect(() => {
    const inflight = inflightRef.current;
    return () => {
      inflight.clear();
    };
  }, []);

  const loadImg = useCallback(async (url: string, altUrls?: string[]): Promise<HTMLImageElement> => {
    const cache = imageCacheRef.current;
    if (cache.has(url)) {
      const cached = cache.get(url)!;
      if (cached.complete && cached.naturalWidth > 0 && cached.naturalHeight > 0) {
        cache.delete(url);
        cache.set(url, cached);
        return Promise.resolve(cached);
      }
    }

    const inflight = inflightRef.current.get(url);
    if (inflight) return inflight;

    const remember = (key: string, img: HTMLImageElement) => {
      cache.delete(key);
      cache.set(key, img);
      if (cache.size > 300) {
        evictLru(cache, 301, (_key, evicted) => {
          if (![...cache.values()].includes(evicted) && evicted.parentNode) {
            evicted.parentNode.removeChild(evicted);
          }
        });
      }
    };

    // The same deadline covers onload, any required decode and dimension
    // validation. Late callbacks cannot populate the cache after failure.
    const tryLoad = (src: string, canonical: string): Promise<HTMLImageElement> => {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'Anonymous';
        configureImageLoading(img);
        applyHiddenImageStyles(img);
        hiddenContainerRef.current?.appendChild(img);
        let settled = false;
        const finish = (error?: unknown) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeoutId);
          img.onload = null;
          img.onerror = null;
          if (error) {
            if (img.parentNode) img.parentNode.removeChild(img);
            reject(error);
          } else {
            loadedEmoteSources.set(img, canonical);
            resolve(img);
          }
        };
        const timeoutId = setTimeout(() => {
          finish(new Error('Image load/decode timeout'));
          img.src = '';
        }, IMAGE_LOAD_TIMEOUT_MS);
        img.onload = async () => {
          try {
            if ('decode' in img && (!img.complete || img.naturalWidth === 0 || img.naturalHeight === 0)) {
              await img.decode();
            }
            if (!img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
              throw new Error('Image has invalid dimensions');
            }
            finish();
          } catch (error) {
            finish(error);
          }
        };
        img.onerror = () => finish(new Error('Image load error'));
        img.src = src;
      });
    };

    async function tryFetchAndReturn(fetchUrl: string): Promise<HTMLImageElement | null> {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), FETCH_FALLBACK_TIMEOUT_MS);
      let blob: Blob;
      try {
        const response = await fetch(toEmoteRequestUrl(fetchUrl), { mode: 'cors', cache: 'force-cache', signal: controller.signal });
        if (!response.ok) return null;
        blob = await response.blob();
      } catch {
        return null;
      } finally {
        clearTimeout(timeoutId);
      }

      let objectUrl: string | undefined;
      try {
        objectUrl = URL.createObjectURL(blob);
        return await tryLoad(objectUrl, fetchUrl);
      } catch {
        return null;
      } finally {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      }
    }

    const candidates = [...new Set([
      url,
      ...(url.endsWith('.avif') ? [url.replace(/\.avif$/, '.webp')] : []),
      ...(altUrls ?? []),
    ])];

    const promise = (async () => {
      for (const candidate of candidates) {
        try {
          const img = await tryLoad(toEmoteRequestUrl(candidate), candidate);
          remember(candidate, img);
          remember(url, img);
          return img;
        } catch {
          // Try the next available format or size.
        }
      }
      for (const candidate of candidates) {
        const img = await tryFetchAndReturn(candidate);
        if (img) {
          remember(candidate, img);
          remember(url, img);
          return img;
        }
      }

      // The placeholder must be drawable before returning it to the spawner.
      // Do not cache it as a successful provider image.
      log.warn(`All load attempts failed for ${url}, using 24x24 fallback`);
      const fallbackUrl = generateFallbackUrl();
      return tryLoad(fallbackUrl, fallbackUrl);
    })();

    inflightRef.current.set(url, promise);
    const clearInflight = () => {
      if (inflightRef.current.get(url) === promise) inflightRef.current.delete(url);
    };
    void promise.then(clearInflight, clearInflight);
    return promise;
  }, []);

  return {
    workerRef,
    workerCallbacksRef,
    hiddenContainerRef,
    loadImg,
    imageCacheRef,
  };
}
