import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { generateMaterialMapFromLayers } from '../utils/particleSpawner';
import { cleanDownscaleAndColorMap } from '../utils/colorScience';

class FakeImageData {
  constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
}
vi.stubGlobal('ImageData', FakeImageData);
const originalContext = HTMLCanvasElement.prototype.getContext;
afterEach(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true, value: originalContext,
  });
});

function mapFromPixels(pixels: Uint8ClampedArray, width: number, height: number) {
  const imageData = new ImageData(pixels, width, height);
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: (type: string) => type === '2d' ? ({
      clearRect: vi.fn(), imageSmoothingEnabled: false,
    }) : null,
  });
  return generateMaterialMapFromLayers(
    width, height, width, height, 1,
    [], { ...DEFAULT_SETTINGS, advancedMaterialDetection: false, transparencyThreshold: 1 },
    {} as never, () => '#fff', false, imageData,
  );
}
describe('emote pixel fidelity at material mapping boundary', () => {
  it('preserves browser ImageData straight RGB for 50%-alpha color', () => {
    const result = mapFromPixels(new Uint8ClampedArray([100, 80, 60, 128]), 1, 1);
    expect(result?.particles).toHaveLength(1);
    expect(result?.particles[0].color).toBe('rgb(100,80,60)');
    expect(result?.particles[0].alpha).toBe(1);
  });

  it('preserves color for translucent bright pixels (no artificial clipping)', () => {
    const result = mapFromPixels(new Uint8ClampedArray([240, 50, 20, 80]), 1, 1);
    expect(result?.particles[0].color).toBe('rgb(240,50,20)');
  });

  it('documents current 2x2 patch averaging at final particle resolution', () => {
    const original = new ImageData(new Uint8ClampedArray([
      255,0,0,255, 0,0,255,255,
      0,0,255,255, 255,0,0,255,
    ]), 2, 2);
    const processed = cleanDownscaleAndColorMap(original, 2);
    const uniqueColors = new Set<string>();
    for (let i = 0; i < 16; i += 4) {
      uniqueColors.add(Array.from(processed.data.slice(i,i+3)).join(','));
    }
    expect(uniqueColors.size).toBe(1);
    expect(new Set(['255,0,0','0,0,255']).has(Array.from(processed.data.slice(0,3)).join(','))).toBe(false);
  });
});
