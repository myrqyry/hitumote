export function clamp(min: number, max: number, value: number): number {
  return Math.max(min, Math.min(max, value));
}

export function clampByte(value: number): number {
  return clamp(0, 255, Math.round(value));
}

export function clamp01(value: number): number {
  return clamp(0, 1, value);
}

export function randomRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}
