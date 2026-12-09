/// <reference types="vite/client" />
import { useEffect, useRef, useState, MutableRefObject, RefObject } from 'react';
import { AppSettings, QueuedEmoteCluster } from '../../types';
import { ParticleSystem } from '../../utils/physicsEngine';
import { CompositeLayer } from '../../utils/particleSpawner';
import {
  AnimationController,
  AnimationFrame,
  composeAnimationFrames,
  isImageAnimated,
  decodeAnimatedFrames,
  buildAnimatedSpawnFrame,
} from '../../utils/animationController';
import { quantizeImageData } from '../../utils/imageProcessing';
import { getLoadedEmoteSource } from './useEmoteLoader';
import { mapAsyncLimited } from '../../utils/mapAsyncLimited';
import { BTTV_ZWE, ZWE_OFFSETS, THEMES, PALETTE_TIERS, REFERENCE_COLORS } from '../../constants';
import { createLogger } from '../../utils/logger';
import { evictLru } from '../../utils/lruCache';
import { computeChargeMultiplier } from '../../utils/physicsEngine';
import { MAX_MATERIAL_MOTION_LIFETIME_MS } from '../../utils/materialMotion';
import { getMatterPaletteSize, getMatterBoost } from '../../services/chat/matterAccess';
import { parseColorToRgb } from '../../utils/materialDetection';
import { isAlphaCovered } from '../../utils/alphaCoverage';
import {
  ActiveCluster, AssetCacheEntry, WorkerCallbackMap,
  buildEmoteProcessRequest, RGBColor
} from './types';

const disableWorkerProcessing = import.meta.env.VITE_SKIP_EMOTE_WORKER === 'true';

const log = createLogger('useParticleSpawner');

const ASSET_CACHE_MAX = 80;
const PROCESSED_ASSET_BUDGET = 32 * 1024 * 1024;
const SPAWN_RETRY_MAX = 3;
const CAPACITY_RETRY_MAX = 40;
const CAPACITY_RETRY_DELAY_MS = 250;

const paletteCache = new Map<string, RGBColor[]>();
function getPaletteColors(theme: string, paletteSize: number | undefined): RGBColor[] {
  const size: 8 | 16 | 32 | 42 = (paletteSize as 8 | 16 | 32 | 42) ?? 42;
  const key = `${theme}_${size}`;
  const cached = paletteCache.get(key);
  if (cached) return cached;
  const tier = PALETTE_TIERS[size] || PALETTE_TIERS[42];
  const colors: RGBColor[] = tier.map((material: string) => {
    const colorStr = THEMES[theme]?.[material] || REFERENCE_COLORS[material];
    const rgb = parseColorToRgb(colorStr);
    return { r: rgb.r, g: rgb.g, b: rgb.b, a: 255 };
  });
  paletteCache.set(key, colors);
  return colors;
}

type WorkerResponseData = { imageData: ArrayBuffer; width: number; height: number };

type SpawnRetryMode = 'normal' | 'capacity' | 'none';

export type ParticleCapacityState = 'ready' | 'wait' | 'oversized';

function isValidWorkerResponse(v: unknown): v is WorkerResponseData {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  return r.imageData instanceof ArrayBuffer
    && typeof r.width === 'number'
    && r.width > 0
    && typeof r.height === 'number'
    && r.height > 0;
}

// Removed transparent‑image check – legit transparent emotes are allowed

function markCorruptAsset(
  clusterKey: string,
  cluster: QueuedEmoteCluster,
  assetCacheRef: MutableRefObject<Map<string, AssetCacheEntry>>,
  imageCacheRef: MutableRefObject<Map<string, HTMLImageElement>>
) {
  assetCacheRef.current.delete(clusterKey);
  const cache = imageCacheRef.current;
  cache.delete(cluster.base.url);
  cluster.overlays.forEach((overlay) => cache.delete(overlay.url));
}

function pruneAssetCache(
  cache: Map<string, AssetCacheEntry>,
  container: HTMLDivElement | null,
  maxSize: number
) {
  evictLru(cache, maxSize, (_key, old) => {
    if (old?.img.parentNode === container) container?.removeChild(old.img);
  });
}

// Budget retained processed receipts independently of active clusters.
// JS object overhead is estimated conservatively; raw image caches have their
// own lifetime and are not included in this processed-payload budget.
export function trimProcessedAssetCache(cache: Map<string, AssetCacheEntry>, budget = PROCESSED_ASSET_BUDGET): void {
  const costs: Array<[AssetCacheEntry, number]> = [];
  let total = 0;
  for (const entry of cache.values()) {
    const cluster = entry.processedCluster;
    const map = entry.processedMaterialMap;
    if (!cluster || !map) continue;
    const bytes = cluster.w * cluster.h * 4
      + (cluster.staticPixelCache?.data.byteLength ?? 0)
      + (cluster.animationData?.frames.reduce((sum, frame) => sum + frame.data.data.byteLength + 32, 0) ?? 0)
      + map.particles.length * 128;
    costs.push([entry, bytes]);
    total += bytes;
  }
  for (const [entry, bytes] of costs) {
    if (total <= budget) break;
    delete entry.processedCluster;
    delete entry.processedMaterialMap;
    total -= bytes;
  }
}

/** Start an emote's animation clock only when its particles are actually
 * spawned, not when asynchronous asset decoding/preprocessing begins.
 */
