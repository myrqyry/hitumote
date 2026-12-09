import type { MaterialType } from '../types';
import { MATERIAL_REGISTRY } from './materialRegistry';

/**
 * Destruct motion should end because material physics settles or dissipates,
 * not because of a user-selected global timer. These values are only safety
 * ceilings for particles that cannot reach a stable state (zero gravity,
 * pathological collisions, etc.).
 */
export const MAX_MATERIAL_MOTION_LIFETIME_MS = 6_000;

export function getMaterialMotionLifetimeMs(material: MaterialType): number {
  if (material === 'fire') return 1_200;

  const def = MATERIAL_REGISTRY[material];
  const density = def?.density ?? 1;
  const viscosity = def?.viscosity ?? 0;

  // Gases should dissipate quickly rather than hover indefinitely.
  if (density <= 0) return 2_200;

  // Liquids need enough time to fall, splash and flow before the safety cap.
  if (density < 3) return MAX_MATERIAL_MOTION_LIFETIME_MS;

  // Truly rigid solids normally settle on collision; this is just a guard.
  if (viscosity >= 100_000) return 3_500;

  // Powders, granular solids and molten materials get a little more motion.
  return 4_500;
}
