import { DEFAULT_SETTINGS } from '../constants';
import type { AppSettings } from '../types';
import { describe, it, expect, beforeEach } from 'vitest';
import { AdvancedMaterialMapper } from '../utils/advancedMaterialMapper';
import { generateMaterialMapFromLayers } from '../utils/particleSpawner';

// Mock ImageData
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

describe('Emote Pipeline Integration', () => {
  let mapper: AdvancedMaterialMapper;

  beforeEach(() => {
    mapper = new AdvancedMaterialMapper();
  });

  describe('Feature Flag Integration', () => {
    const mockSettingsAdvanced = {
    ...DEFAULT_SETTINGS,
      advancedMaterialDetection: true,
      paletteSize: 42,
    } satisfies AppSettings;


    it('uses advanced material detection when flag is enabled', () => {
      const pixels = new ImageData(3, 3);
      // Fill with sand color
      for (let i = 0; i < pixels.data.length; i += 4) {
        pixels.data[i] = 218;     // R
        pixels.data[i + 1] = 175; // G
        pixels.data[i + 2] = 76;  // B
        pixels.data[i + 3] = 255; // A
      }

      const frequencyMap = new Map<string, number>();
      const result = mapper.detectMaterialWithContext(pixels, 1, 1, 3, 3, mockSettingsAdvanced, frequencyMap);

      expect(result).not.toBeNull();
      expect(result!.material).toBe('sand');
      expect(result!.contextMaterials.length).toBeGreaterThan(0);
    });

    it('handles frequency map updates correctly', () => {
      const pixels = new ImageData(1, 1);
      pixels.data[0] = 218;
      pixels.data[1] = 175;
      pixels.data[2] = 76;
      pixels.data[3] = 255;

      const frequencyMap = new Map<string, number>([['water', 5]]);
      const result = mapper.detectMaterialWithContext(pixels, 0, 0, 1, 1, mockSettingsAdvanced, frequencyMap);

      // The detection should consider frequency balancing
      expect(result).not.toBeNull();
      expect(result!.material).toBeDefined();
    });

    it('uses legacy classification through the material map when advanced detection is disabled', () => {
      const pixels = new ImageData(1, 1);
      pixels.data.set([218,175,76,255]);
      const settings = { ...mockSettingsAdvanced, advancedMaterialDetection: false };
      const map = generateMaterialMapFromLayers(1,1,1,1,1,[],settings,mapper,() => '#fff',false,pixels);
      expect(map?.particles).toEqual([{localX:0,localY:0,color:'rgb(218,175,76)',alpha:1,material:'sand',variant:'default'}]);
    });

    it('handles different palette sizes correctly', () => {
      const pixels = new ImageData(1, 1);
      pixels.data[0] = 218;
      pixels.data[1] = 175;
      pixels.data[2] = 76;
      pixels.data[3] = 255;

      const settingsSmallPalette = { ...mockSettingsAdvanced, paletteSize: 8 as const };
      const result = mapper.detectMaterialWithContext(pixels, 0, 0, 1, 1, settingsSmallPalette);

      expect(result).not.toBeNull();
      // Should still detect sand since it's in the 8-material palette
      expect(result!.material).toBe('sand');
    });

    it('integrates alpha blending with material detection', () => {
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

      const result = mapper.detectMaterialWithContext(pixels, 1, 0, 3, 1, mockSettingsAdvanced);

      expect(result).not.toBeNull();
      expect(result!.material).toBeDefined();
      expect(result!.confidence).toBeGreaterThan(0); // Should still produce a stable color-driven match
    });

    it('provides consistent results for same input', () => {
      const pixels = new ImageData(1, 1);
      pixels.data[0] = 218;
      pixels.data[1] = 175;
      pixels.data[2] = 76;
      pixels.data[3] = 255;

      const result1 = mapper.detectMaterialWithContext(pixels, 0, 0, 1, 1, mockSettingsAdvanced);
      const result2 = mapper.detectMaterialWithContext(pixels, 0, 0, 1, 1, mockSettingsAdvanced);

      expect(result1!.material).toBe(result2!.material);
      expect(result1!.variant).toBe(result2!.variant);
    });
  });

  describe('Performance Characteristics', () => {
    const mockSettingsAdvanced = {
    ...DEFAULT_SETTINGS,
      advancedMaterialDetection: true,
      paletteSize: 42,
    } satisfies AppSettings;

    it('handles large images efficiently', () => {
      const startTime = Date.now();
      const pixels = new ImageData(100, 100);

      // Fill with varied colors
      for (let i = 0; i < pixels.data.length; i += 4) {
        pixels.data[i] = Math.random() * 255;
        pixels.data[i + 1] = Math.random() * 255;
        pixels.data[i + 2] = Math.random() * 255;
        pixels.data[i + 3] = 255;
      }

      // Test detection across multiple pixels
      for (let y = 0; y < 10; y++) {
        for (let x = 0; x < 10; x++) {
          const result = mapper.detectMaterialWithContext(pixels, x, y, 100, 100, mockSettingsAdvanced);
          expect(result).not.toBeNull();
        }
      }

      const endTime = Date.now();
      const duration = endTime - startTime;

      // Should complete in reasonable time (less than 1 second for 100 detections)
      expect(duration).toBeLessThan(1000);
    });
  });
});