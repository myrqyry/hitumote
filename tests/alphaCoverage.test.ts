import { describe, expect, it } from 'vitest';
import { isAlphaCovered } from '../utils/alphaCoverage';
import { countRequiredParticles } from '../components/hooks/useParticleSpawner';

describe('ordered alpha-to-coverage', () => {
  it('rejects the noise floor and always keeps fully opaque pixels', () => {
    expect(isAlphaCovered(10, 0, 0, 10)).toBe(false);
    expect(isAlphaCovered(255, 7, 7, 10)).toBe(true);
  });

  it('turns a 50%-alpha 8x8 block into stable spatial coverage instead of fractional particles', () => {
    let kept = 0;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        if (isAlphaCovered(128, x, y, 10)) kept++;
      }
    }
    expect(kept).toBeGreaterThanOrEqual(30);
    expect(kept).toBeLessThanOrEqual(32);
    expect(isAlphaCovered(128, 3, 5, 10)).toBe(isAlphaCovered(128, 3, 5, 10));
  });

  it('uses the same coverage rule for particle-capacity accounting', () => {
    const pixels = new Uint8ClampedArray(8 * 8 * 4);
    for (let i = 0; i < pixels.length; i += 4) {
      pixels[i] = pixels[i + 1] = pixels[i + 2] = 120;
      pixels[i + 3] = 128;
    }
    const image = { data: pixels, width: 8, height: 8 } as ImageData;
    let expected = 0;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        if (isAlphaCovered(128, x, y, 10)) expected++;
      }
    }
    expect(countRequiredParticles(image, 10)).toBe(expected);
  });
});
