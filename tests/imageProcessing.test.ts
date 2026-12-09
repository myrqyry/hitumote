import { describe, expect, it } from 'vitest';
import { cleanDownscaleAndColorMap } from '../utils/imageProcessing';

class MockImageData {
  data: Uint8ClampedArray;
  width: number;
  height: number;

  constructor(dataOrWidth: Uint8ClampedArray | number, width: number, height?: number) {
    if (typeof dataOrWidth === 'number') {
      this.width = dataOrWidth;
      this.height = width;
      this.data = new Uint8ClampedArray(this.width * this.height * 4);
      return;
    }
    this.data = dataOrWidth;
    this.width = width;
    this.height = height ?? 0;
  }
}

global.ImageData = MockImageData as unknown as typeof ImageData;

describe('cleanDownscaleAndColorMap', () => {
  it('stabilizes nearby colors within each patch', () => {
    const data = new Uint8ClampedArray([
      255, 0, 0, 255,
      250, 5, 5, 255,
      0, 0, 0, 0,
      0, 0, 0, 0,
    ]);

    const input = new ImageData(data, 2, 2);
    const output = cleanDownscaleAndColorMap(input, 2);

    const p0 = output.data.slice(0, 4);
    const p1 = output.data.slice(4, 8);

    expect(p0[0]).toBe(p1[0]);
    expect(p0[1]).toBe(p1[1]);
    expect(p0[2]).toBe(p1[2]);
    expect(p0[3]).toBe(255);
    expect(p1[3]).toBe(255);
  });

  it('preserves transparent pixels', () => {
    const data = new Uint8ClampedArray([
      120, 120, 120, 0,
      10, 200, 10, 255,
      120, 120, 120, 0,
      15, 195, 15, 255,
    ]);

    const input = new ImageData(data, 2, 2);
    const output = cleanDownscaleAndColorMap(input, 2);

    expect(output.data[3]).toBe(0);
    expect(output.data[11]).toBe(0);
  });
});
