import { AppSettings, MaterialType } from '../types';
import { REFERENCE_COLORS, PALETTE_TIERS } from '../constants';
import { MATERIAL_REGISTRY, DEFAULT_MATERIAL } from './materialRegistry';
import { clampByte } from './mathUtils';

export interface RGB { r: number; g: number; b: number; }

export const parseColorToRgb = (color: string): RGB => {
    if (color.startsWith('rgb')) {
        const m = color.match(/\d+/g);
        if (m && m.length >= 3) return { r: parseInt(m[0]), g: parseInt(m[1]), b: parseInt(m[2]) };
    } else if (color.startsWith('#')) {
        const hex = color.slice(1);
        if (hex.length === 3) {
            return {
                r: parseInt(hex[0] + hex[0], 16),
                g: parseInt(hex[1] + hex[1], 16),
                b: parseInt(hex[2] + hex[2], 16)
            };
        } else if (hex.length === 6) {
            return {
                r: parseInt(hex.slice(0, 2), 16),
                g: parseInt(hex.slice(2, 4), 16),
                b: parseInt(hex.slice(4, 6), 16)
            };
        }
    }
    return { r: 128, g: 128, b: 128 }; // Default gray
};

// Pre-calculate material colors at module load
export const PARSED_MATERIAL_COLORS: Record<string, RGB> = {};
Object.entries(REFERENCE_COLORS).forEach(([mat, colorStr]) => {
    PARSED_MATERIAL_COLORS[mat] = parseColorToRgb(colorStr);
});

// Robust Material Detection using weighted Euclidean color distance
export const detectMaterial = (r: number, g: number, b: number, settings: AppSettings): { material: MaterialType, variant: 'fire' | 'steam' | 'water' | 'default' } | null => {
    r = clampByte(r);
    g = clampByte(g);
    b = clampByte(b);

    const currentPalette = PALETTE_TIERS[settings.paletteSize] || PALETTE_TIERS[42];
    const bestMat = findClosestMaterial(r, g, b, currentPalette, PARSED_MATERIAL_COLORS, (r1, g1, b1, r2, g2, b2) => {
        const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
        return 0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db;
    });

    return { material: bestMat, variant: resolveMaterialVariant(bestMat) };
};

export const getDensity = (m: MaterialType): number => {
    return MATERIAL_REGISTRY[m]?.density ?? 0;
};

export function resolveMaterialVariant(material: MaterialType): 'fire' | 'steam' | 'water' | 'default' {
  if (material === 'water') return 'water';
  if (material === 'gas') return 'steam';
  if (material === 'fire') return 'fire';
  return 'default';
}

export function findClosestMaterial(
  r: number,
  g: number,
  b: number,
  palette: string[],
  colorMap: Record<string, RGB>,
  distanceFn: (r1: number, g1: number, b1: number, r2: number, g2: number, b2: number) => number
): MaterialType {
  let minDist = Infinity;
  let bestMat: MaterialType = 'sand';
  for (const mat of palette) {
    const target = colorMap[mat];
    if (!target) continue;
    const dist = distanceFn(r, g, b, target.r, target.g, target.b);
    if (dist < minDist) {
      minDist = dist;
      bestMat = mat as MaterialType;
    }
  }
  return bestMat;
}

export const getMaterialProperties = (m: MaterialType) => {
    const props = MATERIAL_REGISTRY[m];
    if (!props) {
        return { ...DEFAULT_MATERIAL };
    }
    return {
        temperature: props.temperature,
        conductivity: props.conductivity,
        viscosity: props.viscosity,
        charge: props.charge,
        magnetism: props.magnetism,
        health: props.health,
        fuel: props.fuel,
        pressure: props.pressure,
        surfaceTension: props.surfaceTension,
        bloom: props.bloom,
        colorShift: props.colorShift ? { ...props.colorShift } : null
    };
};
