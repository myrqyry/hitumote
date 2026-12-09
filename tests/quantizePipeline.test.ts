import { describe, expect, it } from 'vitest';
import {
  quantizeBufferWithThemePalette,
  type ColorPoint,
} from '../utils/colorScience';

/** Pure red/blue source that k-means will collapse toward free RGB centroids. */
function solidPairBuffer(): Uint8ClampedArray {
  // 2x1: pure red, pure blue — both fully opaque
  return new Uint8ClampedArray([
    255, 0, 0, 255,
    0, 0, 255, 255,
  ]);
}

const THEME_PALETTE: ColorPoint[] = [
  { r: 200, g: 40, b: 40, a: 255 }, // theme "sand/fire" stand-in near red
  { r: 40, g: 40, b: 200, a: 255 }, // theme "water" stand-in near blue
];

function colorsInBuffer(buf: Uint8ClampedArray): ColorPoint[] {
  const out: ColorPoint[] = [];
  for (let i = 0; i < buf.length; i += 4) {
    if (buf[i + 3] <= 5) continue;
    out.push({ r: buf[i], g: buf[i + 1], b: buf[i + 2], a: buf[i + 3] });
  }
  return out;
}

function isThemeColor(c: ColorPoint, palette: ColorPoint[]): boolean {
  return palette.some(
    (p) => p.r === c.r && p.g === c.g && p.b === c.b
  );
}

describe('quantizeBufferWithThemePalette', () => {
  it.each(['floyd-steinberg', 'bayer2x2'] as const)(
    '%s dithering must use source gradient detail rather than an already-quantized image',
    method => {
      const shades = [80, 95, 110, 125, 140, 155, 170, 185,
                      80, 95, 110, 125, 140, 155, 170, 185];
      const pixels = new Uint8ClampedArray(shades.flatMap(v => [v, v, v, 255]));
      const palette = [
        { r: 0, g: 0, b: 0, a: 255 },
        { r: 255, g: 255, b: 255, a: 255 },
      ];
      const options = { numColors: 2, maxIterations: 8, paletteColors: palette };
      const undithered = quantizeBufferWithThemePalette(pixels, 8, 2, {
        ...options, ditheringMethod: 'none',
      });
      const dithered = quantizeBufferWithThemePalette(pixels, 8, 2, {
        ...options, ditheringMethod: method,
      });
      expect(Array.from(dithered)).not.toEqual(Array.from(undithered));
    }
  );

  it('maps k-means centroids onto theme palette before writing pixels (no free RGB left)', () => {
    const source = solidPairBuffer();
    const result = quantizeBufferWithThemePalette(
      source,
      2,
      1,
      {
        numColors: 2,
        maxIterations: 8,
        ditheringMethod: 'none',
        paletteColors: THEME_PALETTE,
      }
    );

    for (const c of colorsInBuffer(result)) {
      expect(isThemeColor(c, THEME_PALETTE)).toBe(true);
    }
  });

  it('dithers only within the theme palette (never free k-means RGB)', () => {
    // Mid-gray between theme colors so FS error diffusion is active
    const source = new Uint8ClampedArray([
      120, 40, 120, 255,
      120, 40, 120, 255,
      120, 40, 120, 255,
      120, 40, 120, 255,
    ]);

    const result = quantizeBufferWithThemePalette(
      source,
      2,
      2,
      {
        numColors: 2,
        maxIterations: 8,
        ditheringMethod: 'floyd-steinberg',
        paletteColors: THEME_PALETTE,
      }
    );

    for (const c of colorsInBuffer(result)) {
      expect(isThemeColor(c, THEME_PALETTE)).toBe(true);
    }
  });

  it('without paletteColors keeps free-centroid path (backward compatible)', () => {
    const source = solidPairBuffer();
    const result = quantizeBufferWithThemePalette(
      source,
      2,
      1,
      {
        numColors: 2,
        maxIterations: 8,
        ditheringMethod: 'none',
      }
    );

    // Without theme mapping, pure red/blue (or nearby free centroids) are allowed
    const colors = colorsInBuffer(result);
    expect(colors.length).toBe(2);
    // At least one channel should stay near source primaries
    expect(colors.some((c) => c.r > 200 || c.b > 200)).toBe(true);
  });
});
