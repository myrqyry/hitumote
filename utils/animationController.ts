// Animation controller for sophisticated animated emote support
// Handles frame preprocessing, phase management, and dynamic re-sampling

import { AppSettings } from '../types';
import { CompositeLayer } from './particleSpawner';
import { createLogger } from './logger';
import { MAX_MATERIAL_MOTION_LIFETIME_MS } from './materialMotion';
import { isAlphaCovered } from './alphaCoverage';
import { WeightedLruCache } from './lruCache';
import { toEmoteRequestUrl } from './emoteUrl';

const log = createLogger('animationController');

export interface AnimationFrame {
  data: ImageData;
  timestamp: number;
  duration: number;
}

/** Allocate one material pixel at every position that is visible in any frame.
 * ParticleSystem cannot create new pixels during sustain, so the first-frame
 * silhouette alone would permanently mask pixels that appear in later frames.
 * This buffer is only for spawning; each original frame remains unmodified and
 * continues to determine actual per-pixel opacity during playback.
 */
export function buildAnimatedSpawnFrame(frames: readonly AnimationFrame[], alphaThreshold: number): ImageData {
  if (!frames.length) throw new Error('Animated spawn requires at least one frame');
  const { width, height } = frames[0].data;
  const result = new Uint8ClampedArray(frames[0].data.data);
  for (let frameIndex = 1; frameIndex < frames.length; frameIndex++) {
    const next = frames[frameIndex].data;
    if (next.width !== width || next.height !== height) throw new Error('Animated frame dimensions differ');
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const resultCovered = isAlphaCovered(result[i + 3], x, y, alphaThreshold);
        const nextCovered = isAlphaCovered(next.data[i + 3], x, y, alphaThreshold);
        if (!resultCovered && nextCovered) {
          result[i] = next.data[i];
          result[i + 1] = next.data[i + 1];
          result[i + 2] = next.data[i + 2];
          result[i + 3] = next.data[i + 3];
        }
      }
    }
  }
  return new ImageData(result, width, height);
}

const SOURCE_CACHE_MAX = 64;
const DECODED_CACHE_MAX = 32;
const MAX_COMPOSITE_CYCLE_MS = 10000;
const MAX_COMPOSITE_FRAMES = 240;

const sourceBufferCache = new WeightedLruCache<string, ArrayBuffer>(SOURCE_CACHE_MAX, 16 * 1024 * 1024, buffer => buffer.byteLength);
const sourceBufferInflight = new Map<string, Promise<ArrayBuffer | null>>();
const animationStatusCache = new WeightedLruCache<string, boolean>(512, 512, () => 1);
const decodedFrameCache = new WeightedLruCache<string, AnimationFrame[]>(DECODED_CACHE_MAX, 64 * 1024 * 1024,
  frames => frames.reduce((sum, frame) => sum + frame.data.data.byteLength + 32, 0));
const decodedFrameInflight = new Map<string, Promise<AnimationFrame[] | null>>();

function sequenceDuration(frames: AnimationFrame[]): number {
  return frames.reduce((sum, frame) => sum + Math.max(1, frame.duration), 0);
}

function gcd(a: number, b: number): number {
  let x = Math.max(1, Math.round(a));
  let y = Math.max(1, Math.round(b));
  while (y !== 0) {
    const next = x % y;
    x = y;
    y = next;
  }
  return x;
}

function cappedLcm(a: number, b: number, cap: number): number {
  const x = Math.max(1, Math.round(a));
  const y = Math.max(1, Math.round(b));
  const candidate = (x / gcd(x, y)) * y;
  return candidate > cap ? cap : candidate;
}

