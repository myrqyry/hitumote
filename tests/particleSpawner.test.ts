import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { generateMaterialMapFromLayers } from '../utils/particleSpawner';

const originalGetContext = HTMLCanvasElement.prototype.getContext;

class MockImageData {
  data: Uint8ClampedArray;
  width: number;
  height: number;

  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data;
    this.width = width;
    this.height = height;
  }
}

global.ImageData = MockImageData as unknown as typeof ImageData;

function makeImageData(r: number, g: number, b: number, a = 255, width = 1, height = 1) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = a;
  }

  return new ImageData(data, width, height);
}

describe('generateMaterialMapFromLayers', () => {
  afterEach(() => {
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: originalGetContext,
    });
  });

  it('uses processed image data when provided', () => {
    const rawImageData = makeImageData(0, 255, 0);
    const processedImageData = makeImageData(255, 0, 0);
    const context = {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      getImageData: vi.fn(() => rawImageData),
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
    } as unknown as CanvasRenderingContext2D;

    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: (contextId: string) => contextId === '2d' ? context : null,
    });

    const map = (generateMaterialMapFromLayers as (...args: unknown[]) => ReturnType<typeof generateMaterialMapFromLayers>)(
      1,
      1,
      1,
      1,
      1,
      [{ img: { complete: true }, x: 0, y: 0, w: 1, h: 1 }],
      { ...DEFAULT_SETTINGS, advancedMaterialDetection: false, transparencyThreshold: 1 },
      {},
      () => '#ffffff',
      false,
      processedImageData
    );

    expect(map?.particles).toHaveLength(1);
    expect(map?.particles[0].color).toBe('rgb(255,0,0)');
  });

  it('scales processed image data to the requested spawn size', () => {
    const rawImageData = makeImageData(0, 255, 0, 255, 2, 2);
    const processedImageData = makeImageData(255, 0, 0);
    const context = {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      getImageData: vi.fn(() => rawImageData),
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
    } as unknown as CanvasRenderingContext2D;

    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: (contextId: string) => contextId === '2d' ? context : null,
    });

    const map = (generateMaterialMapFromLayers as (...args: unknown[]) => ReturnType<typeof generateMaterialMapFromLayers>)(
      2,
      2,
      2,
      2,
      1,
      [{ img: { complete: true }, x: 0, y: 0, w: 2, h: 2 }],
      { ...DEFAULT_SETTINGS, advancedMaterialDetection: false, transparencyThreshold: 1 },
      {},
      () => '#ffffff',
      false,
      processedImageData
    );

    expect(map?.width).toBe(2);
    expect(map?.height).toBe(2);
    expect(map?.particles).toHaveLength(4);
    expect(map?.particles.every((particle) => particle.color === 'rgb(255,0,0)')).toBe(true);
  });
});
