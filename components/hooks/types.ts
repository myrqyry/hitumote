import { ParticleSystem } from '../../utils/physicsEngine';
import { CompositeLayer } from '../../utils/particleSpawner';
import { AnimationController } from '../../utils/animationController';
import { AppSettings } from '../../types';

export type WorkerCallback = {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
};

export type WorkerCallbackMap = Map<string, WorkerCallback>;

export type ClusterPixelFrame = {
  pixels: Uint8ClampedArray;
  w: number;
  h: number;
  origW?: number;
  origH?: number;
};

export type ActiveCluster = {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  layers: CompositeLayer[];
  w: number;
  h: number;
  scale: number;
  isAnimated: boolean;
  emoteUrl?: string;
  origW?: number;
  origH?: number;
  sampleScale?: number;
  animationData?: ReturnType<AnimationController['preprocessAnimation']>;
  startTime?: number;
  staticPixelCache?: ImageData;
};

export type AssetCacheEntry = {
  img: HTMLImageElement;
  isAnimated: boolean;
  processedMaterialMap?: ReturnType<ParticleSystem['spawnParticlesFromLayers']>;
  /** Reusable rendered pixels/animation receipt for cached spawns.
   * A material map alone isn't sufficient for duplicate accounting or color
   * updates in the physics renderer.
   */
  processedCluster?: ActiveCluster;
};

export interface QueuedEmoteCluster {
  id: string;
  base: { code: string; id: string; url: string; altUrls?: string[]; zeroWidth: boolean; provider: 'twitch' | 'twitch-cheer' | 'kick' | '7tv' | 'bttv' | 'ffz' };
  overlays: Array<{ code: string; id: string; url: string; altUrls?: string[]; zeroWidth: boolean; provider: 'twitch' | 'twitch-cheer' | 'kick' | '7tv' | 'bttv' | 'ffz' }>;
  source?: { platform: 'twitch' | 'kick'; channel: string; login: string; displayName: string; userId?: string; badges: Record<string, string>; bits: number; accessTier: string };
}

/**
 * Context bundle for useParticleSpawner hook.
 * Groups related refs to narrow the interface and improve locality.
 */
export interface SpawnerContext {
  emoteQueue: { ref: React.MutableRefObject<QueuedEmoteCluster[]>; version: number };
  onQueueProcessed: (item: QueuedEmoteCluster) => void;
  loadImg: (url: string, altUrls?: string[]) => Promise<HTMLImageElement>;
  assets: {
    cache: React.MutableRefObject<Map<string, AssetCacheEntry>>;
    images: React.MutableRefObject<Map<string, HTMLImageElement>>;
  };
  systems: {
    physics: React.MutableRefObject<ParticleSystem | null>;
    animation: React.MutableRefObject<AnimationController | null>;
  };
  settings: React.MutableRefObject<AppSettings>;
  worker: {
    ref: React.MutableRefObject<Worker | null>;
    callbacks: React.MutableRefObject<WorkerCallbackMap>;
  };
  canvas: React.RefObject<HTMLCanvasElement | null>;
  hiddenContainer: React.RefObject<HTMLDivElement | null>;
  activeClusters: React.MutableRefObject<Map<string, ActiveCluster>>;
  nextId: React.MutableRefObject<number>;
  isProcessing: React.MutableRefObject<boolean>;
}

/**
 * Layer metadata for OffscreenCanvas worker.
 * Position and size of each emote layer in the composite canvas.
 */
export interface WorkerLayerMeta {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
  * RGB color point for palette mapping.
  */
 export interface RGBColor {
    r: number;
    g: number;
    b: number;
    a: number;
  }

  /**
  * Emote processing request DTO for worker communication.
  * Shared contract between main thread and OffscreenCanvas worker.
  */
  export type DitheringMethod = 'floyd-steinberg' | 'atkinson' | 'sierra-lite' | 'bayer2x2' | 'bayer2x2-h' | 'bayer2x2-v' | 'bayer2x2-d' | 'bayer4x4' | 'bayer8x8' | 'none';

  export type EmoteProcessRequest = {
    type: 'process';
    // Decoded images transferred from the loader; never re-fetch src/blob URLs.
    bitmaps: ImageBitmap[];
    layerMeta: WorkerLayerMeta[];
    canvasWidth: number;
    canvasHeight: number;
    targetWidth: number;
    targetHeight: number;
    numColors: number;
    maxIterations: number;
    sampleScale: number;
    ditheringMethod: DitheringMethod;
    alphaThreshold: number;
    id: string;
    paletteColors: RGBColor[];
  };

  export function buildEmoteProcessRequest(
    layers: CompositeLayer[],
    scaleFactor: number,
    targetWidth: number,
    targetHeight: number,
    options: {
      numColors: number;
      maxIterations: number;
      sampleScale: number;
      targetWidth: number;
      targetHeight: number;
      ditheringMethod: DitheringMethod;
      alphaThreshold: number;
      id: string;
      paletteColors: RGBColor[];
      bitmaps: ImageBitmap[];
    }
  ): EmoteProcessRequest {
    const sampledScale = scaleFactor / Math.max(1, options.sampleScale);

    return {
      type: 'process',
      bitmaps: options.bitmaps,
      layerMeta: layers.map(l => ({
        x: l.x * sampledScale,
        y: l.y * sampledScale,
        w: Math.round(l.w * sampledScale),
        h: Math.round(l.h * sampledScale),
      })),
      canvasWidth: targetWidth,
      canvasHeight: targetHeight,
      targetWidth: options.targetWidth,
      targetHeight: options.targetHeight,
      numColors: options.numColors,
      maxIterations: options.maxIterations,
      sampleScale: options.sampleScale,
      ditheringMethod: options.ditheringMethod,
      alphaThreshold: options.alphaThreshold,
      id: options.id,
      paletteColors: options.paletteColors,
    };
  }
