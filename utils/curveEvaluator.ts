import { CurveData, CurvePoint } from '../types';

/**
 * Evaluate a cubic Hermite spline at parameter t (0-1).
 * Points define a piecewise curve with optional Bezier handles.
 * Inspired by Three-VFX's curve baking system.
 */

function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t));
}

/**
 * Evaluate a single cubic Hermite segment between two CurvePoints.
 */
function evalSegment(
  a: CurvePoint,
  b: CurvePoint,
  t: number
): number {
  const ay = a.pos[1];
  const by = b.pos[1];

  // Tangents from handles (offsets from point position)
  const aOut = a.handleOut ?? [0, 0];
  const bIn = b.handleIn ?? [0, 0];

  // Tangent vectors
  const m0y = aOut[1];
  const m1y = bIn[1];

  // Hermite basis functions
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;

  return h00 * ay + h10 * m0y + h01 * by + h11 * m1y;
}

/**
 * Evaluate a CurveData at progress t (0-1).
 * Returns the interpolated output value.
 * Falls back to linear interpolation if curve is null.
 */
export function evaluateCurve(curve: CurveData | null, t: number, linearStart = 1, linearEnd = 0): number {
  if (!curve || curve.points.length === 0) {
    // Linear fallback
    return linearStart + (linearEnd - linearStart) * clamp01(t);
  }

  if (curve.points.length === 1) {
    return curve.points[0].pos[1];
  }

  const progress = clamp01(t);

  // Find the segment
  for (let i = 0; i < curve.points.length - 1; i++) {
    const a = curve.points[i];
    const b = curve.points[i + 1];
    if (progress >= a.pos[0] && progress <= b.pos[0]) {
      const segRange = b.pos[0] - a.pos[0];
      if (segRange < 0.0001) return a.pos[1];
      const segT = (progress - a.pos[0]) / segRange;
      return evalSegment(a, b, segT);
    }
  }

  // Beyond curve range - clamp to last point
  return curve.points[curve.points.length - 1].pos[1];
}

/**
 * Pre-bake a curve to a lookup table for fast runtime evaluation.
 * Returns a Float32Array of `resolution` values covering t=0..1.
 */
export function bakeCurveToLUT(curve: CurveData | null, resolution: number, linearStart = 1, linearEnd = 0): Float32Array {
  const lut = new Float32Array(resolution);
  for (let i = 0; i < resolution; i++) {
    lut[i] = evaluateCurve(curve, i / (resolution - 1), linearStart, linearEnd);
  }
  return lut;
}

/**
 * Sample a pre-baked LUT at progress t (0-1).
 */
export function sampleLUT(lut: Float32Array, t: number): number {
  const progress = clamp01(t);
  const idx = progress * (lut.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.min(lo + 1, lut.length - 1);
  const frac = idx - lo;
  return lut[lo] + (lut[hi] - lut[lo]) * frac;
}

// --- Preset Curves ---

/** Linear fade from 1 to 0 */
export const CURVE_LINEAR_FADE: CurveData = {
  points: [
    { pos: [0, 1] },
    { pos: [1, 0] },
  ],
};

/** Ease-out fade (slow start, fast end) */
export const CURVE_EASE_OUT_FADE: CurveData = {
  points: [
    { pos: [0, 1], handleOut: [0.25, 0] },
    { pos: [1, 0], handleIn: [0, -0.25] },
  ],
};

/** Ease-in fade (fast start, slow end) */
export const CURVE_EASE_IN_FADE: CurveData = {
  points: [
    { pos: [0, 1], handleOut: [0, 0] },
    { pos: [1, 0], handleIn: [-0.25, 0] },
  ],
};

/** Pulse: fade in then out */
export const CURVE_PULSE: CurveData = {
  points: [
    { pos: [0, 0], handleOut: [0.2, 0.4] },
    { pos: [0.5, 1], handleIn: [-0.1, 0], handleOut: [0.1, 0] },
    { pos: [1, 0], handleIn: [-0.2, -0.4] },
  ],
};

/** Shrink then grow (bounce effect) */
export const CURVE_BOUNCE_SIZE: CurveData = {
  points: [
    { pos: [0, 1] },
    { pos: [0.3, 0.5], handleOut: [0.15, 0] },
    { pos: [0.5, 0.8], handleIn: [-0.1, 0], handleOut: [0.1, 0] },
    { pos: [1, 0] },
  ],
};

/** Constant velocity then decelerate */
export const CURVE_VELOCITY_EASE_OUT: CurveData = {
  points: [
    { pos: [0, 1], handleOut: [0.3, 0] },
    { pos: [0.7, 0.3], handleIn: [-0.1, 0], handleOut: [0.15, 0] },
    { pos: [1, 0], handleIn: [-0.1, 0] },
  ],
};

export const CURVE_PRESETS = {
  linear_fade: CURVE_LINEAR_FADE,
  ease_out_fade: CURVE_EASE_OUT_FADE,
  ease_in_fade: CURVE_EASE_IN_FADE,
  pulse: CURVE_PULSE,
  bounce_size: CURVE_BOUNCE_SIZE,
  velocity_ease_out: CURVE_VELOCITY_EASE_OUT,
} as const;

export type CurvePresetName = keyof typeof CURVE_PRESETS;


// Only the known presets have been measured against a bounded interpolation
// error. Arbitrary imported curves can contain sharp/discontinuous segments.
const presetTables = new Map<CurvePresetName, Float32Array>();

export function getPresetCurveLUT(curve: CurveData | null): Float32Array | undefined {
  if (!curve) return undefined;
  for (const name of Object.keys(CURVE_PRESETS) as CurvePresetName[]) {
    const preset = CURVE_PRESETS[name];
    if (curve.points.length !== preset.points.length) continue;
    const same = curve.points.every((p, index) => {
      const q = preset.points[index];
      return p.pos[0] === q.pos[0] && p.pos[1] === q.pos[1] &&
        (p.handleIn?.[0] ?? 0) === (q.handleIn?.[0] ?? 0) &&
        (p.handleIn?.[1] ?? 0) === (q.handleIn?.[1] ?? 0) &&
        (p.handleOut?.[0] ?? 0) === (q.handleOut?.[0] ?? 0) &&
        (p.handleOut?.[1] ?? 0) === (q.handleOut?.[1] ?? 0);
    });
    if (!same) continue;
    let table = presetTables.get(name);
    if (!table) {
      table = bakeCurveToLUT(preset, 1024);
      presetTables.set(name, table);
    }
    return table;
  }
  return undefined;
}
