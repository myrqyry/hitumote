// Enhanced material detection using Lab color space and context awareness
import { REFERENCE_COLORS, PALETTE_TIERS } from '../constants';
import { AppSettings, MaterialType } from '../types';
import { parseColorToRgb, findClosestMaterial, resolveMaterialVariant, PARSED_MATERIAL_COLORS } from './materialDetection';
import { rgbToLabValues, labDistance } from './colorScience';

export interface MaterialDetectionResult {
  material: string;
  variant: 'fire' | 'steam' | 'water' | 'default';
  confidence: number;
  contextMaterials: string[];
}

export interface NeighborhoodAnalysis {
  dominantMaterial: string;
  coherence: number;
  compatibility: Map<string, number>;
}

const FRAME_COLOR_LIMIT = 4096;
interface FrameColorCache {
  simple: Map<number, string>;
  distances: Map<number, Float64Array>;
}

function rgbKey(r: number, g: number, b: number): number {
  return (r << 16) | (g << 8) | b;
}

export class AdvancedMaterialMapper {
  private labCache = new Map<string, [number, number, number]>();

  constructor() {
    // Pre-compute Lab values for all reference materials
    this.initializeLabCache();
  }

  private initializeLabCache(): void {
    Object.entries(REFERENCE_COLORS).forEach(([material, colorStr]) => {
      const rgb = parseColorToRgb(colorStr);
      const lab = rgbToLabValues(rgb.r, rgb.g, rgb.b);
      this.labCache.set(material, lab);
    });
  }

  /** Scope color facts to one material-map pass. Neither alpha inheritance,
   * neighborhood compatibility nor the evolving frequency score is cached.
   * This makes repeated quantized colors cheap without freezing decisions.
   */
  createFrameClassifier(settings: AppSettings) {
    const frameSettings = { ...settings };
    const cache: FrameColorCache = { simple: new Map(), distances: new Map() };
    return (pixels: ImageData, x: number, y: number, width: number, height: number,
        frequencyMap?: Map<string, number>) =>
      this.detectMaterialWithContext(pixels, x, y, width, height, frameSettings, frequencyMap, cache);
  }

