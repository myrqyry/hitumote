import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { ParticleSystem } from '../utils/physicsEngine';
import type { PhysicsWorkerResult } from '../utils/physicsWorker';
import type { MaterialType } from '../types';
import { chanceForElapsed, REFERENCE_FRAME_MS } from '../utils/materialTiming';

const settings = {
  ...DEFAULT_SETTINGS, assemblyStyle: 'instant' as const,
  physicsGravity: 0, physicsDrag: 1, collisionRepulsion: 0,
  fadeDuration: 1000,
};
const make = (material: MaterialType) => {
  const sys = new ParticleSystem(4);
  sys.disableWorker();
  const idx = sys.spawn(16, 16, 16, 16, 'rgb(30,50,70)', 1,
    material, 'default', 'square', settings);
  const p = sys.particles[idx];
  p.state = 'destruct';
  p.timer = 10000;
  return { sys, idx, p };
};
afterEach(() => vi.restoreAllMocks());

describe('material lifecycle timing consistency', () => {
  it('matches Wolfram-verified hazard conversion at 30, 60 and 120 FPS', () => {
    expect(chanceForElapsed(0.05, 1000 / 30)).toBeCloseTo(0.0975, 12);
    expect(chanceForElapsed(0.05, REFERENCE_FRAME_MS)).toBeCloseTo(0.05, 12);
    expect(chanceForElapsed(0.05, 1000 / 120)).toBeCloseTo(0.0253205655191, 12);
    expect(chanceForElapsed(0.05, 0)).toBe(0);
    expect(chanceForElapsed(0, 1000)).toBe(0);
    expect(chanceForElapsed(1, 1000)).toBe(1);
  });

  it.each([
    'oil', 'alcohol', 'wood', 'coal', 'grass',
    'nitro', 'wax', 'fungi',
  ] as const)('%s uses elapsed time for burn fuel, not render tick count', (material) => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    for (const fps of [30, 60]) {
      const { sys, p } = make(material);
      p.isBurning = true;
      const fuelBefore = p.fuel;
      for (let frame = 0; frame < fps / 7.5; frame++) {
        sys.update(1000 / fps, settings, 64, 64);
      }
      expect(p.fuel).toBeCloseTo(fuelBefore - 8, 5);
      expect(p.material).toBe(material);
    }
  });

  it('expires destruct lifetime even when an asynchronous physics worker is enabled', () => {
    const { sys, p } = make('sand');
    const hooks = sys as unknown as { _physicsWorker: { postMessage: (...args: unknown[]) => void } | null };
    const postMessage = vi.fn();
    hooks._physicsWorker = { postMessage };
    p.timer = 8;
    sys.update(16, settings, 64, 64);
    // Dispatch follows lifecycle processing; expired particles need no work.
    expect(postMessage).not.toHaveBeenCalled();
    expect(p.state).toBe('fading');
    expect(p.timer).toBe(settings.fadeDuration);
  });

  it('does not apply stale worker settle/fade data after destruct has expired', () => {
    const { sys, p } = make('sand');
    const hooks = sys as unknown as {
      _physicsWorker: { postMessage: (...args: unknown[]) => void } | null;
      _workerResult: PhysicsWorkerResult | null;
    };
    hooks._physicsWorker = { postMessage: vi.fn() };
    p.timer = 24;
    sys.update(16, settings, 64, 64);
    expect(hooks._physicsWorker.postMessage).toHaveBeenCalledOnce();
    expect(p.state).toBe('destruct');
    sys.update(16, settings, 64, 64);
    expect(p.state).toBe('fading');
    hooks._workerResult = {
      x: new Float32Array([42]), y: new Float32Array([42]),
      vx: new Float32Array([3]), vy: new Float32Array([3]),
      materialAndState: new Uint32Array([0]),
      shouldSettle: new Uint8Array([1]), shouldFade: new Uint8Array([1]),
      shouldSplash: new Uint8Array([0]),
    };
    sys.update(16, settings, 64, 64);
    expect(p.state).toBe('fading');
    expect(p.x).toBe(16);
    expect(p.timer).toBeCloseTo(settings.fadeDuration - 16);
  });

  it('consumes the same combustion fuel after one second at 30 and 60 FPS', () => {
    for (const fps of [30, 60]) {
      const { sys, p } = make('oil');
      p.isBurning = true;
      const fuelBefore = p.fuel;
      for (let frame = 0; frame < fps; frame++) {
        sys.update(1000 / fps, settings, 64, 64);
      }
      expect(p.fuel).toBeCloseTo(fuelBefore - 60, 5);
    }
  });

  it('normalizes ignition and fire fade probabilities to elapsed time', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.08);
    const slow = make('fire');
    slow.sys.update(1000 / 30, settings, 64, 64);
    expect(slow.p.state).toBe('fading');

    const fast = make('fire');
    fast.sys.update(1000 / 60, settings, 64, 64);
    expect(fast.p.state).toBe('destruct');

    const oil = make('oil');
    oil.p.temperature = 500;
    oil.sys.update(1000 / 30, settings, 64, 64);
    expect(oil.p.isBurning).toBe(true);
  });

  it('pulses around an unchanged base color rather than accumulating every frame', () => {
    const { sys, p } = make('lava');
    p.colorShift = { frequency: 0.1, amplitude: 20, offset: 0 };
    vi.spyOn(Date, 'now').mockReturnValue(Math.PI / (2 * 0.01 * 0.1));
    sys.update(16, settings, 64, 64);
    expect(p.color).toBe('rgb(50,70,90)');
    sys.update(16, settings, 64, 64);
    expect(p.color).toBe('rgb(50,70,90)');
    p.color = 'rgb(100,110,120)'; // external animation or material update
    sys.update(16, settings, 64, 64);
    expect(p.color).toBe('rgb(120,130,140)');
  });
});