export function beginClusterPlayback(cluster: Pick<ActiveCluster, 'startTime'>, now = Date.now()): void {
  cluster.startTime = now;
}

/** Match the renderer's animation phases to the duplicate/matter boost that
 * the physics spawn actually receives. Cached frames remain immutable.
 */
export function alignSpawnAnimationLifetime(
  animation: ActiveCluster['animationData'],
  settings: AppSettings,
  sustainDuration: number,
): ActiveCluster['animationData'] {
  if (!animation) return animation;
  const assembly = settings.assemblyDuration;
  const destruct = MAX_MATERIAL_MOTION_LIFETIME_MS;
  return {
    ...animation,
    phases: animation.phases.map((phase) => {
      if (phase.type === 'assemble') return { ...phase, startTime: 0, duration: assembly };
      if (phase.type === 'sustain') return { ...phase, startTime: assembly, duration: sustainDuration };
      if (phase.type === 'destruct') return {
        ...phase, startTime: assembly + sustainDuration, duration: destruct,
      };
      return phase;
    }),
    totalDuration: assembly + sustainDuration + destruct,
  };
}

export function makeProcessingSignature(
  settings: AppSettings,
  quantizationPaletteSize: number,
  materialPaletteSize: number = quantizationPaletteSize,
): string {
  return [
    `v${settings.settingsVersion}`,
    `h${settings.emoteHeight}`,
    `theme:${settings.theme}`,
    `quant:${quantizationPaletteSize}`,
    `materials:${materialPaletteSize}`,
    `dither:${settings.ditheringMethod}`,
    `alpha:${settings.transparencyThreshold}`,
    `advanced:${settings.advancedMaterialDetection ? 1 : 0}`,
    `safe:${settings.safeEmoteMode ? 1 : 0}`,
  ].join('|');
}

const ZWE_FLAG_ORDER = ['zweFramed', 'zweLPad', 'zweHat'] as const;
const ZERO_ZWE_OFFSET = { top: 0, right: 0, bottom: 0, left: 0 };

function overlayFlags(emote: QueuedEmoteCluster['base']): string[] {
  return emote.provider === 'bttv' ? BTTV_ZWE[emote.id] ?? [] : [];
}

function zweOffset(flags: readonly string[]) {
  const key = ZWE_FLAG_ORDER.filter(flag => flags.includes(flag)).join('_');
  return ZWE_OFFSETS[key as keyof typeof ZWE_OFFSETS] ?? ZERO_ZWE_OFFSET;
}

// One geometry shared by the bitmap worker, static fallback and animation
// composer. Padding is native-image pixels, before particle-resolution scaling.
export function buildEmoteLayers(
  baseImg: HTMLImageElement,
  overlayImgs: HTMLImageElement[],
  overlays: QueuedEmoteCluster['overlays'],
): { layers: CompositeLayer[]; maxW: number; maxH: number } {
  const bW = baseImg.naturalWidth || 32;
  const bH = baseImg.naturalHeight || 32;
  let width = bW;
  let height = bH;
  let top = 0, right = 0, bottom = 0, left = 0;
  const items = overlays.map((emote, index) => {
    const img = overlayImgs[index];
    const w = img.naturalWidth || img.width || 32;
    const h = img.naturalHeight || img.height || 32;
    const offset = zweOffset(overlayFlags(emote));
    const padding = {
      top: Math.round(h * offset.top), bottom: Math.round(h * offset.bottom),
      left: Math.round(w * offset.left), right: Math.round(w * offset.right),
    };
    width = Math.max(width, w);
    height = Math.max(height, h);
    top = Math.max(top, padding.top);
    bottom = Math.max(bottom, padding.bottom);
    left = Math.max(left, padding.left);
    right = Math.max(right, padding.right);
    return { img, w, h, padding };
  });

  const layers: CompositeLayer[] = [{
    img: baseImg, w: bW, h: bH,
    x: left + Math.floor((width - bW) / 2),
    y: top + Math.floor((height - bH) / 2),
  }];
  for (const { img, w, h, padding } of items) {
    layers.push({
      img, w, h,
      x: left + Math.floor((width - w) / 2) - padding.left + padding.right,
      y: top + Math.floor((height - h) / 2) - padding.top + padding.bottom,
    });
  }
  return { layers, maxW: width + left + right, maxH: height + top + bottom };
}

export function makeClusterKey(cluster: QueuedEmoteCluster, processingSignature = ''): string {
  // Preserve component boundaries: URL concatenation can identify different
  // overlay combinations or accidentally merge URL and settings signature.
  // These cache entries are session-local, so no persisted key migration.
  return JSON.stringify([
    cluster.base.url,
    cluster.overlays.map((overlay) => {
      const flags = overlayFlags(overlay);
      return flags.length ? [overlay.url, flags] : overlay.url;
    }),
    processingSignature,
  ]);
}

export function getSpawnRetryKey(cluster: QueuedEmoteCluster): string {
  return cluster.id;
}

export function shouldDeferQueuedEmote(systemReady: boolean, canvasReady: boolean): boolean {
  return !systemReady || !canvasReady;
}

export function resolveProcessingPaletteSize(
  effectivePaletteSize: AppSettings['paletteSize'],
  boostOverride?: AppSettings['paletteSize'],
): AppSettings['paletteSize'] {
  return boostOverride ?? effectivePaletteSize;
}

