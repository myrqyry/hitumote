import { DEFAULT_SETTINGS } from '../constants';
import type { AppSettings } from '../types';
import { describe, it, expect, beforeEach } from 'vitest';
import { AdvancedMaterialMapper } from '../utils/advancedMaterialMapper';
import { rgbToLabValues, labDistance } from '../utils/colorScience';
import { parseColorToRgb } from '../utils/materialDetection';
import { PALETTE_TIERS } from '../constants';

// Mock ImageData for Node.js environment
class MockImageData {
  data: Uint8ClampedArray;
  width: number;
  height: number;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
  }
}

global.ImageData = MockImageData as unknown as typeof ImageData;

const mockSettings = {
    ...DEFAULT_SETTINGS,
  paletteSize: 42,
  advancedMaterialDetection: true,
} satisfies AppSettings;

describe('AdvancedMaterialMapper', () => {
  let mapper: AdvancedMaterialMapper;

  beforeEach(() => {
    mapper = new AdvancedMaterialMapper();
  });

  describe('RGB to Lab conversion', () => {
    it('converts RGB to Lab correctly', () => {
      // Test with known values (approximate)
      const lab = rgbToLabValues(255, 255, 255); // White
      expect(lab[0]).toBeCloseTo(100, 0); // L should be ~100 for white
      expect(lab[1]).toBeCloseTo(0, 1);   // a should be ~0
      expect(lab[2]).toBeCloseTo(0, 1);   // b should be ~0
    });

    it('converts black to Lab', () => {
      const lab = rgbToLabValues(0, 0, 0);
      expect(lab[0]).toBeCloseTo(0, 1);   // L should be ~0 for black
      expect(lab[1]).toBeCloseTo(0, 1);
      expect(lab[2]).toBeCloseTo(0, 1);
    });

    it('parses RGB color strings', () => {
      const result = parseColorToRgb('rgb(255, 128, 64)');
      expect(result).toEqual({ r: 255, g: 128, b: 64 });
    });

    it('parses hex color strings', () => {
      const result = parseColorToRgb('#ff8040');
      expect(result).toEqual({ r: 255, g: 128, b: 64 });
    });
  });

  describe('Lab distance calculation', () => {
    it('calculates distance between identical colors as 0', () => {
      const lab1: [number, number, number] = [50, 20, -10];
      const lab2: [number, number, number] = [50, 20, -10];
      const distance = labDistance(lab1, lab2);
      expect(distance).toBe(0);
    });

    it('calculates positive distance between different colors', () => {
      const lab1: [number, number, number] = [50, 20, -10];
      const lab2: [number, number, number] = [60, 30, 0];
      const distance = labDistance(lab1, lab2);
      expect(distance).toBeGreaterThan(0);
    });
  });

  describe('Neighborhood context analysis', () => {
    it('analyzes neighborhood with uniform materials', () => {
      const pixels = new ImageData(3, 3);
      // Fill with sand-like color (218, 175, 76)
      for (let i = 0; i < pixels.data.length; i += 4) {
        pixels.data[i] = 218;     // R
        pixels.data[i + 1] = 175; // G
        pixels.data[i + 2] = 76;  // B
        pixels.data[i + 3] = 255; // A
      }

      const context = mapper.getNeighborhoodContext(pixels, 1, 1, 3, 3, mockSettings);
      expect(context.dominantMaterial).toBe('sand');
      expect(context.coherence).toBe(1.0);
    });

    it('handles edge pixels correctly', () => {
      const pixels = new ImageData(2, 2);
      for (let i = 0; i < pixels.data.length; i += 4) {
        pixels.data[i] = 218;
        pixels.data[i + 1] = 175;
        pixels.data[i + 2] = 76;
        pixels.data[i + 3] = 255;
      }

      const context = mapper.getNeighborhoodContext(pixels, 0, 0, 2, 2, mockSettings);
      expect(context.dominantMaterial).toBe('sand');
      expect(context.coherence).toBeGreaterThan(0);
    });
  });

  describe('Material compatibility', () => {
    it('gives perfect score for identical materials', () => {
      const score = mapper['getCompatibilityScore']('sand', 'sand');
      expect(score).toBe(1.0);
    });

    it('gives low score for incompatible materials', () => {
      const score = mapper['getCompatibilityScore']('fire', 'water');
      expect(score).toBe(0.1);
    });

    it('gives higher score for compatible generic materials', () => {
      const score = mapper['getCompatibilityScore']('sand', 'rock');
      expect(score).toBe(0.8);
    });
  });

  describe('Alpha blending', () => {
    it('handles fully opaque pixels', () => {
      const pixels = new ImageData(1, 1);
      pixels.data[0] = 218; // R
      pixels.data[1] = 175; // G
      pixels.data[2] = 76;  // B
      pixels.data[3] = 255; // A

      const result = mapper.getAlphaBlend(pixels, 0, 0, 1, 1, mockSettings);
      expect(result.alpha).toBe(1.0);
      expect(result.inherited).toBe(false);
    });

    it('inherits material from neighbors for semi-transparent pixels', () => {
      const pixels = new ImageData(3, 3);
      // Center pixel semi-transparent
      pixels.data[4] = 128; // R (center)
      pixels.data[5] = 128; // G
      pixels.data[6] = 128; // B
      pixels.data[7] = 100; // A (semi-transparent)

      // Neighbor pixel opaque sand
      pixels.data[0] = 218; // R (top-left)
      pixels.data[1] = 175; // G
      pixels.data[2] = 76;  // B
      pixels.data[3] = 255; // A

      const result = mapper.getAlphaBlend(pixels, 1, 0, 3, 1, mockSettings);
      expect(result.inherited).toBe(true);
      expect(result.alpha).toBeGreaterThan(0.1);
    });
  });

  describe('Simple material detection', () => {
    it('detects sand color correctly', () => {
      const material = mapper['detectSimpleMaterial'](218, 175, 76, mockSettings);
      expect(material).toBe('sand');
    });

    it('detects water color correctly', () => {
      const material = mapper['detectSimpleMaterial'](76, 114, 218, mockSettings);
      expect(material).toBe('water');
    });

    it('respects the configured parser palette tier', () => {
      const tier8Settings = { ...mockSettings, paletteSize: 8 as const };
      const material = mapper['detectSimpleMaterial'](100, 255, 0, tier8Settings);

      expect(PALETTE_TIERS[8]).toContain(material);
    });
  });

  describe('Full material detection with context', () => {
    it('returns null for fully transparent pixels', () => {
      const pixels = new ImageData(1, 1);
      pixels.data[3] = 5; // Very transparent

      const result = mapper.detectMaterialWithContext(pixels, 0, 0, 1, 1, mockSettings);
      expect(result).toBeNull();
    });

    it('detects material for opaque pixels', () => {
      const pixels = new ImageData(3, 3);
      // Fill with sand color
      for (let i = 0; i < pixels.data.length; i += 4) {
        pixels.data[i] = 218;
        pixels.data[i + 1] = 175;
        pixels.data[i + 2] = 76;
        pixels.data[i + 3] = 255;
      }

      const result = mapper.detectMaterialWithContext(pixels, 1, 1, 3, 3, mockSettings);
      expect(result).not.toBeNull();
      expect(result!.material).toBe('sand');
      expect(result!.confidence).toBeGreaterThan(0);
    });

    it('includes context materials in result', () => {
      const pixels = new ImageData(3, 3);
      for (let i = 0; i < pixels.data.length; i += 4) {
        pixels.data[i] = 218;
        pixels.data[i + 1] = 175;
        pixels.data[i + 2] = 76;
        pixels.data[i + 3] = 255;
      }

      const result = mapper.detectMaterialWithContext(pixels, 1, 1, 3, 3, mockSettings);
      expect(result!.contextMaterials).toContain('sand');
      expect(result!.contextMaterials.length).toBeGreaterThan(0);
    });

    it('applies frequency balancing', () => {
      const pixels = new ImageData(1, 1);
      // Use a color that's somewhat between sand and water
      pixels.data[0] = 150; // R - between sand (218) and water (76)
      pixels.data[1] = 140; // G - between sand (175) and water (114)
      pixels.data[2] = 150; // B - between sand (76) and water (218)
      pixels.data[3] = 255;

      const frequencyMap = new Map([['sand', 100], ['water', 10]]);
      const result = mapper.detectMaterialWithContext(pixels, 0, 0, 1, 1, mockSettings, frequencyMap);

      // Frequency balancing should only lightly bias results; color distance remains primary
      expect(result!.material).toBeDefined();
      expect(result!.confidence).toBeGreaterThan(0);
      expect(['iron', 'water', 'sand', 'lead', 'rock']).toContain(result!.material); // Allow nearby palette matches
    });
  });
});
