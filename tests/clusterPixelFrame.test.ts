import { describe, expect, it, vi, beforeEach } from 'vitest';
import { resolveClusterPixelFrame } from '../components/hooks/clusterPixelFrame';
import { AnimationController } from '../utils/animationController';
import type { ActiveCluster } from '../components/hooks/types';

class MockImageData {
  data: Uint8ClampedArray;
  width: number;
  height: number;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
  }
}

global.ImageData = MockImageData as unknown as typeof ImageData;

describe('resolveClusterPixelFrame', () => {
  let ctx: CanvasRenderingContext2D;

  beforeEach(() => {
    ctx = {
      getImageData: vi.fn(() => new ImageData(4, 4)),
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      imageSmoothingEnabled: true,
    } as unknown as CanvasRenderingContext2D;
  });

  it('reuses an existing static pixel cache without reading the canvas again', () => {
    const staticPixelCache = new ImageData(4, 4);
    const data: ActiveCluster = {
      canvas: document.createElement('canvas'),
      ctx,
      layers: [],
      w: 4,
      h: 4,
      scale: 1,
      isAnimated: false,
      staticPixelCache,
    };

    const frame = resolveClusterPixelFrame(data, null, Date.now());

    expect(frame?.pixels).toBe(staticPixelCache.data);
    expect(ctx.getImageData).not.toHaveBeenCalled();
  });

  it('lazily captures and caches static pixel data once', () => {
    const data: ActiveCluster = {
      canvas: document.createElement('canvas'),
      ctx,
      layers: [],
      w: 4,
      h: 4,
      scale: 1,
      isAnimated: false,
    };

    const frame = resolveClusterPixelFrame(data, null, Date.now());

    expect(frame?.pixels).toBe(data.staticPixelCache?.data);
    expect(ctx.getImageData).toHaveBeenCalledTimes(1);
  });

  it('prefers animated frame data when a phase is available', () => {
    const animationController = new AnimationController();
    const frameData = new ImageData(4, 4);
      const data: ActiveCluster = {
        canvas: document.createElement('canvas'),
        ctx,
        layers: [],
        w: 4,
        h: 4,
        scale: 1,
        isAnimated: true,
      startTime: 1,
        animationData: {
          frames: [{ data: frameData, timestamp: 0, duration: 1000 }],
          phases: [{ type: 'assemble', startTime: 0, duration: 1000 }],
          totalDuration: 1000,
          isAnimated: true,
        },
      } as ActiveCluster;

    const frame = resolveClusterPixelFrame(data, animationController, 501);

    expect(frame?.pixels).toStrictEqual(frameData.data);
    expect(ctx.getImageData).not.toHaveBeenCalled();
  });
});
