import { describe, expect, it } from 'vitest';
import { buildEmoteProcessRequest } from '../components/hooks/types';

describe('buildEmoteProcessRequest', () => {
  it('transfers decoded source layers instead of re-fetching expired blob URLs', () => {
    const bitmap = { width: 2, height: 2, close() {} } as unknown as ImageBitmap;
    const request = buildEmoteProcessRequest(
      [{ img: { src: 'blob:https://example.invalid/expired' } as HTMLImageElement, x: 0, y: 0, w: 2, h: 2 }],
      1, 2, 2,
      { numColors: 2, maxIterations: 2, sampleScale: 1, targetWidth: 2, targetHeight: 2,
        ditheringMethod: 'none', alphaThreshold: 10, id: 'blob-case', paletteColors: [], bitmaps: [bitmap] }
    );
    expect(request.bitmaps).toEqual([bitmap]);
    expect(request).not.toHaveProperty('urls');
  });
  it('keeps highest-resolution layer geometry and separately declares the particle output size', () => {
    const request = buildEmoteProcessRequest(
      [
        {
          img: { src: 'https://cdn.example/emote.png' } as HTMLImageElement,
          x: 10,
          y: 6,
          w: 20,
          h: 8,
        },
      ],
      1,
      120,
      60,
      {
        numColors: 16,
        maxIterations: 8,
        sampleScale: 1,
        targetWidth: 75,
        targetHeight: 30,
        ditheringMethod: 'none',
        alphaThreshold: 10,
        id: 'cluster-1',
        paletteColors: [],
        bitmaps: [{ width: 20, height: 8, close() {} } as unknown as ImageBitmap],
      }
    );

    expect(request.canvasWidth).toBe(120);
    expect(request.canvasHeight).toBe(60);
    expect(request.targetWidth).toBe(75);
    expect(request.targetHeight).toBe(30);
    expect(request.layerMeta).toEqual([
      {
        x: 10,
        y: 6,
        w: 20,
        h: 8,
      },
    ]);
  });
});