export function buildCompositeTimeline(
  decodedFramesByLayer: (AnimationFrame[] | null)[]
): Array<{ timestamp: number; duration: number }> | null {
  const animatedLayers = decodedFramesByLayer.filter(
    (frames): frames is AnimationFrame[] => !!frames && frames.length > 1
  );
  if (animatedLayers.length === 0) return null;

  const durations = animatedLayers.map(sequenceDuration).filter((duration) => duration > 0);
  if (durations.length === 0) return null;

  let cycleDuration = durations[0];
  for (let i = 1; i < durations.length; i++) {
    cycleDuration = cappedLcm(cycleDuration, durations[i], MAX_COMPOSITE_CYCLE_MS);
  }
  cycleDuration = Math.min(MAX_COMPOSITE_CYCLE_MS, Math.max(1, cycleDuration));

  const boundaries = new Set<number>([0, cycleDuration]);
  for (const frames of animatedLayers) {
    const layerDuration = sequenceDuration(frames);
    if (layerDuration <= 0) continue;

    for (let loopStart = 0; loopStart < cycleDuration; loopStart += layerDuration) {
      let timestamp = loopStart;
      for (const frame of frames) {
        if (timestamp > 0 && timestamp < cycleDuration) boundaries.add(timestamp);
        timestamp += Math.max(1, frame.duration);
      }
      if (timestamp > 0 && timestamp < cycleDuration) boundaries.add(timestamp);
    }
  }

  let sorted = Array.from(boundaries).sort((a, b) => a - b);
  if (sorted.length - 1 > MAX_COMPOSITE_FRAMES) {
    const step = cycleDuration / MAX_COMPOSITE_FRAMES;
    sorted = Array.from({ length: MAX_COMPOSITE_FRAMES + 1 }, (_, index) => index * step);
  }

  return sorted.slice(0, -1).map((timestamp, index) => ({
    timestamp,
    duration: Math.max(1, sorted[index + 1] - timestamp),
  }));
}

function frameAtTime(frames: AnimationFrame[], timestamp: number): AnimationFrame {
  const totalDuration = sequenceDuration(frames);
  if (totalDuration <= 0) return frames[0];

  let elapsed = timestamp % totalDuration;
  for (const frame of frames) {
    const duration = Math.max(1, frame.duration);
    if (elapsed < duration) return frame;
    elapsed -= duration;
  }
  return frames[frames.length - 1];
}

