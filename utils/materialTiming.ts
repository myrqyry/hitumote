/**
 * Legacy material chances and fuel consumption were tuned per rendered frame.
 * Convert that 60-Hz reference to elapsed time without changing the 60-Hz look.
 */
export const REFERENCE_FRAME_MS = 1000 / 60;

export function chanceForElapsed(chancePerReferenceFrame: number, elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0 ||
      !Number.isFinite(chancePerReferenceFrame) || chancePerReferenceFrame <= 0) return 0;
  if (chancePerReferenceFrame >= 1) return 1;
  // Stable at very small dt and very small probabilities.
  return -Math.expm1(Math.log1p(-chancePerReferenceFrame) * elapsedMs / REFERENCE_FRAME_MS);
}

export function framesForElapsed(elapsedMs: number): number {
  return Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs / REFERENCE_FRAME_MS) : 0;
}
