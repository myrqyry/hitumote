import { afterEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { getLoadedEmoteSource, useEmoteLoader } from '../components/hooks/useEmoteLoader';
import { isImageAnimated } from '../utils/animationController';
import { toEmoteRequestUrl } from '../utils/emoteUrl';

const BASE = 'https://cdn.betterttv.net/emote/573d38b50ffbf6cc5cc38dc9';
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('BTTV CDN CORS routing', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('only maps recognized BTTV CDN assets onto the existing same-origin Vercel proxy', () => {
    expect(toEmoteRequestUrl(BASE + '/3x')).toBe('/bttv-emote/573d38b50ffbf6cc5cc38dc9/3x');
    expect(toEmoteRequestUrl(BASE + '/2x.webp')).toBe('/bttv-emote/573d38b50ffbf6cc5cc38dc9/2x.webp');
    expect(toEmoteRequestUrl(BASE + '/1x.gif')).toBe('/bttv-emote/573d38b50ffbf6cc5cc38dc9/1x.gif');
    expect(toEmoteRequestUrl('/bttv-emote/573d38b50ffbf6cc5cc38dc9/2x')).toBe('/bttv-emote/573d38b50ffbf6cc5cc38dc9/2x');
    expect(toEmoteRequestUrl('https://cdn.7tv.app/emote/test/2x.webp')).toBe('https://cdn.7tv.app/emote/test/2x.webp');
    expect(toEmoteRequestUrl('https://evil.example/emote/573d38b50ffbf6cc5cc38dc9/2x')).toBe('https://evil.example/emote/573d38b50ffbf6cc5cc38dc9/2x');
    expect(toEmoteRequestUrl('https://cdn.betterttv.net.evil.example/emote/573d38b50ffbf6cc5cc38dc9/2x')).toBe('https://cdn.betterttv.net.evil.example/emote/573d38b50ffbf6cc5cc38dc9/2x');
    expect(toEmoteRequestUrl('https://cdn.betterttv.net/emote/not-an-id/2x')).toBe('https://cdn.betterttv.net/emote/not-an-id/2x');
    expect(toEmoteRequestUrl('https://cdn.betterttv.net/emote/573d38b50ffbf6cc5cc38dc9/../../secret')).toBe('https://cdn.betterttv.net/emote/573d38b50ffbf6cc5cc38dc9/../../secret');
  });

  it('uses the shared pixel proxy for recognized BTTV assets on Pages, including cached local routes', () => {
    vi.stubEnv('MODE', 'pages');
    const endpoint = 'https://sketchy-chat.vercel.app/api/emote?url=';
    const direct = BASE + '/2x';
    expect(toEmoteRequestUrl(direct)).toBe(endpoint + encodeURIComponent(direct));
    expect(toEmoteRequestUrl('/bttv-emote/573d38b50ffbf6cc5cc38dc9/2x')).toBe(endpoint + encodeURIComponent(direct));
    expect(toEmoteRequestUrl(BASE + '/2x.webp')).toBe(endpoint + encodeURIComponent(BASE + '/2x.webp'));
    expect(toEmoteRequestUrl('/bttv-emote/invalid')).toBe('/bttv-emote/invalid');
    expect(toEmoteRequestUrl('https://cdn.betterttv.net.evil.example/emote/573d38b50ffbf6cc5cc38dc9/2x')).toContain('evil.example');
    expect(toEmoteRequestUrl('https://cdn.7tv.app/emote/test/2x.webp')).toBe('https://cdn.7tv.app/emote/test/2x.webp');
    expect(toEmoteRequestUrl(BASE + '/../private/2x')).toBe(BASE + '/../private/2x');
  });

  it('loads the BTTV image through the proxy, even when an old emote record contains the CDN URL', async () => {
    const seen: string[] = [];
    class TestImage {
      style: Record<string, string> = {};
      className = '';
      decoding = '';
      loading = '';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      crossOrigin = '';
      complete = true;
      naturalWidth = 64;
      naturalHeight = 64;
      private source = '';
      set src(value: string) {
        seen.push(value);
        this.source = value;
        queueMicrotask(() => this.onload?.());
      }
      get src() { return this.source; }
    }
    vi.stubGlobal('Image', TestImage);

    let loader: ReturnType<typeof useEmoteLoader> | undefined;
    function Harness() {
      loader = useEmoteLoader();
      return null;
    }
    const host = document.createElement('div');
    const root = createRoot(host);
    try {
      await act(async () => { root.render(React.createElement(Harness)); });
      const img = await loader!.loadImg(BASE + '/2x', [BASE + '/1x']);
      expect(img.src).toBe('/bttv-emote/573d38b50ffbf6cc5cc38dc9/2x');
      expect(getLoadedEmoteSource(img, BASE + '/2x')).toBe(BASE + '/2x');
      expect(seen).toEqual(['/bttv-emote/573d38b50ffbf6cc5cc38dc9/2x']);
    } finally {
      await act(async () => { root.unmount(); });
    }
  });

  it('uses the same-origin proxy for alternate sizes when the primary image fails', async () => {
    const seen: string[] = [];
    class TestImage {
      style: Record<string, string> = {};
      className = ''; decoding = ''; loading = ''; crossOrigin = '';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      complete = true; naturalWidth = 40; naturalHeight = 40;
      private source = '';
      set src(value: string) {
        this.source = value;
        seen.push(value);
        queueMicrotask(() => {
          if (value.endsWith('/3x')) this.onerror?.();
          else this.onload?.();
        });
      }
      get src() { return this.source; }
    }
    vi.stubGlobal('Image', TestImage);
    let loader: ReturnType<typeof useEmoteLoader> | undefined;
    function Harness() { loader = useEmoteLoader(); return null; }
    const root = createRoot(document.createElement('div'));
    try {
      await act(async () => { root.render(React.createElement(Harness)); });
      const result = await loader!.loadImg(BASE + '/3x', [BASE + '/2x', BASE + '/1x']);
      expect(result.src).toBe('/bttv-emote/573d38b50ffbf6cc5cc38dc9/2x');
      expect(getLoadedEmoteSource(result, BASE + '/3x')).toBe(BASE + '/2x');
      expect(seen).toEqual([
        '/bttv-emote/573d38b50ffbf6cc5cc38dc9/3x',
        '/bttv-emote/573d38b50ffbf6cc5cc38dc9/2x',
      ]);
    } finally {
      await act(async () => { root.unmount(); });
    }
  });

  it('uses the proxy for the blob-fetch fallback when image loading fails', async () => {
    const fetched = vi.fn(async () => new Response(
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]),
      { status: 200, headers: { 'Content-Type': 'image/png' } }
    ));
    vi.stubGlobal('fetch', fetched);
    class TestImage {
      style: Record<string, string> = {};
      className = ''; decoding = ''; loading = ''; crossOrigin = '';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      complete = true; naturalWidth = 32; naturalHeight = 32;
      private source = '';
      set src(value: string) {
        this.source = value;
        queueMicrotask(() => value.startsWith('blob:') ? this.onload?.() : this.onerror?.());
      }
      get src() { return this.source; }
    }
    vi.stubGlobal('Image', TestImage);
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: () => 'blob:test-bttv' });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    let loader: ReturnType<typeof useEmoteLoader> | undefined;
    function Harness() { loader = useEmoteLoader(); return null; }
    const root = createRoot(document.createElement('div'));
    try {
      await act(async () => { root.render(React.createElement(Harness)); });
      const img = await loader!.loadImg(BASE + '/1x');
      expect(img.src).toBe('blob:test-bttv');
      expect(getLoadedEmoteSource(img, BASE + '/1x')).toBe(BASE + '/1x');
      expect(fetched).toHaveBeenCalledTimes(1);
      expect(fetched).toHaveBeenCalledWith('/bttv-emote/573d38b50ffbf6cc5cc38dc9/1x', expect.objectContaining({
        mode: 'cors',
        cache: 'force-cache',
      }));
    } finally {
      await act(async () => { root.unmount(); });
      if (originalCreate) Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: originalCreate });
      else Reflect.deleteProperty(URL, 'createObjectURL');
      if (originalRevoke) Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: originalRevoke });
      else Reflect.deleteProperty(URL, 'revokeObjectURL');
    }
  });

  it('fetches animated BTTV bytes from the same-origin route and detects actual image MIME', async () => {
    const fetched = vi.fn(async () => new Response(new Uint8Array([
      137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0, 0, 0, 0, 0,
    ]), { status: 200, headers: { 'Content-Type': 'image/png' } }));
    const types: string[] = [];
    class TestDecoder {
      tracks = { ready: Promise.resolve(), selectedTrack: { animated: false, frameCount: 1 } };
      constructor({ type }: { type: string }) { types.push(type); }
      close() {}
    }
    vi.stubGlobal('fetch', fetched);
    vi.stubGlobal('ImageDecoder', TestDecoder);
    expect(await isImageAnimated(BASE + '/3x')).toBe(false);
    expect(fetched).toHaveBeenCalledWith('/bttv-emote/573d38b50ffbf6cc5cc38dc9/3x');
    expect(types).toEqual(['image/png']);
  });
});