export function composeAnimationFrames(
  layers: CompositeLayer[],
  decodedFramesByLayer: (AnimationFrame[] | null)[],
  targetWidth: number,
  targetHeight: number,
  scale: number,
  sampleScale: number
): AnimationFrame[] | null {
  const timeline = buildCompositeTimeline(decodedFramesByLayer);
  if (!timeline) return null;

  const layerCanvases = decodedFramesByLayer.map((frames) => {
    if (!frames || frames.length <= 1) return null;
    const canvas = new OffscreenCanvas(frames[0].data.width, frames[0].data.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    return ctx ? { canvas, ctx } : null;
  });
  const targetCanvas = new OffscreenCanvas(targetWidth, targetHeight);
  const targetCtx = targetCanvas.getContext('2d', { willReadFrequently: true });
  if (!targetCtx) return null;

  targetCtx.imageSmoothingEnabled = false;
  const layerScale = scale / sampleScale;

  return timeline.map((timelineFrame) => {
    targetCtx.clearRect(0, 0, targetWidth, targetHeight);

    layers.forEach((layer, index) => {
      const frames = decodedFramesByLayer[index];
      const decoded = layerCanvases[index];
      if (frames && frames.length > 1 && decoded) {
        const frame = frameAtTime(frames, timelineFrame.timestamp);
        decoded.ctx.clearRect(0, 0, decoded.canvas.width, decoded.canvas.height);
        decoded.ctx.putImageData(frame.data, 0, 0);
        targetCtx.drawImage(
          decoded.canvas,
          layer.x * layerScale,
          layer.y * layerScale,
          Math.round(layer.w * layerScale),
          Math.round(layer.h * layerScale)
        );
        return;
      }

      targetCtx.drawImage(
        layer.img,
        layer.x * layerScale,
        layer.y * layerScale,
        Math.round(layer.w * layerScale),
        Math.round(layer.h * layerScale)
      );
    });

    return {
      data: targetCtx.getImageData(0, 0, targetWidth, targetHeight),
      timestamp: timelineFrame.timestamp,
      duration: timelineFrame.duration,
    };
  });
}

// Check if ImageDecoder API is available
export function isImageDecoderSupported(): boolean {
  return typeof ImageDecoder !== 'undefined';
}

// Determine MIME type from URL
function getMimeType(url: string, bytes?: ArrayBuffer): string {
  if (bytes && bytes.byteLength >= 12) {
    const d = new Uint8Array(bytes);
    if (d[0] === 0x89 && d[1] === 0x50 && d[2] === 0x4e && d[3] === 0x47) return 'image/png';
    if (d[0] === 0x47 && d[1] === 0x49 && d[2] === 0x46 && d[3] === 0x38) return 'image/gif';
    if (d[0] === 0x52 && d[1] === 0x49 && d[2] === 0x46 && d[3] === 0x46 &&
        d[8] === 0x57 && d[9] === 0x45 && d[10] === 0x42 && d[11] === 0x50) return 'image/webp';
    if (d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff) return 'image/jpeg';
    if (d[4] === 0x66 && d[5] === 0x74 && d[6] === 0x79 && d[7] === 0x70 &&
        d[8] === 0x61 && d[9] === 0x76 && d[10] === 0x69 && (d[11] === 0x66 || d[11] === 0x73)) return 'image/avif';
  }
  const lower = url.toLowerCase();
  if (lower.includes('.avif')) return 'image/avif';
  if (lower.includes('.webp')) return 'image/webp';
  if (lower.includes('.gif')) return 'image/gif';
  if (lower.includes('.png')) return 'image/png';
  // 7TV/7tv.app default to WebP
  if (lower.includes('cdn.7tv.app') || lower.includes('cdn.betterttv.net')) return 'image/webp';
  // Twitch CDN URLs have no extension and are predominantly GIF
  if (lower.includes('static-cdn.jtvnw.net') || lower.includes('cdn.bttv.net') || lower.includes('clips.twitch.tv')) return 'image/gif';
  return 'image/webp';
}

// Detects errors that are expected and non-actionable in restricted environments
// (OBS Browser Source, strict corporate proxies, etc.). These typically surface
// as CSP violations or opaque network failures when fetching third-party emote CDNs.
function isExpectedNetworkOrCSPError(err: unknown): boolean {
  if (!err) return false;

  const message = err instanceof Error ? err.message : String(err);
  const lower = message.toLowerCase();

  if (lower.includes('content security policy') ||
      lower.includes('violates') ||
      lower.includes('refused to connect') ||
      lower.includes('failed to fetch') ||
      lower.includes('networkerror') ||
      lower.includes('cors') ||
      lower.includes('cross-origin')) {
    return true;
  }

  // DOMException names commonly thrown in these scenarios
  if (err instanceof DOMException) {
    const name = err.name;
    if (name === 'AbortError' || name === 'NetworkError' || name === 'SecurityError') {
      return true;
    }
  }

  return false;
}

async function getAnimationSourceBuffer(url: string): Promise<ArrayBuffer | null> {
  const cached = sourceBufferCache.get(url);
  if (cached) {
    return cached;
  }

  const inflight = sourceBufferInflight.get(url);
  if (inflight) return inflight;

  const request = (async () => {
    const response = await fetch(toEmoteRequestUrl(url));
    if (!response.ok) return null;
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength < 12) return null;
    sourceBufferCache.set(url, buffer);
    return buffer;
  })();

  sourceBufferInflight.set(url, request);
  try {
    return await request;
  } finally {
    sourceBufferInflight.delete(url);
  }
}

// Check if an image is animated using ImageDecoder
export async function isImageAnimated(url: string): Promise<boolean> {
  if (!isImageDecoderSupported()) return false;

  const cachedDecoded = decodedFrameCache.get(url);
  if (cachedDecoded) {
    return true;
  }
  const status = animationStatusCache.get(url);
  if (status !== undefined) return status;

  try {
    const buffer = await getAnimationSourceBuffer(url);
    if (!buffer) return false;

    const decoder = new ImageDecoder({
      data: new Uint8Array(buffer),
      type: getMimeType(url, buffer),
    });

    try {
      await decoder.tracks.ready;
      const track = decoder.tracks.selectedTrack;
      const animated = !!track?.animated && (track.frameCount ?? 0) > 1;
      animationStatusCache.set(url, animated);
      return animated;
    } finally {
      decoder.close();
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'InvalidStateError') {
      return false;
    }
    // CSP blocks, network errors, and restricted environments (OBS) are expected.
    // These are not actionable failures for emote animation support.
    if (isExpectedNetworkOrCSPError(err)) {
      return false;
    }
    log.warn('isImageAnimated failed', err);
    return false;
  }
}

