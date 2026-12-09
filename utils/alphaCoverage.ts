const BAYER_8X8 = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
] as const;

/**
 * Deterministic alpha-to-coverage for the 1-particle-per-pixel grid.
 * noiseFloor rejects nearly invisible source noise; alpha above that is
 * represented spatially with an 8x8 ordered mask instead of fractional
 * particle opacity. The same (x,y) always gets the same result across frames.
 */
export function isAlphaCovered(
  alpha: number,
  x: number,
  y: number,
  noiseFloor: number,
): boolean {
  const floor = Math.max(0, Math.min(254, Math.round(noiseFloor)));
  const a = Math.max(0, Math.min(255, alpha));
  if (a <= floor) return false;
  if (a >= 255) return true;

  const coverage = (a - floor) / (255 - floor);
  const threshold = (BAYER_8X8[y & 7][x & 7] + 0.5) / 64;
  return coverage >= threshold;
}
