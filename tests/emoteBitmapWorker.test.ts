import { describe, expect, it, vi } from 'vitest';
import type { EmoteProcessRequest } from '../components/hooks/types';

describe('emote processor receives decoded bitmaps', () => {
  it('processes a revoked-URL source without fetching any URL and releases the bitmap', async () => {
    const messages: Array<{ type: string; imageData?: ArrayBuffer; error?: string }> = [];
    const scope: { onmessage?: (event: { data: EmoteProcessRequest }) => Promise<void>; postMessage: (data: {type: string; imageData?: ArrayBuffer; error?: string}) => void } = {
      postMessage: (data) => { messages.push(data); },
    };
    const fetchSpy = vi.fn(async () => { throw new Error('Network must not be touched'); });
    const close = vi.fn();
    const drawImage = vi.fn();
    const pixels = new Uint8ClampedArray([
      220, 120, 80, 255, 220, 120, 80, 255,
      220, 120, 80, 255, 220, 120, 80, 255,
    ]);
    const ctx = {
      clearRect: vi.fn(), drawImage, getImageData: () => new ImageData(pixels, 2, 2),
      imageSmoothingEnabled: false, imageSmoothingQuality: 'high',
    };
    vi.stubGlobal('self', scope);
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('OffscreenCanvas', class { getContext() { return ctx; } });
    vi.stubGlobal('ImageData', class {
      data: Uint8ClampedArray; width: number; height: number;
      constructor(data: Uint8ClampedArray, width: number, height: number) {
        this.data = data; this.width = width; this.height = height;
      }
    });
    try {
      await import('../utils/emoteProcessor.worker');
      const bitmap = { width: 2, height: 2, close } as unknown as ImageBitmap;
      const request: EmoteProcessRequest = {
        type: 'process', bitmaps: [bitmap], layerMeta: [{ x: 0, y: 0, w: 2, h: 2 }],
        canvasWidth: 2, canvasHeight: 2, targetWidth: 2, targetHeight: 2,
        numColors: 2, maxIterations: 2, sampleScale: 1,
        ditheringMethod: 'none', alphaThreshold: 10, id: 'previously-revoked-blob', paletteColors: [],
      };
      expect(scope.onmessage).toBeTypeOf('function');
      await scope.onmessage!({ data: request });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 2, 2);
      expect(messages).toHaveLength(1);
      expect(messages[0], JSON.stringify(messages)).toHaveProperty('type', 'processed');
      expect(new Uint8ClampedArray(messages[0].imageData!)).toHaveLength(16);
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
