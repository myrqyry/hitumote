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

  it('discards invisible animated-frame positions instead of letting them become invisible pile debris', () => {
    const system = new ParticleSystem(8);
    system.disableWorker();
    const opts = {
      ...settings,
      destructStyle: 'drop' as const,
      assemblyStyle: 'instant' as const,
      pileDuration: 10000,
      fadeDuration: 1000,
      physicsGravity: 0.4,
    };
    try {
      system.spawnFromMaterialMap(20, 20, {
        width: 2, height: 1, isAnimated: true,
        particles: [
          { localX: 0, localY: 0, color: 'rgb(80,70,50)', alpha: 1, material: 'rock', variant: 'default' },
          { localX: 1, localY: 0, color: 'rgb(160,100,90)', alpha: 1, material: 'rock', variant: 'default' },
        ],
      }, opts, 'transparent-last-frame', false, image([255, 0]));

      const visible = system.activeIndices.map(i => system.particles[i])
        .find(p => p.localX === 0)!;
      const ghost = system.activeIndices.map(i => system.particles[i])
        .find(p => p.localX === 1)!;
      expect(ghost.alpha).toBe(0);
      expect(ghost.state).toBe('sustain'); // Do not affect animated silhouettes.

      for (const i of system.activeIndices) system.particles[i].timer = 16;
      system.update(16, opts, 100, 100, new Map([
        ['transparent-last-frame', {
          pixels: image([255, 0]).data, w: 2, h: 1, origW: 2, origH: 1,
        }],
      ]));

      expect(visible.active).toBe(true);
      expect(visible.state).toBe('destruct');
      expect(ghost.active).toBe(false);
      expect(system.activeIndices).not.toContain(ghost.id);
      expect(system.activeCount).toBe(1);
      for (let i = 0; i < 180; i++) system.update(1000 / 60, opts, 100, 100);
      expect(system.activeIndices.every(i => system.particles[i].alpha > 0
        || system.particles[i].state === 'fading')).toBe(true);
      expect(ghost.active).toBe(false);
    } finally { system.dispose(); }
  });

  it('discards invisible reserved pixels on explicit cluster destruction', () => {
    const system = new ParticleSystem(8);
    system.disableWorker();
    try {
      system.spawnFromMaterialMap(20, 20, {
        width: 2, height: 1, isAnimated: true,
        particles: [
          { localX: 0, localY: 0, color: 'rgb(80,70,50)', alpha: 1, material: 'rock', variant: 'default' },
          { localX: 1, localY: 0, color: 'rgb(160,100,90)', alpha: 1, material: 'rock', variant: 'default' },
        ],
      }, { ...settings, assemblyStyle: 'instant' }, 'explicit-break', false, image([0, 255]));
      expect(system.destructCluster('explicit-break', settings)).toBe(true);
      expect(system.activeCount).toBe(1);
      const visible = system.particles[system.activeIndices[0]];
      expect(visible.localX).toBe(1);
      expect(visible.state).toBe('destruct');
    } finally { system.dispose(); }
  });

  it('removes already-invisible settled physics particles before they occupy a pile cell', () => {
    const system = new ParticleSystem(8);
    system.disableWorker();
    try {
      const id = system.spawn(5, 9, 5, 9, '#446688', 0, 'rock', 'default', 'square', settings);
      const particle = system.particles[id];
      particle.state = 'settled';
      system.update(16, settings, 10, 10);
      expect(particle.active).toBe(false);
      expect(system.activeIndices).not.toContain(id);
      expect(system.gridBufferRead?.[9 * 10 + 5]).toBe(-1);
    } finally { system.dispose(); }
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