export function countRequiredParticles(imageData: ImageData, transparencyThreshold: number): number {
  let count = 0;
  for (let y = 0; y < imageData.height; y++) {
    for (let x = 0; x < imageData.width; x++) {
      const alpha = imageData.data[(y * imageData.width + x) * 4 + 3];
      if (isAlphaCovered(alpha, x, y, transparencyThreshold)) count++;
    }
  }
  return count;
}

export function getParticleCapacityState(
  freeParticles: number,
  maxParticles: number,
  requiredParticles: number,
): ParticleCapacityState {
  if (requiredParticles > maxParticles) return 'oversized';
  if (freeParticles < requiredParticles) return 'wait';
  return 'ready';
}

const INTERNAL_EMOTE_CAP = 256;

export function normalizeEmoteDimensions(maxWidth: number, maxHeight: number, targetHeight: number): { scale: number; width: number; height: number } {
  if (targetHeight <= 0 || maxHeight <= 0) {
    // Native mode - apply safety cap if needed
    const maxDim = Math.max(maxWidth, maxHeight);
    const scale = maxDim > INTERNAL_EMOTE_CAP ? INTERNAL_EMOTE_CAP / maxDim : 1;
    return {
      scale,
      width: Math.max(1, Math.round(maxWidth * scale)),
      height: Math.max(1, Math.round(maxHeight * scale)),
    };
  }
  // Normalize height to the target, preserving aspect ratio.
  // Wide emotes will be wider than tall; narrow ones narrower.
  const scale = targetHeight / maxHeight;
  return {
    scale,
    width: Math.max(1, Math.round(maxWidth * scale)),
    height: Math.max(1, Math.round(maxHeight * scale)),
  };
}

export function getEmoteProcessingDimensions(
  targetWidth: number,
  targetHeight: number,
): { width: number; height: number; sampleScale: 1 } {
  return {
    width: Math.max(1, Math.round(targetWidth)),
    height: Math.max(1, Math.round(targetHeight)),
    sampleScale: 1,
  };
}

type UseParticleSpawnerParams = {
  emoteQueueRef: MutableRefObject<QueuedEmoteCluster[]>;
  emoteQueueVersion: number;
  onQueueProcessed: (item: QueuedEmoteCluster) => void;
  loadImg: (url: string, altUrls?: string[]) => Promise<HTMLImageElement>;
  settingsRef: MutableRefObject<AppSettings>;
  isProcessingRef: MutableRefObject<boolean>;
  systemRef: MutableRefObject<ParticleSystem | null>;
  animationControllerRef: MutableRefObject<AnimationController | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  workerRef: MutableRefObject<Worker | null>;
  workerCallbacksRef: MutableRefObject<WorkerCallbackMap>;
  hiddenContainerRef: RefObject<HTMLDivElement | null>;
  activeClustersRef: MutableRefObject<Map<string, ActiveCluster>>;
  nextIdRef: MutableRefObject<number>;
  assetCacheRef: MutableRefObject<Map<string, AssetCacheEntry>>;
  imageCacheRef: MutableRefObject<Map<string, HTMLImageElement>>;
};