async function decodeAnimatedFramesImpl(url: string): Promise<AnimationFrame[] | null> {
  const buffer = await getAnimationSourceBuffer(url);
  if (!buffer) return null;

  const decoder = new ImageDecoder({
    data: new Uint8Array(buffer),
    type: getMimeType(url, buffer),
  });

  try {
    await decoder.tracks.ready;
    const track = decoder.tracks.selectedTrack;
    if (!track || !track.animated || track.frameCount <= 1) {
      animationStatusCache.set(url, false);
      return null;
    }

    const frames: AnimationFrame[] = [];
    let timestamp = 0;

    for (let i = 0; i < track.frameCount; i++) {
      const result = await decoder.decode({ frameIndex: i });
      const frame = result.image as VideoFrame;

      try {
        // Convert VideoFrame to ImageData via a temporary canvas
        const tempCanvas = new OffscreenCanvas(frame.displayWidth, frame.displayHeight);
        const tempCtx = tempCanvas.getContext('2d', { willReadFrequently: true });
        if (!tempCtx) continue;

        tempCtx.drawImage(frame, 0, 0);
        const imageData = tempCtx.getImageData(0, 0, tempCanvas.width, tempCanvas.height);

        // Duration in ms — VideoFrame.duration is in microseconds
        const duration = Math.max(1, typeof frame.duration === 'number' ? frame.duration / 1000 : 100);

        frames.push({ data: imageData, timestamp, duration });
        timestamp += duration;
      } finally {
        // Clean up VideoFrame to avoid memory leaks
        frame.close();
      }
    }

    if (frames.length > 1) {
      animationStatusCache.set(url, true);
      return frames;
    }
    animationStatusCache.set(url, false);
    return null;
  } finally {
    decoder.close();
  }
}

// Decode all frames from an animated image (WebP/AVIF/GIF) using ImageDecoder.
// Successful decodes are cached by URL; concurrent callers share one decode.
export async function decodeAnimatedFrames(url: string): Promise<AnimationFrame[] | null> {
  if (!isImageDecoderSupported()) return null;

  const cached = decodedFrameCache.get(url);
  if (cached) {
    return cached;
  }

  const inflight = decodedFrameInflight.get(url);
  if (inflight) return inflight;

  const request = (async () => {
    try {
      const frames = await decodeAnimatedFramesImpl(url);
      if (frames) decodedFrameCache.set(url, frames);
      return frames;
    } catch (err) {
      // CSP blocks, network errors, and restricted environments (OBS) are expected.
      // These are not actionable failures for emote animation support.
      if (isExpectedNetworkOrCSPError(err)) {
        return null;
      }
      log.warn('decodeAnimatedFrames failed', err);
      return null;
    }
  })();

  decodedFrameInflight.set(url, request);
  try {
    return await request;
  } finally {
    decodedFrameInflight.delete(url);
  }
}

export interface AnimationPhase {
  type: 'assemble' | 'sustain' | 'destruct';
  startTime: number;
  duration: number;
}

export interface ProcessedAnimation {
  frames: AnimationFrame[];
  phases: AnimationPhase[];
  totalDuration: number;
  isAnimated: boolean;
}

export class AnimationController {
  private frameCache = new Map<string, ProcessedAnimation>();

  constructor() {
    // Initialize cache
  }

