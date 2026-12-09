import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  AnimationController,
  AnimationFrame,
  AnimationPhase,
  buildCompositeTimeline,
  composeAnimationFrames,
  isImageDecoderSupported,
  isImageAnimated,
  decodeAnimatedFrames,
} from '../utils/animationController';
import { AppSettings } from '../types';
import { DEFAULT_SETTINGS } from '../constants';
import { MAX_MATERIAL_MOTION_LIFETIME_MS } from '../utils/materialMotion';

// Mock OffscreenCanvas for test environment
class MockOffscreenCanvas {
  width: number;
  height: number;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }
  getContext() {
    return {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      getImageData: vi.fn(() => new ImageData(this.width, this.height)),
      putImageData: vi.fn(),
      imageSmoothingEnabled: true
    };
  }
}

global.OffscreenCanvas = MockOffscreenCanvas as unknown as typeof OffscreenCanvas;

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

describe('AnimationController', () => {
  let controller: AnimationController;
  let mockCanvas: HTMLCanvasElement;
  let mockCtx: CanvasRenderingContext2D;
  let mockSettings: AppSettings;

  beforeEach(() => {
    controller = new AnimationController();

    // Mock canvas and context
    mockCanvas = {
      width: 100,
      height: 100,
      getContext: vi.fn(() => mockCtx)
    } as unknown as HTMLCanvasElement;

    mockCtx = {
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      getImageData: vi.fn(() => new ImageData(100, 100)),
      imageSmoothingEnabled: true
    } as unknown as CanvasRenderingContext2D;

    mockSettings = {
      ...DEFAULT_SETTINGS,
      assemblyDuration: 600,
      sustainDuration: 2500,
    } as AppSettings;
  });

  describe('Phase management', () => {
    it('returns correct phase for given time', () => {
      const phases: AnimationPhase[] = [
        { type: 'assemble', startTime: 0, duration: 600 },
        { type: 'sustain', startTime: 600, duration: 2500 },
        { type: 'destruct', startTime: 3100, duration: 2000 }
      ];

      expect(controller.getCurrentPhase(phases, 0)?.type).toBe('assemble');
      expect(controller.getCurrentPhase(phases, 300)?.type).toBe('assemble');
      expect(controller.getCurrentPhase(phases, 600)?.type).toBe('sustain');
      expect(controller.getCurrentPhase(phases, 1500)?.type).toBe('sustain');
      expect(controller.getCurrentPhase(phases, 3100)?.type).toBe('destruct');
      expect(controller.getCurrentPhase(phases, 4000)?.type).toBe('destruct');
      expect(controller.getCurrentPhase(phases, 5200)).toBeNull();
    });

    it('returns null for empty phases array', () => {
      expect(controller.getCurrentPhase([], 1000)).toBeNull();
    });
  });

  describe('Frame selection', () => {
    const frames: AnimationFrame[] = [
      { data: new ImageData(10, 10), timestamp: 0, duration: 100 },
      { data: new ImageData(10, 10), timestamp: 100, duration: 100 },
      { data: new ImageData(10, 10), timestamp: 200, duration: 100 }
    ];

    it('returns first frame for static phase', () => {
      const phase: AnimationPhase = { type: 'assemble', startTime: 0, duration: 600 };
      const frame = controller.getFrameForPhase(frames, phase, 100);
      expect(frame).toBe(frames[0]);
    });

    it('returns appropriate frame for animated sustain phase', () => {
      const phase: AnimationPhase = { type: 'sustain', startTime: 600, duration: 2500 };
      const frame = controller.getFrameForPhase(frames, phase, 600); // phaseElapsed = 0
      expect(frame).toBe(frames[0]);
    });

    it('returns last frame for frozen explosion phase', () => {
      const phase: AnimationPhase = { type: 'destruct', startTime: 3100, duration: 1000 };
      const frame = controller.getFrameForPhase(frames, phase, 3100);
      expect(frame).toBe(frames[2]); // last frame
    });

    it('handles single frame animations gracefully', () => {
      const singleFrame = [frames[0]];
      const phase: AnimationPhase = { type: 'sustain', startTime: 600, duration: 2500 };
      const frame = controller.getFrameForPhase(singleFrame, phase, 1000);
      expect(frame).toBe(singleFrame[0]);
    });

    it('returns null for empty frames array', () => {
      const phase: AnimationPhase = { type: 'assemble', startTime: 0, duration: 600 };
      const frame = controller.getFrameForPhase([], phase, 100);
      expect(frame).toBeNull();
    });
  });

  describe('Preprocessing', () => {
    it('caches processed animations', () => {
      const layers = [{ img: new Image(), x: 0, y: 0, w: 50, h: 50 }];
      const result1 = controller.preprocessAnimation('test1', mockCanvas, mockCtx, layers, mockSettings, 1, 2, false);
      const result2 = controller.preprocessAnimation('test1', mockCanvas, mockCtx, layers, mockSettings, 1, 2, false);

      expect(result1).toBe(result2); // Should return cached result
    });

    it('creates correct phase structure', () => {
      const layers = [{ img: new Image(), x: 0, y: 0, w: 50, h: 50 }];
      const result = controller.preprocessAnimation('test2', mockCanvas, mockCtx, layers, mockSettings, 1, 2, false);

      expect(result?.phases).toHaveLength(3);
      expect(result?.phases[0].type).toBe('assemble');
      expect(result?.phases[1].type).toBe('sustain');
      expect(result?.phases[2].type).toBe('destruct');
      expect(result?.phases[2].duration).toBe(MAX_MATERIAL_MOTION_LIFETIME_MS);
    });

    it('calculates correct total duration', () => {
      const layers = [{ img: new Image(), x: 0, y: 0, w: 50, h: 50 }];
      const result = controller.preprocessAnimation('test3', mockCanvas, mockCtx, layers, mockSettings, 1, 2, false);

      const expectedDuration = mockSettings.assemblyDuration + mockSettings.sustainDuration + MAX_MATERIAL_MOTION_LIFETIME_MS;
      expect(result?.totalDuration).toBe(expectedDuration);
    });
  });

  describe('Cache management', () => {
    it('clears cache for specific cluster', () => {
      const layers = [{ img: new Image(), x: 0, y: 0, w: 50, h: 50 }];

      // Add to cache
      controller.preprocessAnimation('cluster1', mockCanvas, mockCtx, layers, mockSettings, 1, 2, false);
      controller.preprocessAnimation('cluster2', mockCanvas, mockCtx, layers, mockSettings, 1, 2, false);

      // Clear specific cluster
      controller.clearCache('cluster1');

      // Check that cluster1 is cleared but cluster2 remains
      const cached1 = controller['frameCache'].get(`cluster1_100x100_1_2_600_2500_${MAX_MATERIAL_MOTION_LIFETIME_MS}_false`);
      const cached2 = controller['frameCache'].get(`cluster2_100x100_1_2_600_2500_${MAX_MATERIAL_MOTION_LIFETIME_MS}_false`);

      expect(cached1).toBeUndefined();
      expect(cached2).toBeDefined();
    });
  });

  describe('Preprocessing with pre-decoded frames', () => {
    it('composes animated layers with static overlays on the shared timeline', () => {
      const layers = [
        { img: new Image(), x: 0, y: 0, w: 10, h: 10 },
        { img: new Image(), x: 2, y: 2, w: 6, h: 6 },
      ];
      const baseFrames: AnimationFrame[] = [
        { data: new ImageData(10, 10), timestamp: 0, duration: 100 },
        { data: new ImageData(10, 10), timestamp: 100, duration: 200 },
      ];

      const frames = composeAnimationFrames(layers, [baseFrames, null], 10, 10, 1, 1);

      expect(frames).toHaveLength(2);
      expect(frames?.map((frame) => frame.duration)).toEqual([100, 200]);
      expect(frames?.every((frame) => frame.data.width === 10 && frame.data.height === 10)).toBe(true);
    });

    it('includes frame boundaries from animated overlays', () => {
      const baseFrames: AnimationFrame[] = [
        { data: new ImageData(10, 10), timestamp: 0, duration: 100 },
        { data: new ImageData(10, 10), timestamp: 100, duration: 200 },
      ];
      const overlayFrames: AnimationFrame[] = [
        { data: new ImageData(10, 10), timestamp: 0, duration: 150 },
        { data: new ImageData(10, 10), timestamp: 150, duration: 150 },
      ];

      const timeline = buildCompositeTimeline([baseFrames, overlayFrames]);

      expect(timeline?.map((frame) => frame.timestamp)).toEqual([0, 100, 150]);
      expect(timeline?.map((frame) => frame.duration)).toEqual([100, 50, 150]);
    });

    it('uses pre-decoded frames when provided', () => {
      const layers = [{ img: new Image(), x: 0, y: 0, w: 50, h: 50 }];
      const preDecodedFrames: AnimationFrame[] = [
        { data: new ImageData(50, 50), timestamp: 0, duration: 83 },
        { data: new ImageData(50, 50), timestamp: 83, duration: 84 },
        { data: new ImageData(50, 50), timestamp: 167, duration: 83 },
      ];

      const result = controller.preprocessAnimation(
        'animated_test', mockCanvas, mockCtx, layers, mockSettings, 1, 2, true, preDecodedFrames
      );

      expect(result?.isAnimated).toBe(true);
      expect(result?.frames).toHaveLength(3);
      expect(result?.frames[0].duration).toBe(83);
      expect(result?.frames[1].duration).toBe(84);
      expect(result?.frames[2].duration).toBe(83);
    });

    it('falls back to canvas capture when no pre-decoded frames', () => {
      const layers = [{ img: new Image(), x: 0, y: 0, w: 50, h: 50 }];

      const result = controller.preprocessAnimation(
        'static_fallback', mockCanvas, mockCtx, layers, mockSettings, 1, 2, false
      );

      expect(result?.frames).toHaveLength(1);
      expect(result?.frames[0].duration).toBe(1000);
    });
  });

  describe('Frame timing with real durations', () => {
    it('cycles through frames using real durations', () => {
      // Non-uniform frame durations (like a real animated emote)
      const frames: AnimationFrame[] = [
        { data: new ImageData(10, 10), timestamp: 0, duration: 100 },
        { data: new ImageData(10, 10), timestamp: 100, duration: 200 }, // longer second frame
        { data: new ImageData(10, 10), timestamp: 300, duration: 50 },  // short third frame
      ];
      const phase: AnimationPhase = { type: 'sustain', startTime: 600, duration: 2500 };

      // phaseElapsed=0 → frame 0
      expect(controller.getFrameForPhase(frames, phase, 600)).toBe(frames[0]);
      // phaseElapsed=150 → frame 1 (100ms into frame 1 which lasts 200ms)
      expect(controller.getFrameForPhase(frames, phase, 750)).toBe(frames[1]);
      // phaseElapsed=325 → frame 2 (25ms into frame 2 which lasts 50ms)
      expect(controller.getFrameForPhase(frames, phase, 925)).toBe(frames[2]);
      // phaseElapsed=360 → wraps to frame 0 (10ms into frame 0 of next cycle)
      expect(controller.getFrameForPhase(frames, phase, 960)).toBe(frames[0]);
    });

    it('applies playback speed without changing decoded frame durations', () => {
      const frames: AnimationFrame[] = [
        { data: new ImageData(10, 10), timestamp: 0, duration: 100 },
        { data: new ImageData(10, 10), timestamp: 100, duration: 200 },
        { data: new ImageData(10, 10), timestamp: 300, duration: 50 },
      ];
      const phase: AnimationPhase = { type: 'sustain', startTime: 0, duration: 2500 };

      expect(controller.getFrameForPhase(frames, phase, 75, 2)).toBe(frames[1]);
      expect(controller.getFrameForPhase(frames, phase, 75, 0.5)).toBe(frames[0]);
    });
  });

  describe('ImageDecoder helpers', () => {
    it('does not fetch or decode when ImageDecoder is unavailable', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('ImageDecoder', undefined);
      vi.stubGlobal('fetch', fetchMock);
      try {
        expect(isImageDecoderSupported()).toBe(false);
        expect(await isImageAnimated('https://example.test/no-decoder.webp')).toBe(false);
        expect(await decodeAnimatedFrames('https://example.test/no-decoder.webp')).toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
      } finally { vi.unstubAllGlobals(); }
    });

    it('handles network failure with ImageDecoder available', async () => {
      const decoder = vi.fn();
      const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
      vi.stubGlobal('ImageDecoder', decoder);
      vi.stubGlobal('fetch', fetchMock);
      try {
        expect(isImageDecoderSupported()).toBe(true);
        expect(await isImageAnimated('https://example.test/failed-detection.webp')).toBe(false);
        expect(await decodeAnimatedFrames('https://example.test/failed-decoding.webp')).toBeNull();
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(decoder).not.toHaveBeenCalled();
      } finally { vi.unstubAllGlobals(); }
    });
  });
});
