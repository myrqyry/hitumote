import { REFERENCE_FRAME_MS } from './materialTiming';

/**
 * Fixed-step simulation clock (Emotion Agency / Codrops fixed-timestep idea).
 *
 * ParticleSystem was tuned around a 60-Hz reference frame, but the renderer
 * used to hand it the raw display delta, so integration, contact budgets and
 * per-step probabilities all varied with refresh rate (120/144-Hz panels ran
 * twice as many half-size steps; a 30-Hz dip ran one double-size step).
 * Accumulating elapsed time and always stepping by exactly one reference
 * frame makes the simulated second identical at any refresh rate: high-refresh
 * frames sometimes run zero steps and simply redraw the last state, slow
 * frames run several steps.
 *
 * No render interpolation: particles are quantized to one image pixel and GPU
 * uploads are changed-prefix only, so interpolating positions between steps
 * would break both invariants for at most one reference frame of latency.
 */
export const FIXED_STEP_MS = REFERENCE_FRAME_MS;

/**
 * Spiral-of-death guard: at most this many steps per rendered frame
 * (realtime down to 15 fps). Backlog beyond the cap is dropped, so returning
 * from a hidden tab or a long stall advances the sim by the cap instead of
 * fast-forwarding through the whole absence in one frame.
 */
export const MAX_FIXED_STEPS_PER_FRAME = 4;

export type FixedStepAccumulator = {
  remainderMs: number;
};

export function createFixedStepAccumulator(): FixedStepAccumulator {
  return { remainderMs: 0 };
}

/**
 * Add one rendered frame's elapsed time and return how many fixed steps to
 * run now. The sub-step remainder carries over to the next frame.
 */
export function advanceFixedStep(accumulator: FixedStepAccumulator, elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 0;
  const totalMs = accumulator.remainderMs + elapsedMs;
  // The epsilon absorbs float error when elapsed time lands exactly on a
  // step boundary (e.g. a true 60-Hz delta), which would otherwise defer
  // that step by a whole frame.
  const steps = Math.floor((totalMs + 1e-6) / FIXED_STEP_MS);
  if (steps > MAX_FIXED_STEPS_PER_FRAME) {
    accumulator.remainderMs = 0;
    return MAX_FIXED_STEPS_PER_FRAME;
  }
  accumulator.remainderMs = Math.max(0, totalMs - steps * FIXED_STEP_MS);
  return steps;
}
