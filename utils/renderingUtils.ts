import { Particle } from '../types';

export type MaterialPreset = 'led' | 'molten' | 'heatGlow' | 'none';

export interface TrailTuning {
  alphaMul: number;
  sizeMul: number;
}

export const DEFAULT_TRAIL_TUNING: Readonly<TrailTuning> = Object.freeze({ alphaMul: 1, sizeMul: 1 });

export const TRAIL_TUNING: Readonly<Record<string, Readonly<TrailTuning>>> = Object.freeze({
  gas: Object.freeze({ alphaMul: 0.5, sizeMul: 1 }),
  water: Object.freeze({ alphaMul: 0.8, sizeMul: 1 }),
});

export interface EffectTuning {
  alphaMul: number;
  sizeMul: number;
}

export interface EffectRenderParams {
  alpha: number;
  size: number;
}

/** Preserve subpixel motion during Converge; all other material rendering
 * stays aligned to its existing pixel grid. Coordinates denote pixel corners. */
export function particleRenderCoordinate(value: number, pixelSize: number, freeMotion: boolean): number {
  return (freeMotion ? value : Math.floor(value / pixelSize) * pixelSize) + pixelSize * 0.5;
}

/** Effects move on a quarter-cell lattice; main material pixels stay 1×1. */
export function quantizeEffectCoordinate(value: number): number {
  return Math.round(value * 4) / 4;
}

export const DEFAULT_EFFECT_TUNING: Readonly<EffectTuning> = Object.freeze({ alphaMul: 1, sizeMul: 1 });

export function calculateEffectRender(
  baseAlpha: number,
  baseSize: number,
  effectScale: number,
  tuning: EffectTuning = DEFAULT_EFFECT_TUNING,
): EffectRenderParams {
  const scale = Number.isFinite(effectScale) ? Math.max(0, effectScale) : 1;
  return {
    alpha: Math.max(0, Math.min(1, baseAlpha * tuning.alphaMul)),
    size: Math.max(1, baseSize * tuning.sizeMul * scale),
  };
}

export const EFFECT_TUNING: Readonly<Record<string, Readonly<EffectTuning>>> = Object.freeze({
  embers: Object.freeze({ alphaMul: 1.2, sizeMul: 1.25 }),
  explosion_flash: Object.freeze({ alphaMul: 1.15, sizeMul: 1.45 }),
  magic_sparkle: Object.freeze({ alphaMul: 1, sizeMul: 1.2 }),
  steam_puff: Object.freeze({ alphaMul: 0.7, sizeMul: 1.6 }),
  glow_pulse: Object.freeze({ alphaMul: 0.55, sizeMul: 2.4 }),
  spark_burst: Object.freeze({ alphaMul: 0.95, sizeMul: 0.9 }),
  acid_fizz: Object.freeze({ alphaMul: 0.9, sizeMul: 0.8 }),
  splash: Object.freeze({ alphaMul: 0.8, sizeMul: 1.05 }),
  dust_scatter: Object.freeze({ alphaMul: 0.8, sizeMul: 0.85 }),
  frost_crackle: Object.freeze({ alphaMul: 0.95, sizeMul: 0.9 }),
  vapor_jet: Object.freeze({ alphaMul: 0.65, sizeMul: 1.15 }),
  shock_ring: Object.freeze({ alphaMul: 0.85, sizeMul: 1 }),
});

export interface MaterialPresetResult {
  renderColor: string;
  renderAlpha: number;
}

export function applyMaterialPreset(
  preset: MaterialPreset,
  particle: Pick<Particle, 'charge' | 'colorShift' | 'id'>,
  renderColor: string,
  renderAlpha: number,
  now: number
): MaterialPresetResult {
  let outColor = renderColor;
  let outAlpha = renderAlpha;

  if (preset === 'led') {
    if (particle.charge === 0) {
      outAlpha = Math.max(0, outAlpha - 0.75);
    }
  } else if (preset === 'molten') {
    const phase = (now + (particle.colorShift?.offset ?? particle.id * 37)) % 200;
    if (phase > 100) {
      outColor = '#ffffff';
      outAlpha *= 0.8;
    }
  }

  return { renderColor: outColor, renderAlpha: outAlpha };
}

export interface HeatGlowResult {
  hue: number;
  alpha: number;
}

export function calculateHeatGlow(
  temperature: number,
  tempHigh: number | undefined,
  renderAlpha: number
): HeatGlowResult | null {
  if (!tempHigh || temperature <= 0 || renderAlpha <= 0.1) {
    return null;
  }
  const ratio = temperature / tempHigh;
  if (ratio <= 0.5) {
    return null;
  }
  const hue = Math.max(0, Math.min(60, (1 - ratio) * 120));
  const alpha = Math.max(0, Math.min(1, (ratio - 0.5) * 0.8 * renderAlpha));
  return { hue, alpha };
}

export interface TrailRenderParams {
  alpha: number;
  sizeMul: number;
}

export function stepTrailAlpha(alpha: number, steps = 4): number {
  if (alpha <= 0 || steps <= 0) return 0;
  return Math.min(1, Math.round(alpha * steps) / steps);
}

export function calculateTrailRender(
  baseTrailAlpha: number,
  material: string,
  trailTuning: TrailTuning = DEFAULT_TRAIL_TUNING
): TrailRenderParams {
  const tuning = TRAIL_TUNING[material] ?? trailTuning;
  return {
    alpha: stepTrailAlpha(baseTrailAlpha * tuning.alphaMul),
    sizeMul: tuning.sizeMul,
  };
}

export function isClusterExpired(
  cluster: { animationData?: { totalDuration: number } | null; startTime?: number },
  fadeDuration: number,
  now: number
): boolean {
  if (!cluster.animationData || !cluster.startTime) {
    return false;
  }
  const lifetime = cluster.animationData.totalDuration + (fadeDuration ?? 0) + 500;
  return now - cluster.startTime > lifetime;
}
