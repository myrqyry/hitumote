import { describe, expect, it } from 'vitest';
import { createMotionResult, MAX_MOTION_IMPACTS, sweepParticleMotion } from '../utils/emoteRicochet';

describe('bounded motion kernel', () => {
  it('keeps ballistic motion consistent when splitting a step without reaching its impact cap', () => {
    const grid = new Int32Array(40 * 20);
    grid[5 * 40 + 4] = 1;
    grid[5 * 40 + 12] = 2;
    const full = createMotionResult();
    const split = createMotionResult();
    sweepParticleMotion(undefined, grid, 40, 20, 0, 8, 5, 30, 0, 1, true, full);
    sweepParticleMotion(undefined, grid, 40, 20, 0, 8, 5, 30, 0, 0.5, true, split);
    sweepParticleMotion(undefined, grid, 40, 20, 0, split.x, split.y, split.vx, split.vy, 0.5, true, split);
    expect(full.hitCount).toBe(2);
    expect(split.x).toBeCloseTo(full.x, 3);
    expect(split.y).toBeCloseTo(full.y, 3);
    expect(split.vx).toBeCloseTo(full.vx, 3);
  });

  it('stops gas at the ceiling after an earlier wall collision', () => {
    const result = createMotionResult();
    sweepParticleMotion(undefined, undefined, 40, 20, 0, 38, 10, 5, -20, 1, false, result);
    expect(result.hitCount).toBe(2);
    expect(result.hits[0].kind).toBe('wall');
    expect(result.hits[1].kind).toBe('ceiling');
    expect(result.shouldFade).toBe(true);
    expect(result.shouldSettle).toBe(false);
    expect(result.y).toBe(0);
  });

  it('cannot accelerate or tunnel in a one-cell-wide corridor at extreme speeds', () => {
    const cols = 12, rows = 9;
    const grid = new Int32Array(cols * rows).fill(-1);
    for (let y = 0; y < rows; y++) {
      grid[y * cols + 4] = -5;
      grid[y * cols + 6] = -5;
    }
    const result = createMotionResult();
    for (const vx of [-1000, -30, 30, 1000]) {
      sweepParticleMotion(grid, undefined, cols, rows, 0, 5, 4, vx, 0, 6, true, result);
      expect(result.hitCount).toBe(MAX_MOTION_IMPACTS);
      expect(result.x).toBeGreaterThan(4.5);
      expect(result.x).toBeLessThan(5.5);
      expect(Math.abs(result.vx)).toBeLessThan(Math.abs(vx));
      expect(result.y).toBe(4);
    }
  });

  it('clears reused scratch and performs unimpeded motion after a collider disappears', () => {
    const grid = new Int32Array(40 * 20);
    grid[5 * 40 + 12] = 1;
    const result = createMotionResult();
    sweepParticleMotion(undefined, grid, 40, 20, 0, 8, 5, 10, 0, 1, true, result);
    expect(result.hitCount).toBe(1);
    sweepParticleMotion(undefined, undefined, 40, 20, 0, 8, 5, 10, 0, 1, true, result);
    expect(result.hitCount).toBe(0);
    expect(result.x).toBe(18);
    expect(result.vx).toBe(10);
    expect(result.shouldSettle).toBe(false);
    expect(result.shouldFade).toBe(false);
  });
});