  // Analyze 3x3 neighborhood for material consistency
  getNeighborhoodContext(
    pixels: ImageData,
    centerX: number,
    centerY: number,
    width: number,
    height: number,
    settings: AppSettings,
    cache?: FrameColorCache
  ): NeighborhoodAnalysis {
    const materials = new Map<string, number>();
    let totalPixels = 0;

    // Analyze 3x3 area around center pixel
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = centerX + dx;
        const y = centerY + dy;

        if (x >= 0 && x < width && y >= 0 && y < height) {
          const idx = (y * width + x) * 4;
          const r = pixels.data[idx];
          const g = pixels.data[idx + 1];
          const b = pixels.data[idx + 2];
          const a = pixels.data[idx + 3];

          if (a > 50) { // Include semi-transparent edge pixels for context
            const material = this.detectSimpleMaterial(r, g, b, settings, cache);
            materials.set(material, (materials.get(material) || 0) + 1);
            totalPixels++;
          }
        }
      }
    }

    if (totalPixels === 0) {
      return {
        dominantMaterial: 'gas', // Default to gas if nothing is around
        coherence: 0,
        compatibility: new Map()
      };
    }

    // Find dominant material
    let dominantMaterial = 'sand';
    let maxCount = 0;
    materials.forEach((count, material) => {
      if (count > maxCount) {
        maxCount = count;
        dominantMaterial = material;
      }
    });

    // Calculate coherence (how consistent the neighborhood is)
    const coherence = maxCount / totalPixels;

    // Calculate compatibility scores
    const compatibility = new Map<string, number>();
    materials.forEach((count, material) => {
      const score = this.getCompatibilityScore(dominantMaterial, material) * (count / totalPixels);
      compatibility.set(material, score);
    });

    return {
      dominantMaterial,
      coherence,
      compatibility
    };
  }

  // Simple material detection for context analysis (faster than full Lab)
  private detectSimpleMaterial(r: number, g: number, b: number, settings: AppSettings, cache?: FrameColorCache): string {
    const key = rgbKey(r, g, b);
    const cached = cache?.simple.get(key);
    if (cached !== undefined) return cached;
    const currentPalette = this.getParserPalette(settings);
    const material = findClosestMaterial(
      r, g, b, currentPalette, PARSED_MATERIAL_COLORS,
      (r1, g1, b1, r2, g2, b2) => Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2)
    );
    if (cache && cache.simple.size < FRAME_COLOR_LIMIT) cache.simple.set(key, material);
    return material;
  }

  // Material compatibility scoring (higher = more compatible)
  private getCompatibilityScore(material1: string, material2: string): number {
    if (material1 === material2) return 1.0;

    // Incompatible material pairs
    const incompatiblePairs = [
      ['fire', 'water'],
      ['fire', 'ice'],
      ['lava', 'water'],
      ['lava', 'ice'],
      ['toxic', 'holy']
    ];

    const pair = [material1, material2].sort();
    const isIncompatible = incompatiblePairs.some(([a, b]) =>
      (a === pair[0] && b === pair[1]) || (a === pair[1] && b === pair[0])
    );

    if (isIncompatible) return 0.1;

    // Generic materials are more compatible
    const genericMaterials = ['sand', 'rock', 'dirt', 'grass'];
    const bothGeneric = genericMaterials.includes(material1) && genericMaterials.includes(material2);

    return bothGeneric ? 0.8 : 0.6;
  }

  private getParserPalette(settings: AppSettings): string[] {
    return PALETTE_TIERS[settings.paletteSize] || PALETTE_TIERS[42];
  }

  // Handle alpha blending and inheritance
  getAlphaBlend(
    pixels: ImageData,
    x: number,
    y: number,
    width: number,
    height: number,
    settings: AppSettings,
    cache?: FrameColorCache
  ): { material: string; alpha: number; inherited: boolean } {
    const idx = (y * width + x) * 4;
    const r = pixels.data[idx];
    const g = pixels.data[idx + 1];
    const b = pixels.data[idx + 2];
    const a = pixels.data[idx + 3];

    if (a > 200) {
      // Fully opaque - use direct detection
      return { material: this.detectSimpleMaterial(r, g, b, settings, cache), alpha: a / 255, inherited: false };
    } else if (a > 50) {
      // Semi-transparent - find nearest opaque neighbor
      const neighbor = this.findNearestOpaqueNeighbor(pixels, x, y, width, height, settings, 3, cache);
      if (neighbor) {
        return {
          material: neighbor.material,
          alpha: Math.max(a / 255, 0.1), // Minimum visibility
          inherited: true
        };
      }
    }

      // Fully transparent or no good neighbors - inherit from dominant nearby material
    const context = this.getNeighborhoodContext(pixels, x, y, width, height, settings, cache);
    return {
      material: context.dominantMaterial,
      alpha: Math.max(a / 255, 0.05),
      inherited: true
    };
  }

  private findNearestOpaqueNeighbor(
    pixels: ImageData,
    centerX: number,
    centerY: number,
    width: number,
    height: number,
    settings: AppSettings,
    maxDistance: number,
    cache?: FrameColorCache
  ): { material: string; distance: number } | null {
    for (let distance = 1; distance <= maxDistance; distance++) {
      for (let dy = -distance; dy <= distance; dy++) {
        for (let dx = -distance; dx <= distance; dx++) {
          if (Math.abs(dx) === distance || Math.abs(dy) === distance) {
            const x = centerX + dx;
            const y = centerY + dy;

            if (x >= 0 && x < width && y >= 0 && y < height) {
              const idx = (y * width + x) * 4;
              const a = pixels.data[idx + 3];

              if (a > 200) {
                const r = pixels.data[idx];
                const g = pixels.data[idx + 1];
                const b = pixels.data[idx + 2];
                return {
                  material: this.detectSimpleMaterial(r, g, b, settings, cache),
                  distance
                };
              }
            }
          }
        }
      }
    }
    return null;
  }

  // Main material detection with context awareness
  detectMaterialWithContext(
    pixels: ImageData,
    x: number,
    y: number,
    width: number,
    height: number,
    settings: AppSettings,
    frequencyMap?: Map<string, number>,
    cache?: FrameColorCache
  ): MaterialDetectionResult | null {
    const idx = (y * width + x) * 4;
    const r = pixels.data[idx];
    const g = pixels.data[idx + 1];
    const b = pixels.data[idx + 2];
    const a = pixels.data[idx + 3];

    const threshold = settings.transparencyThreshold ?? 10;
    if (a < threshold) return null;

    // Get alpha blend information. Occupancy dithering happens at the
    // particle-map boundary; this classifier only answers what material a
    // visible color represents.
    const alphaResult = this.getAlphaBlend(pixels, x, y, width, height, settings, cache);
    if (alphaResult.alpha < threshold / 255) return null;

    // Get neighborhood context
    const context = this.getNeighborhoodContext(pixels, x, y, width, height, settings, cache);

    // Use Lab color space for final material detection
    const currentPalette = this.getParserPalette(settings);
    const key = rgbKey(r, g, b);
    let distances = cache?.distances.get(key);
    const pixelLab = distances ? undefined : rgbToLabValues(r, g, b);
    if (cache && !distances && cache.distances.size < FRAME_COLOR_LIMIT) {
      distances = Float64Array.from(currentPalette, material => {
        const lab = this.labCache.get(material);
        return lab ? labDistance(pixelLab!, lab) : Infinity;
      });
      cache.distances.set(key, distances);
    }

    let bestMaterial = 'sand';
    let bestScore = Infinity;
    let confidence = 0;

    const candidateMaterials = new Set<string>();

    // Keep context materials for diagnostics, but do not hard-filter detection by them.
    // The final pick should be mostly color-driven so image colors map naturally.
    candidateMaterials.add(alphaResult.material);
    candidateMaterials.add(context.dominantMaterial);
    context.compatibility.forEach((score, material) => {
      if (score > 0.5) candidateMaterials.add(material);
    });

    // Evaluate the whole active palette to prioritize closest color matches.
    // Context/frequency are intentionally lightweight tiebreakers.
    const maxFrequency = frequencyMap ? Math.max(...Array.from(frequencyMap.values())) : 0;
    for (let c = 0; c < currentPalette.length; c++) {
      const material = currentPalette[c];
      let distance: number;
      if (distances) {
        distance = distances[c];
      } else {
        const lab = this.labCache.get(material);
        if (!lab) continue;
        distance = labDistance(pixelLab!, lab);
      }
      if (distance === Infinity) continue;
      // prioritize color distance significantly
      const contextScore = context.compatibility.get(material) || 0.5;
      const alphaScore = alphaResult.inherited ? 0.8 : 1.0;
      const frequency = frequencyMap?.get(material) || 0;
      const frequencyScore = maxFrequency > 0 ? Math.max(0.1, 1 - (frequency / maxFrequency)) : 1;
      
      // Significantly reduce penalties to make material detection strictly color-driven
      const contextPenalty = (1 - contextScore) * 0.1;
      const alphaPenalty = (1 - alphaScore) * 0.1;
      const frequencyPenalty = (1 - frequencyScore) * 0.1;
      const combinedScore = distance + contextPenalty + alphaPenalty + frequencyPenalty;

      if (combinedScore < bestScore) {
        bestScore = combinedScore;
        bestMaterial = material;
        confidence = Math.max(0, 1 - (distance / 100)); // Convert to 0-1 scale
      }

      // Record close alternatives for debug/inspection.
      if (distance < 35) {
        candidateMaterials.add(material);
      }
    }

    const variant = resolveMaterialVariant(bestMaterial as MaterialType);

    return {
      material: bestMaterial,
      variant,
      confidence,
      contextMaterials: Array.from(candidateMaterials)
    };
  }
}