export function useParticleSpawner({
  emoteQueueRef,
  emoteQueueVersion,
  onQueueProcessed,
  loadImg,
  settingsRef,
  isProcessingRef,
  systemRef,
  animationControllerRef,
  canvasRef,
  workerRef,
  workerCallbacksRef,
  hiddenContainerRef,
  activeClustersRef,
  nextIdRef,
  assetCacheRef,
  imageCacheRef,
}: UseParticleSpawnerParams) {
  const pendingTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const unmountedRef = useRef(false);
  const spawnRetriesRef = useRef<Map<string, number>>(new Map());
  const [readinessCheck, setReadinessCheck] = useState(0);

  useEffect(() => {
    unmountedRef.current = false;
    const pendingTimers = pendingTimersRef.current;
    const spawnRetries = spawnRetriesRef.current;
    return () => {
      unmountedRef.current = true;
      pendingTimers.forEach(clearTimeout);
      pendingTimers.clear();
      spawnRetries.clear();
    };
  }, []);

  useEffect(() => {
    if (emoteQueueRef.current.length === 0) return;
    const canvas = canvasRef.current;
    if (!canvas || shouldDeferQueuedEmote(!!systemRef.current, true)) {
      // OBS may mount or recover its WebGL context after chat has connected.
      // These refs become ready without necessarily causing a React render.
      // Keep the bounded queue in App intact and check again; the producer
      // already caps backlog during prolonged outages.
      const readinessTimer = setTimeout(() => {
        if (!unmountedRef.current) setReadinessCheck((check) => check + 1);
      }, 250);
      return () => clearTimeout(readinessTimer);
    }
    if (isProcessingRef.current) return;
    if (import.meta.env.DEV) console.debug('[SPAWN] processing queueLen=' + emoteQueueRef.current.length + ' activeCount=' + (systemRef.current?.activeCount ?? -1));
    isProcessingRef.current = true;
    const process = async () => {
      const rawCluster = emoteQueueRef.current[0];
      if (!rawCluster) {
        isProcessingRef.current = false;
        return;
      }
      // Copy-on-write: never mutate queued state data
      const cluster = { ...rawCluster, overlays: [...rawCluster.overlays] };
      let clusterId = cluster.id || `emote_${nextIdRef.current++}_${Date.now()}`;
      let clusterKey: string | null = null;
      const retryKey = getSpawnRetryKey(rawCluster);
      // Preview cancellation is checked after asynchronous work, before any
      // new reservation, animation registration, or particle creation.
      const cancelled = () => unmountedRef.current ||
        (rawCluster.preview === true && !emoteQueueRef.current.includes(rawCluster));

      const safeSetTimeout = (cb: () => void, ms: number) => {
        const timer = setTimeout(() => {
          pendingTimersRef.current.delete(timer);
          if (!unmountedRef.current) cb();
        }, ms);
        pendingTimersRef.current.add(timer);
        return timer;
      };

      let spawnSucceeded = false;
      let retryMode: SpawnRetryMode = 'normal';
      try {
        if (cancelled()) { retryMode = 'none'; return; }
        const arcade = cluster.arcade;
        const s = arcade ? { ...settingsRef.current,
          emoteHeight: arcade.size, assemblyStyle: 'instant' as const, assemblyDuration: 0,
          sustainDuration: 45000, duplicateChargeEnabled: false,
        } : settingsRef.current;
        const source = cluster.source;
        const effectivePaletteSize = source ? getMatterPaletteSize(source.accessTier, s) : s.paletteSize;
        const matterBoost = source ? getMatterBoost({
          platform: source.platform,
          channel: source.channel,
          text: '',
          user: {
            id: source.userId,
            login: source.login,
            displayName: source.displayName,
            badges: source.badges,
          },
          emoteRanges: {},
          bits: source.bits,
          rawTags: {},
        }, s) : null;
        const materialPaletteSize = resolveProcessingPaletteSize(
          effectivePaletteSize,
          matterBoost?.paletteSizeOverride,
        );

        // Check Global Duplicate Limit
        const activeDuplicates = Array.from(activeClustersRef.current.values()).filter(
          (c) => c.emoteUrl === cluster.base.url
        ).length;

        if (!arcade && activeDuplicates >= s.maxTotalDuplicateEmotes) {
          log.debug(`Global duplicate limit reached for "${cluster.base.code}", skipping.`);
          retryMode = 'none';
          return;
        }

        // Calculate Charge Multiplier (unified with physicsEngine)
        // Each duplicate adds a 20% boost to force/time, up to 3x max
        const boostFactor = 1.0 + activeDuplicates * 0.2;
        const chargeMultiplier = computeChargeMultiplier(s.duplicateChargeEnabled, boostFactor);

        const processingSignature = makeProcessingSignature(s, materialPaletteSize, materialPaletteSize);
        clusterKey = makeClusterKey(cluster, processingSignature);
        const cachedAsset = assetCacheRef.current.get(clusterKey);

        // Promote cached entry to most-recent (LRU) before doing any async work
        if (cachedAsset) {
          assetCacheRef.current.delete(clusterKey);
          assetCacheRef.current.set(clusterKey, cachedAsset);
        }

        // --- FAST PATH: Cached processed emote (skip worker/canvas entirely) ---
        if (clusterKey && cachedAsset?.processedMaterialMap && cachedAsset.processedCluster) {
          const cachedMap = cachedAsset.processedMaterialMap;
          const system = systemRef.current!;
          const capacityState = getParticleCapacityState(
            system.freeIndices.length,
            system.maxParticles,
            cachedMap.particles.length,
          );
          if (capacityState === 'oversized') {
            retryMode = 'none';
            log.warn('Cached emote requires more particles than the configured pool; dropping it', {
              code: cluster.base.code,
              required: cachedMap.particles.length,
              maxParticles: system.maxParticles,
            });
            return;
          }
          if (capacityState === 'wait') {
            retryMode = 'capacity';
            throw new Error('particle_capacity_exhausted');
          }

          const totalPSize = 1;
          const boostedForce = s.destructForce * chargeMultiplier * (matterBoost?.forceMultiplier ?? 1);

          const totalPhysicsW = cachedMap.width * totalPSize;
          const totalPhysicsH = cachedMap.height * totalPSize;
          const boostedSustain = s.sustainDuration * chargeMultiplier * (matterBoost?.reactionIntensity ?? 1);
          const boostedSettings = { ...s, sustainDuration: boostedSustain, destructForce: boostedForce, paletteSize: materialPaletteSize };

          const pos = arcade ? { x: Math.max(0, Math.min(canvas.width - totalPhysicsW, Math.round(arcade.x))),
            y: Math.max(0, Math.min(canvas.height - totalPhysicsH, Math.round(arcade.y))) }
            : system.reserveSpawnSpot(
              totalPhysicsW, totalPhysicsH, boostedSustain + s.assemblyDuration,
              canvas.width, canvas.height, totalPSize
            );

          if (pos) {
            clusterId = arcade ? cluster.id : `${cluster.preview ? "preview" : "emote"}-${nextIdRef.current++}`;
            const activeClusterId = clusterId;
            // reserveSpawnSpot already prevents overlapping emote placements.
            // Never turn the reservation into a solid physics rectangle.
            if (import.meta.env.DEV) console.debug('[SPAWN-cache] fromMaterialMap clusterId=' + clusterId + ' pos=' + pos.x + ',' + pos.y);
            system.spawnFromMaterialMap(
              pos.x, pos.y,
              cachedMap,
              boostedSettings,
              clusterId,
              !arcade,
              cachedMap.isAnimated ? cachedAsset.processedCluster.animationData?.frames[0]?.data : undefined
            );
            // Fast-path particles need the same active-cluster registration as
            // freshly decoded emotes. Otherwise duplicate limits/charge and
            // per-frame pixel lookups silently diverge after the first spawn.
            activeClustersRef.current.set(activeClusterId, {
              ...cachedAsset.processedCluster,
              emoteUrl: cluster.base.url,
              startTime: Date.now(),
              animationData: alignSpawnAnimationLifetime(
                cachedAsset.processedCluster.animationData, s, boostedSustain,
              ),
            });
            spawnSucceeded = true;
            safeSetTimeout(() => {
              safeSetTimeout(() => {
                activeClustersRef.current.delete(activeClusterId);
              }, 500);
            }, s.assemblyDuration + boostedSustain);
          }
          return;
        }

        const [baseImg, ...overlayImgs] = await Promise.all([
          loadImg(cluster.base.url, cluster.base.altUrls),
          ...cluster.overlays.map((o) => loadImg(o.url, o.altUrls)),
        ]);

        if (cancelled()) { retryMode = 'none'; return; }
        if (!baseImg.complete || overlayImgs.some(img => !img.complete)) {
          throw new Error('image_not_complete');
        }

        const animationSourceUrls = [
          getLoadedEmoteSource(baseImg, cluster.base.url),
          ...overlayImgs.map((img, idx) => getLoadedEmoteSource(img, cluster.overlays[idx].url)),
        ];

        // In safeEmoteMode we skip all fetch-based animation detection.
        // This makes 3rd party emotes far more reliable under strict OBS/Vercel CSP
        // (similar to basic chat overlays like ChatIS), at the cost of losing fancy per-frame animation.
        let isAnimated = false;
        if (!s.safeEmoteMode) {
          try {
            const [baseAnimated, ...overlayAnimated] = await Promise.all([
              ...animationSourceUrls.map((url) => isImageAnimated(url)),
            ]);
            isAnimated = baseAnimated || overlayAnimated.some(Boolean);
          } catch {
            // Never let animation detection break particle creation
            isAnimated = false;
          }
        }

        if (cancelled()) { retryMode = 'none'; return; }
        if (!cachedAsset) {
          pruneAssetCache(assetCacheRef.current, hiddenContainerRef.current, ASSET_CACHE_MAX);
          assetCacheRef.current.set(clusterKey, { img: baseImg, isAnimated });
        }

        const { layers, maxW, maxH } = buildEmoteLayers(baseImg, overlayImgs, cluster.overlays);

        // Check if layers are fully loaded and have valid dimensions
        if (!layers.every((layer) => layer.img.complete && layer.img.naturalWidth > 0 && layer.img.naturalHeight > 0)) {
          log.warn('Emote layers not fully loaded or missing dimensions, skipping spawn.');
          return;
        }

        if (maxW < 8 || maxH < 8) {
          log.warn('Emote composite too small (<8px), skipping spawn.');
          return;
        }

        // Emote resolution and particle count are 1:1.
        // Normalize to target height (from emoteHeight setting) or use native.
        const { scale: fitScale, width: swRaw, height: shRaw } = normalizeEmoteDimensions(maxW, maxH, s.emoteHeight);
        const { width: sw, height: sh, sampleScale } = getEmoteProcessingDimensions(swRaw, shRaw);
        if (sw !== maxW || sh !== maxH) {
          log.debug('Emote size normalized from ' + maxW + 'x' + maxH + ' to ' + sw + 'x' + sh + ' (raw ' + swRaw + 'x' + shRaw + ')');
        }

        const totalPSize = 1;

        // Keep the emote composite uniformly scaled across all processing paths.
        const scaleFactor = fitScale;

        const totalPhysicsW = sw * totalPSize;
        const totalPhysicsH = sh * totalPSize;

        const boostedSustain = s.sustainDuration * chargeMultiplier * (matterBoost?.reactionIntensity ?? 1);

        const pos = arcade ? { x: Math.max(0, Math.min(canvas.width - totalPhysicsW, Math.round(arcade.x))),
          y: Math.max(0, Math.min(canvas.height - totalPhysicsH, Math.round(arcade.y))) }
          : systemRef.current?.reserveSpawnSpot(
            totalPhysicsW, totalPhysicsH, boostedSustain + s.assemblyDuration,
            canvas.width, canvas.height, totalPSize
          );

        if (pos) {
          clusterId = arcade ? cluster.id : `${cluster.preview ? "preview" : "emote"}-${nextIdRef.current++}`;
          const activeClusterId = clusterId;

          // Placement reservations are not physical obstacles. Emote pixels
          // remain presentation-only through assembly/sustain and enter the
          // collision world only when destruction begins.

          let offCanvas: HTMLCanvasElement | null = null;
          let offCtx: CanvasRenderingContext2D | null = null;

          if (workerRef.current && !disableWorkerProcessing) {
            const bitmaps: ImageBitmap[] = [];
            let transferred = false;
            try {
              // Transfer the decoded image layers instead of asking the worker
              // to re-fetch blob URLs that the loader has already revoked.
              for (const layer of layers) bitmaps.push(await createImageBitmap(layer.img));
              // Worker composites native source layers. PixelOE itself owns
              // the only source -> final particle resolution reduction.
              const cWidth = maxW;
              const cHeight = maxH;

              const result = await new Promise<WorkerResponseData>((resolve, reject) => {
                const timeoutHandle = safeSetTimeout(() => {
                  workerCallbacksRef.current.delete(activeClusterId);
                  reject(new Error('Worker timeout'));
                }, 15000);

                workerCallbacksRef.current.set(activeClusterId, {
                  resolve: (v) => {
                    clearTimeout(timeoutHandle);
                    pendingTimersRef.current.delete(timeoutHandle);
                    if (isValidWorkerResponse(v)) {
                      resolve(v);
                    } else {
                      reject(new Error('invalid_worker_response'));
                    }
                  },
                  reject: (e: unknown) => {
                    clearTimeout(timeoutHandle);
                    pendingTimersRef.current.delete(timeoutHandle);
                    reject(e);
                  },
                });
                const request = buildEmoteProcessRequest(
                  layers,
                  1,
                  cWidth,
                  cHeight,
                  {
                    numColors: materialPaletteSize,
                    maxIterations: 8,
                    sampleScale,
                    targetWidth: sw,
                    targetHeight: sh,
                    ditheringMethod: s.ditheringMethod,
                    alphaThreshold: s.transparencyThreshold,
                    id: activeClusterId,
                    paletteColors: getPaletteColors(s.theme, materialPaletteSize),
                    bitmaps,
                  }
                );
                try {
                  workerRef.current!.postMessage(request, bitmaps);
                  transferred = true;
                } catch (error) {
                  workerCallbacksRef.current.delete(activeClusterId);
                  clearTimeout(timeoutHandle);
                  pendingTimersRef.current.delete(timeoutHandle);
                  reject(error);
                }
              });

              const processedBuffer = new Uint8ClampedArray(result.imageData);
              const safeW = Math.min(result.width, 1024);
              const safeH = Math.min(result.height, 1024);
              const expectedLength = safeW * safeH * 4;
              if (expectedLength !== processedBuffer.length) {
                log.warn('Worker returned unexpected pixel length', {
                  width: result.width,
                  height: result.height,
                  length: processedBuffer.length,
                  expected: expectedLength,
                });
                throw new Error('invalid_worker_buffer');
              }

              let hasValidPixels = false;
              const alphaMin = Math.max(0, s.transparencyThreshold ?? 10);
              for (let i = 3; i < processedBuffer.length; i += 4) {
                if (processedBuffer[i] > alphaMin) {
                  hasValidPixels = true;
                  break;
                }
              }
              if (!hasValidPixels) {
                log.warn('Worker returned empty/transparent image data, falling back to main thread');
                throw new Error('invalid_worker_buffer');
              }
              offCanvas = document.createElement('canvas');
              offCanvas.width = result.width;
              offCanvas.height = result.height;
              offCtx = offCanvas.getContext('2d', { willReadFrequently: true });
              if (offCtx) {
                offCtx.putImageData(new ImageData(processedBuffer, result.width, result.height), 0, 0);
              }
            } catch (workerErr) {
              log.warn('OffscreenCanvas worker failed, falling back to main thread', {
                error: workerErr,
                clusterKey,
              });
            } finally {
              // Failed transfers still belong to the main thread. Successful
              // transfers are closed in the receiving worker.
              if (!transferred) for (const bitmap of bitmaps) bitmap.close();
            }
          }

          if (!offCtx) {
            offCanvas = document.createElement('canvas');
            offCanvas.width = maxW;
            offCanvas.height = maxH;
            offCtx = offCanvas.getContext('2d', { willReadFrequently: true });

            if (offCtx) {
              offCtx.clearRect(0, 0, offCanvas.width, offCanvas.height);
              offCtx.imageSmoothingEnabled = false;
              // Keep source pixels intact for PixelOE's outline expansion.
              layers.forEach((layer) => {
                offCtx!.drawImage(
                  layer.img,
                  layer.x,
                  layer.y,
                  layer.w,
                  layer.h
                );
              });

              await new Promise((r) => setTimeout(r, 0));

              try {
                const imageData = offCtx.getImageData(0, 0, offCanvas.width, offCanvas.height);
                const alphaMin = Math.max(0, s.transparencyThreshold ?? 10);
                let hasPixels = false;
                for (let i = 3; i < imageData.data.length; i += 4) {
                  if (imageData.data[i] > alphaMin) {
                    hasPixels = true;
                    break;
                  }
                }
                if (!hasPixels) {
                  log.warn('Canvas image has no visible pixels, skipping emote', {
                    clusterKey,
                    baseUrl: cluster.base.url,
                    layers: layers.map((layer) => ({ width: layer.w, height: layer.h })),
                  });
                  throw new Error('no_pixels');
                }

                const paletteColors = getPaletteColors(s.theme, materialPaletteSize);
                const quantizedData = await quantizeImageData(imageData, {
                  numColors: materialPaletteSize,
                  maxIterations: 8,
                  targetWidth: sw,
                  targetHeight: sh,
                  ditheringMethod: s.ditheringMethod,
                  alphaThreshold: s.transparencyThreshold,
                  paletteColors,
                });
                offCanvas.width = sw;
                offCanvas.height = sh;
                offCtx = offCanvas.getContext('2d', { willReadFrequently: true });
                if (!offCtx) throw new Error('no_context');
                offCtx.putImageData(quantizedData, 0, 0);
              } catch (e) {
                if (e instanceof Error && e.message === 'no_pixels') {
                  // no-op
                } else {
                  log.error('Failed to read canvas data', e);
                }
                throw e;
              }
            }
          }

          if (!offCtx || !offCanvas) {
            throw new Error('no_context');
          }

          if (cancelled()) { retryMode = 'none'; return; }
          // Cache static pixel data for non-animated emotes to avoid getImageData every frame
          let staticPixelCache: ImageData | undefined;
          if (!isAnimated) {
            staticPixelCache = offCtx.getImageData(0, 0, offCanvas.width, offCanvas.height);
          }

          activeClustersRef.current.set(clusterId, {
            canvas: offCanvas,
            ctx: offCtx,
            layers,
            w: offCanvas.width,
            h: offCanvas.height,
            scale: scaleFactor,
            isAnimated,
            emoteUrl: cluster.base.url,
            origW: sw,
            origH: sh,
            sampleScale,
            // Do not start the animation clock until decoding and spawning
            // have completed. That preprocessing can exceed the entire hold.
            staticPixelCache,
          });

          const animationController = animationControllerRef.current;
          let preDecodedFrames: AnimationFrame[] | undefined;
          if (animationController) {
            if (isAnimated && !s.safeEmoteMode) {
              try {
                const decodedFramesByLayer = await Promise.all(
                  animationSourceUrls.map(async (url) => {
                    try {
                      return await decodeAnimatedFrames(url);
                    } catch {
                      return null;
                    }
                  })
                );
                const composedFrames = composeAnimationFrames(
                  layers,
                  decodedFramesByLayer,
                  maxW,
                  maxH,
                  1,
                  1
                );

                if (composedFrames) {
                  const paletteColors = getPaletteColors(s.theme, materialPaletteSize);
                  // Hundreds of separate high-resolution frame workers
                  // would exhaust browser memory and stall the overlay.
                  preDecodedFrames = await mapAsyncLimited(
                    composedFrames, 3, async (frame) => {
                      const data = await quantizeImageData(frame.data, {
                        numColors: materialPaletteSize,
                        maxIterations: 8,
                        targetWidth: offCanvas.width,
                        targetHeight: offCanvas.height,
                        ditheringMethod: s.ditheringMethod,
                        alphaThreshold: s.transparencyThreshold,
                        paletteColors,
                      });
                      return { ...frame, data };
                    }
                  );
                  offCtx.putImageData(preDecodedFrames[0].data, 0, 0);
                }
              } catch {
                log.warn('Failed to preprocess animated frames', cluster.base.url);
                preDecodedFrames = undefined;
              }
            }

            if (cancelled()) { retryMode = 'none'; return; }
            const animationData = animationController.preprocessAnimation(
              clusterId,
              offCanvas,
              offCtx,
              layers,
              s,
              scaleFactor,
              sampleScale,
              isAnimated,
              preDecodedFrames,
              false
            );
            const clusterData = activeClustersRef.current.get(clusterId);
            if (clusterData) {
              clusterData.animationData = alignSpawnAnimationLifetime(
                animationData, s, boostedSustain,
              );
            }
          }

          const boostedForce = s.destructForce * chargeMultiplier * (matterBoost?.forceMultiplier ?? 1);
          const boostedSettings = { ...s, sustainDuration: boostedSustain, destructForce: boostedForce, paletteSize: materialPaletteSize };
          // Create the particle pool from the union of animation silhouettes.
          // Otherwise frames after the first cannot reveal previously clear pixels.
          const initialAnimatedFrame = preDecodedFrames?.length && preDecodedFrames.length > 1
            ? preDecodedFrames[0].data : undefined;
          if (cancelled()) { retryMode = 'none'; return; }
          const spawnImageData = initialAnimatedFrame
            ? buildAnimatedSpawnFrame(preDecodedFrames!, s.transparencyThreshold)
            : staticPixelCache ?? offCtx.getImageData(0, 0, offCanvas.width, offCanvas.height);
          const system = systemRef.current!;

          if (!isAnimated && cachedAsset?.processedMaterialMap) {
            const cachedMap = cachedAsset.processedMaterialMap;
            const capacityState = getParticleCapacityState(
              system.freeIndices.length,
              system.maxParticles,
              cachedMap.particles.length,
            );
            if (capacityState === 'oversized') {
              retryMode = 'none';
              throw new Error('emote_exceeds_particle_pool');
            }
            if (capacityState === 'wait') {
              retryMode = 'capacity';
              throw new Error('particle_capacity_exhausted');
            }

            if (import.meta.env.DEV) console.debug('[SPAWN] fromMaterialMap clusterId=' + clusterId + ' pos=' + pos.x + ',' + pos.y);
            system.spawnFromMaterialMap(
              pos.x,
              pos.y,
              cachedMap,
              boostedSettings,
              clusterId
            );
          } else {
            const requiredParticles = countRequiredParticles(spawnImageData, s.transparencyThreshold);
            const capacityState = getParticleCapacityState(
              system.freeIndices.length,
              system.maxParticles,
              requiredParticles,
            );
            if (capacityState === 'oversized') {
              retryMode = 'none';
              log.warn('Emote requires more particles than the configured pool; dropping it', {
                code: cluster.base.code,
                required: requiredParticles,
                maxParticles: system.maxParticles,
              });
              throw new Error('emote_exceeds_particle_pool');
            }
            if (capacityState === 'wait') {
              retryMode = 'capacity';
              throw new Error('particle_capacity_exhausted');
            }

            if (import.meta.env.DEV) console.debug('[SPAWN] fromLayers clusterId=' + clusterId + ' pos=' + pos.x + ',' + pos.y + ' sw=' + sw + ' sh=' + sh + ' layers=' + layers.length + ' scale=' + scaleFactor);
            const materialMap = system.spawnParticlesFromLayers(
              pos.x,
              pos.y,
              maxW,
              maxH,
              sw,
              sh,
              scaleFactor,
              layers,
              boostedSettings,
              clusterId,
              isAnimated,
              spawnImageData,
              initialAnimatedFrame,
              !arcade
            );
            if (import.meta.env.DEV) console.debug('[SPAWN] fromLayers result=' + (materialMap ? materialMap.particles.length + ' particles' : 'null'));

            if (!materialMap) {
              throw new Error('material_map_failed');
            }

            if (!isAnimated || (preDecodedFrames && preDecodedFrames.length > 1)) {
              const asset = assetCacheRef.current.get(clusterKey);
              if (asset) {
                asset.processedMaterialMap = materialMap;
                // Keep the original quantized pixel frame and phase metadata;
                // cache hits must register a complete live cluster too.
                const active = activeClustersRef.current.get(clusterId);
                if (active) {
                  asset.processedCluster = active;
                  trimProcessedAssetCache(assetCacheRef.current);
                }
              }
            }
          }

          spawnSucceeded = true;
          const spawnedCluster = activeClustersRef.current.get(activeClusterId);
          if (spawnedCluster) beginClusterPlayback(spawnedCluster);

          safeSetTimeout(() => {
            safeSetTimeout(() => {
              activeClustersRef.current.delete(activeClusterId);

              layers.forEach((layer) => {
                const isCached = Array.from(assetCacheRef.current.values()).some((a) => a.img === layer.img);
                if (!isCached && layer.img && layer.img.parentNode === hiddenContainerRef.current) {
                  hiddenContainerRef.current?.removeChild(layer.img);
                }
              });
            }, 500);
          }, s.assemblyDuration + boostedSustain);
        }
      } catch (e) {
        const specialErrors = ['no_pixels', 'no_context', 'all_transparent', 'invalid_worker_buffer'];
        if (e instanceof Error) {
          if (e.message === 'particle_capacity_exhausted') {
            log.debug('Particle pool is full; deferring emote until capacity is available', {
              code: cluster.base.code,
              freeParticles: systemRef.current?.freeIndices.length ?? 0,
              activeParticles: systemRef.current?.activeCount ?? 0,
            });
            await new Promise((resolve) => setTimeout(resolve, CAPACITY_RETRY_DELAY_MS));
          } else if (e.message === 'emote_exceeds_particle_pool') {
            log.warn('Skipped emote that cannot fit in the configured particle pool', {
              code: cluster.base.code,
              maxParticles: systemRef.current?.maxParticles ?? 0,
            });
          } else if (specialErrors.includes(e.message) && clusterKey) {
            markCorruptAsset(clusterKey, cluster, assetCacheRef, imageCacheRef);
            log.warn('Skipped corrupt emote asset and cleared caches', {
              clusterKey,
              error: e.message,
            });
          } else {
            log.warn('Failed to load emote asset', e);
          }
        }
      } finally {
        if (!spawnSucceeded && clusterId && systemRef.current) {
          if (activeClustersRef.current.has(clusterId)) {
            activeClustersRef.current.delete(clusterId);
          }
        }
        if (!spawnSucceeded && clusterKey && !cancelled() && retryMode !== 'none') {
          const retries = spawnRetriesRef.current.get(retryKey) ?? 0;
          const retryLimit = retryMode === 'capacity' ? CAPACITY_RETRY_MAX : SPAWN_RETRY_MAX;
          if (retries < retryLimit) {
            spawnRetriesRef.current.set(retryKey, retries + 1);
            emoteQueueRef.current.push(rawCluster);
          } else {
            spawnRetriesRef.current.delete(retryKey);
            log.warn('Spawn retry limit reached; dropping queued emote', {
              code: cluster.base.code,
              retryMode,
              retries,
            });
          }
        }
        if (spawnSucceeded || cancelled() || retryMode === 'none') {
          spawnRetriesRef.current.delete(retryKey);
        }
        isProcessingRef.current = false;
        if (!unmountedRef.current) {
          onQueueProcessed(rawCluster);
        }
      }
    };

    process();
  }, [
    emoteQueueRef,
    emoteQueueVersion,
    readinessCheck,
    onQueueProcessed,
    loadImg,
    settingsRef,
    isProcessingRef,
    systemRef,
    animationControllerRef,
    canvasRef,
    workerRef,
    workerCallbacksRef,
    hiddenContainerRef,
    activeClustersRef,
    nextIdRef,
    assetCacheRef,
    imageCacheRef,
  ]);
}
