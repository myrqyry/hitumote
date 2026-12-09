import { DEFAULT_SETTINGS } from '../constants';
import type { AppSettings } from '../types';
import { describe, it, expect, beforeEach } from 'vitest';
import { AdvancedMaterialMapper } from '../utils/advancedMaterialMapper';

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

describe('AdvancedMaterialMapper Performance Benchmarks', () => {
  let mapper: AdvancedMaterialMapper;
  const mockSettings = {
    ...DEFAULT_SETTINGS,
    advancedMaterialDetection: true,
    paletteSize: 42,
  } satisfies AppSettings;

  beforeEach(() => {
    mapper = new AdvancedMaterialMapper();
  });

  describe('Detection Latency', () => {
    it('measures detection time for small images', () => {
      const pixels = new ImageData(10, 10);
      // Fill with random colors
      for (let i = 0; i < pixels.data.length; i += 4) {
        pixels.data[i] = Math.random() * 255;
        pixels.data[i + 1] = Math.random() * 255;
        pixels.data[i + 2] = Math.random() * 255;
        pixels.data[i + 3] = 255;
      }

      const startTime = performance.now();

      // Test 100 detections
      for (let y = 0; y < 10; y++) {
        for (let x = 0; x < 10; x++) {
          mapper.detectMaterialWithContext(pixels, x, y, 10, 10, mockSettings);
        }
      }

      const endTime = performance.now();
      const totalTime = endTime - startTime;
      const avgTimePerDetection = totalTime / 100;

      console.log(`Small image (10x10): ${avgTimePerDetection.toFixed(3)}ms per detection`);

      // Small-image benchmark is intentionally loose to avoid CI noise.
      expect(avgTimePerDetection).toBeLessThan(1.5);
    });

    it('measures detection time for medium images', () => {
      const pixels = new ImageData(50, 50);
      // Fill with varied colors
      for (let i = 0; i < pixels.data.length; i += 4) {
        pixels.data[i] = Math.random() * 255;
        pixels.data[i + 1] = Math.random() * 255;
        pixels.data[i + 2] = Math.random() * 255;
        pixels.data[i + 3] = 255;
      }

      const startTime = performance.now();

      // Test 100 detections at different positions
      for (let i = 0; i < 100; i++) {
        const x = Math.floor(Math.random() * 50);
        const y = Math.floor(Math.random() * 50);
        mapper.detectMaterialWithContext(pixels, x, y, 50, 50, mockSettings);
      }

      const endTime = performance.now();
      const totalTime = endTime - startTime;
      const avgTimePerDetection = totalTime / 100;

      console.log(`Medium image (50x50): ${avgTimePerDetection.toFixed(3)}ms per detection`);

      // Should still be fast (< 2ms per detection)
      expect(avgTimePerDetection).toBeLessThan(2.0);
    });

    it('measures detection time for large images', () => {
      const pixels = new ImageData(100, 100);
      // Fill with varied colors
      for (let i = 0; i < pixels.data.length; i += 4) {
        pixels.data[i] = Math.random() * 255;
        pixels.data[i + 1] = Math.random() * 255;
        pixels.data[i + 2] = Math.random() * 255;
        pixels.data[i + 3] = 255;
      }

      const startTime = performance.now();

      // Test 50 detections at different positions
      for (let i = 0; i < 50; i++) {
        const x = Math.floor(Math.random() * 100);
        const y = Math.floor(Math.random() * 100);
        mapper.detectMaterialWithContext(pixels, x, y, 100, 100, mockSettings);
      }

      const endTime = performance.now();
      const totalTime = endTime - startTime;
      const avgTimePerDetection = totalTime / 50;

      console.log(`Large image (100x100): ${avgTimePerDetection.toFixed(3)}ms per detection`);

      // Should be acceptable (< 5ms per detection)
      expect(avgTimePerDetection).toBeLessThan(5.0);
    });
  });

  describe('Repeated detection consistency', () => {
    it('retains deterministic results across repeated detections', () => {
      const pixels = new ImageData(20, 20);
      for (let i = 0; i < pixels.data.length; i += 4) {
        pixels.data[i] = Math.random() * 255;
        pixels.data[i + 1] = Math.random() * 255;
        pixels.data[i + 2] = Math.random() * 255;
        pixels.data[i + 3] = 255;
      }

      // This is a behavior regression, not a heap measurement.
      const expected = Array.from({length: 400}, (_, i) =>
        mapper.detectMaterialWithContext(pixels, i % 20, Math.floor(i / 20), 20, 20, mockSettings));
      for (let i = 0; i < 1000; i++) {
        const index = (i * 73) % 400;
        const result = mapper.detectMaterialWithContext(pixels, index % 20, Math.floor(index / 20), 20, 20, mockSettings);
        expect(result).toEqual(expected[index]);
      }
    });
  });

  describe('Context Analysis Performance', () => {
    it('benchmarks neighborhood analysis speed', () => {
      const pixels = new ImageData(10, 10);
      // Create varied neighborhood
      for (let y = 0; y < 10; y++) {
        for (let x = 0; x < 10; x++) {
          const idx = (y * 10 + x) * 4;
          pixels.data[idx] = x * 25;     // Vary R
          pixels.data[idx + 1] = y * 25; // Vary G
          pixels.data[idx + 2] = 128;    // Constant B
          pixels.data[idx + 3] = 255;    // Opaque
        }
      }

      const startTime = performance.now();

      // Test neighborhood analysis for center pixel
      for (let i = 0; i < 100; i++) {
        mapper.getNeighborhoodContext(pixels, 5, 5, 10, 10, mockSettings);
      }

      const endTime = performance.now();
      const totalTime = endTime - startTime;
      const avgTime = totalTime / 100;

      console.log(`Neighborhood analysis: ${avgTime.toFixed(3)}ms per call`);

      expect(avgTime).toBeLessThan(1.0);
    });
  });

  describe('Frequency Balancing Impact', () => {
    it('measures performance impact of frequency balancing', () => {
      const pixels = new ImageData(1, 1);
      pixels.data[0] = 218;
      pixels.data[1] = 175;
      pixels.data[2] = 76;
      pixels.data[3] = 255;

      const frequencyMap = new Map<string, number>([
        ['sand', 100],
        ['water', 10],
        ['fire', 5],
        ['rock', 50]
      ]);

      const startTime = performance.now();

      // Run multiple detections with frequency balancing
      for (let i = 0; i < 100; i++) {
        mapper.detectMaterialWithContext(pixels, 0, 0, 1, 1, mockSettings, frequencyMap);
      }

      const endTime = performance.now();
      const totalTime = endTime - startTime;
      const avgTime = totalTime / 100;

      console.log(`Detection with frequency balancing: ${avgTime.toFixed(3)}ms per call`);

      expect(avgTime).toBeLessThan(1.0);
    });
  });
});
