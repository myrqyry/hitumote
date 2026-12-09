// Emote Processor Worker
// Handles full pipeline off the main thread: draw layers → read pixels → quantize → map to theme palette → return material data
// Uses OffscreenCanvas + createImageBitmap — no DOM access needed

import {
  quantizeBufferWithThemePalette,
  type ColorPoint,
  type DitheringMethod,
} from './colorScience';
import { pixelOEToTarget } from './pixelOEResize';

interface LayerMeta {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface RGBColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

interface ProcessRequest {
  type: 'process';
  bitmaps: ImageBitmap[];
  layerMeta: LayerMeta[];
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
}

// --- Worker message handler ---

self.onmessage = async (e: MessageEvent) => {
  const msg = e.data;

  if (msg.type === 'process') {
    const bitmaps: ImageBitmap[] = (msg as ProcessRequest).bitmaps ?? [];
    try {
      const req = msg as ProcessRequest;
      const {
        layerMeta,
        canvasWidth,
        canvasHeight,
        targetWidth,
        targetHeight,
        numColors,
        maxIterations,
        ditheringMethod,
        alphaThreshold,
        id,
        paletteColors,
      } = req;

      // Bitmap ownership arrived via postMessage transfer; this worker must
      // not try to fetch potentially revoked blob URLs or blocked CDN URLs.
      if (bitmaps.length !== layerMeta.length) throw new Error('Invalid transferred emote layer count');

      const canvas = new OffscreenCanvas(canvasWidth, canvasHeight);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        (self as unknown as Worker).postMessage({ type: 'error', error: 'Failed to get OffscreenCanvas context', id });
        return;
      }

      ctx.clearRect(0, 0, canvasWidth, canvasHeight);
      ctx.imageSmoothingEnabled = false;
      ctx.imageSmoothingQuality = 'high';

      for (let i = 0; i < bitmaps.length; i++) {
        const meta = layerMeta[i];
        ctx.drawImage(bitmaps[i], meta.x, meta.y, meta.w, meta.h);
      }

      const imgData = ctx.getImageData(0, 0, canvasWidth, canvasHeight);

      // PixelOE sees the source composite before any downscaling.
      // Its output is the final particle grid, never post-upscaled.
      const small = pixelOEToTarget(imgData, targetWidth, targetHeight);
      const raw = small.data;

      let hasPixels = false;
      for (let i = 3; i < raw.length; i += 4) {
        if (raw[i] > alphaThreshold) {
          hasPixels = true;
          break;
        }
      }
      if (!hasPixels) {
        (self as unknown as Worker).postMessage({ type: 'error', error: 'No visible pixels after drawing', id });
        return;
      }

      // k-means → theme palette map → assign → dither (shared with main-thread fallback)
      const themePalette: ColorPoint[] = (paletteColors ?? []).map((c) => ({
        r: c.r,
        g: c.g,
        b: c.b,
        a: c.a,
      }));
      const finalPixels = quantizeBufferWithThemePalette(raw, small.width, small.height, {
        numColors,
        maxIterations,
        ditheringMethod,
        paletteColors: themePalette.length > 0 ? themePalette : undefined,
        alphaThreshold,
      });

      const resultBuffer = finalPixels.buffer.slice(0) as ArrayBuffer;

      (self as unknown as Worker).postMessage(
        {
          type: 'processed',
          imageData: resultBuffer,
          width: small.width,
          height: small.height,
          id,
        },
        [resultBuffer]
      );

    } catch (err) {
      (self as unknown as Worker).postMessage({
        type: 'error',
        error: err instanceof Error ? err.message : 'Unknown worker error',
        id: msg.id,
      });
    } finally {
      // The receiving worker owns these transferred GPU resources. Always
      // release them, including when quantization or canvas setup fails.
      for (const bitmap of bitmaps) bitmap.close();
    }
  }
};
