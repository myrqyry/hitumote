import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { buildAnimatedSpawnFrame, type AnimationFrame } from '../utils/animationController';
import { ParticleSystem } from '../utils/physicsEngine';

function image(alphas: [number, number], colors: [number, number] = [80, 160]): ImageData {
  return new ImageData(new Uint8ClampedArray([
    colors[0], 70, 50, alphas[0],
    colors[1], 100, 90, alphas[1],
  ]), 2, 1);
}

let frame0: AnimationFrame;
let frame1: AnimationFrame;
beforeAll(() => {
  vi.stubGlobal('ImageData', class {
    data: Uint8ClampedArray; width: number; height: number;
    constructor(data: Uint8ClampedArray, width: number, height: number) {
      this.data = data; this.width = width; this.height = height;
    }
  });
  frame0 = { data: image([128, 0]), timestamp: 0, duration: 100 };
  frame1 = { data: image([32, 200]), timestamp: 100, duration: 100 };
});
afterAll(() => vi.unstubAllGlobals());
const settings = { ...DEFAULT_SETTINGS, assemblyDuration: 0, sustainDuration: 10000, transparencyThreshold: 10 };

describe('animated emote opacity over distinct frame silhouettes', () => {
  it('reserves a particle for any pixel visible in ANY frame, preserving differing source RGBA', () => {
    const occupancy = buildAnimatedSpawnFrame([frame0, frame1], 10);
    expect(Array.from(occupancy.data)).toEqual([80, 70, 50, 128, 160, 100, 90, 200]);
    expect(frame0.data.data[7]).toBe(0); // Must not mutate the original animation frames.
  });

  it('starts later-only pixels invisible and updates each pixel alpha independently each frame', () => {
    const system = new ParticleSystem(8);
    system.disableWorker();
    try {
      // Representative material map produced from the occupancy image.
      system.spawnFromMaterialMap(20, 20, {
        width: 2, height: 1, isAnimated: true,
        particles: [
          { localX: 0, localY: 0, color: 'rgb(80,70,50)', alpha: 128 / 255, material: 'sand', variant: 'default' },
          { localX: 1, localY: 0, color: 'rgb(160,100,90)', alpha: 200 / 255, material: 'sand', variant: 'default' },
        ],
      }, settings, 'alpha-animation', false, frame0.data);
      const particles = system.activeIndices.map(i => system.particles[i]).sort((a,b) => a.localX! - b.localX!);
      expect(particles).toHaveLength(2);
      expect(particles[0].alpha).toBe(1);
      expect(particles[1].alpha).toBe(0); // The position is in the pool but not visible in frame 0.
      const frames = (data: ImageData) => new Map([['alpha-animation', { pixels: data.data, w: 2, h: 1, origW: 2, origH: 1 }]]);
      system.update(16, settings, 100, 100, frames(frame1.data));
      expect(particles[0].alpha).toBe(1);
      expect(particles[1].alpha).toBe(1);
      expect(particles[0].color).toBe('rgb(80,70,50)'); // Straight RGBA, not premultiplied RGB.
      system.update(16, settings, 100, 100, frames(frame0.data));
      expect(particles[0].alpha).toBe(1);
      expect(particles[1].alpha).toBe(0);
    } finally { system.dispose(); }
  });
});