  // Preprocess animation frames for efficient playback
  preprocessAnimation(
    clusterId: string,
    canvas: HTMLCanvasElement,
    ctx: CanvasRenderingContext2D,
    _layers: CompositeLayer[],
    settings: AppSettings,
    scale: number,
    sampleScale: number,
    isAnimated: boolean,
    preDecodedFrames?: AnimationFrame[],
    cacheResult = true
  ): ProcessedAnimation | null {
    const cacheKey = `${clusterId}_${canvas.width}x${canvas.height}_${scale}_${sampleScale}_${settings.assemblyDuration}_${settings.sustainDuration}_${MAX_MATERIAL_MOTION_LIFETIME_MS}_${isAnimated}`;
    const cached = cacheResult ? this.frameCache.get(cacheKey) : undefined;
    if (cached) return cached;

    let frames: AnimationFrame[];

    if (preDecodedFrames && preDecodedFrames.length > 1) {
      // Use pre-decoded frames from ImageDecoder (animated emote)
      frames = preDecodedFrames.map((frame) => {
        if (frame.data.width === canvas.width && frame.data.height === canvas.height) {
          return frame;
        }

        const sourceCanvas = new OffscreenCanvas(frame.data.width, frame.data.height);
        const sourceCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
        const targetCanvas = new OffscreenCanvas(canvas.width, canvas.height);
        const targetCtx = targetCanvas.getContext('2d', { willReadFrequently: true });

        if (!sourceCtx || !targetCtx) {
          return frame;
        }

        sourceCtx.putImageData(frame.data, 0, 0);
        targetCtx.clearRect(0, 0, canvas.width, canvas.height);
        targetCtx.imageSmoothingEnabled = false;
        targetCtx.drawImage(sourceCanvas, 0, 0, canvas.width, canvas.height);

        return {
          data: targetCtx.getImageData(0, 0, canvas.width, canvas.height),
          timestamp: frame.timestamp,
          duration: frame.duration,
        };
      });
    } else {
      // Single static frame from the canvas
      frames = [];
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      frames.push({
        data: imageData,
        timestamp: 0,
        duration: 1000
      });
    }

    const phases: AnimationPhase[] = [];

    // Define phases based on settings
    phases.push({
      type: 'assemble',
      startTime: 0,
      duration: settings.assemblyDuration
    });

    // Phase 2: Sustain (animation plays)
    phases.push({
      type: 'sustain',
      startTime: settings.assemblyDuration,
      duration: settings.sustainDuration
    });

    // Phase 3: Destruct (frozen final state)
    phases.push({
      type: 'destruct',
      startTime: settings.assemblyDuration + settings.sustainDuration,
      duration: MAX_MATERIAL_MOTION_LIFETIME_MS
    });

    const processed: ProcessedAnimation = {
      frames,
      phases,
      totalDuration: settings.assemblyDuration + settings.sustainDuration + MAX_MATERIAL_MOTION_LIFETIME_MS,
      isAnimated
    };

    // Cache the result
    if (cacheResult) this.frameCache.set(cacheKey, processed);

    // Memory management — batch-evict oldest 20% when over capacity
    if (this.frameCache.size > 50) {
      const keysToDelete = Math.ceil(this.frameCache.size * 0.2);
      const iter = this.frameCache.keys();
      for (let i = 0; i < keysToDelete; i++) {
        const key = iter.next().value;
        if (key) this.frameCache.delete(key);
      }
    }

    return processed;
  }

  // Get current phase for a given time
  getCurrentPhase(phases: AnimationPhase[], elapsedTime: number): AnimationPhase | null {
    for (const phase of phases) {
      if (elapsedTime >= phase.startTime && elapsedTime < phase.startTime + phase.duration) {
        return phase;
      }
    }
    return null;
  }

  // Get appropriate frame for current phase and time
  getFrameForPhase(
    frames: AnimationFrame[],
    phase: AnimationPhase,
    elapsedTime: number,
    playbackRate = 1
  ): AnimationFrame | null {
    if (frames.length === 0) return null;
    if (frames.length === 1) return frames[0];

    if (phase.type === 'assemble') {
      return frames[0];
    } else if (phase.type === 'sustain') {
      const phaseElapsed = (elapsedTime - phase.startTime) * Math.max(0.1, playbackRate);

      // Compute total animation duration from real frame durations
      const totalFrameDuration = frames.reduce((sum, f) => sum + f.duration, 0);
      if (totalFrameDuration <= 0) return frames[0];

      // Find which frame we're at based on real timing
      let accumulated = phaseElapsed % totalFrameDuration;
      for (let i = 0; i < frames.length; i++) {
        accumulated -= frames[i].duration;
        if (accumulated <= 0) return frames[i];
      }
      return frames[frames.length - 1];
    } else if (phase.type === 'destruct') {
      return frames[frames.length - 1];
    }

    return frames[0];
  }

  // Clear cache for specific cluster
  clearCache(clusterId: string) {
    for (const key of this.frameCache.keys()) {
      if (key.startsWith(clusterId)) {
        this.frameCache.delete(key);
      }
    }
  }
}
