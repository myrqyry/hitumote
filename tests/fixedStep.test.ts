import { describe, expect, it } from 'vitest';
import {
  advanceFixedStep,
  createFixedStepAccumulator,
  FIXED_STEP_MS,
  MAX_FIXED_STEPS_PER_FRAME,
} from '../utils/fixedStep';

function stepsOverOneSecond(hz: number): number {
  const accumulator = createFixedStepAccumulator();
  let steps = 0;
  for (let frame = 0; frame < hz; frame++) {
    steps += advanceFixedStep(accumulator, 1000 / hz);
  }
  return steps;
}

describe('fixed-step simulation clock', () => {
  it('runs the same number of steps per simulated second at any refresh rate', () => {
    for (const hz of [30, 60, 120, 144, 240]) {
      expect(stepsOverOneSecond(hz)).toBe(60);
    }
  });

  it('defers a step on high-refresh frames instead of running a half-size step', () => {
    const accumulator = createFixedStepAccumulator();
    expect(advanceFixedStep(accumulator, 1000 / 120)).toBe(0);
    expect(advanceFixedStep(accumulator, 1000 / 120)).toBe(1);
    expect(accumulator.remainderMs).toBeCloseTo(0);
  });

  it('runs multiple whole steps after a slow frame, carrying the remainder', () => {
    const accumulator = createFixedStepAccumulator();
    expect(advanceFixedStep(accumulator, FIXED_STEP_MS * 2.5)).toBe(2);
    expect(accumulator.remainderMs).toBeCloseTo(FIXED_STEP_MS / 2);
    expect(advanceFixedStep(accumulator, FIXED_STEP_MS / 2)).toBe(1);
  });

  it('caps steps per frame and drops the backlog after a long stall', () => {
    const accumulator = createFixedStepAccumulator();
    expect(advanceFixedStep(accumulator, 5000)).toBe(MAX_FIXED_STEPS_PER_FRAME);
    expect(accumulator.remainderMs).toBe(0);
    // No catch-up debt: the next ordinary frame runs exactly one step.
    expect(advanceFixedStep(accumulator, FIXED_STEP_MS)).toBe(1);
  });

  it('ignores non-positive and non-finite elapsed time without losing the remainder', () => {
    const accumulator = createFixedStepAccumulator();
    expect(advanceFixedStep(accumulator, FIXED_STEP_MS / 2)).toBe(0);
    for (const elapsedMs of [0, -16, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(advanceFixedStep(accumulator, elapsedMs)).toBe(0);
    }
    expect(advanceFixedStep(accumulator, FIXED_STEP_MS / 2)).toBe(1);
  });
});
