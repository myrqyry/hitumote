import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { ParticleSystem } from '../utils/physicsEngine';
import type { MaterialType, ParticleState } from '../types';
import type { PhysicsWorkerResult, PhysicsWorkerSnapshot } from '../utils/physicsWorker';

const settings = {
  ...DEFAULT_SETTINGS, assemblyStyle: 'instant' as const,
  physicsGravity: 0, physicsDrag: 1, collisionRepulsion: 0,
  ambientEmissionLevel: 'off' as const, pileDuration: 60000,
  fadeDuration: 1000,
};

function place(system: ParticleSystem, material: MaterialType, state: ParticleState, x: number, y: number) {
  const index = system.spawn(x, y, x, y, '#abcdef', 1, material, 'default', 'square', settings);
  const p = system.particles[index];
  p.state = state;
  p.timer = 2000;
  if (state === 'settled') p.remainingPileMs = 2000;
  return p;
}

describe('moving material contacts settled material', () => {
  it.each([false, true])('reacts in either direction before either backend moves particles (worker=%s)', (worker) => {
    const system = new ParticleSystem(20);
    system.disableWorker();
    const hooks = system as unknown as { _physicsWorker: { postMessage: (s: PhysicsWorkerSnapshot) => void } | null };
    const postMessage = vi.fn<(s: PhysicsWorkerSnapshot) => void>();
    if (worker) hooks._physicsWorker = { postMessage };
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const lava = place(system, 'lava', 'destruct', 5, 8);
      const water = place(system, 'water', 'settled', 5, 9);
      system.update(16, settings, 12, 12);
      expect(lava.material).toBe('rock');
      expect(water.material).toBe('rock');
      expect(system.reactionEffects.some(e => e.type === 'steam_puff')).toBe(true);
      expect(system.reactionEffects.some(e => e.type === 'shock_ring')).toBe(true);
      if (worker) {
        const snapshot = postMessage.mock.calls[0][0];
        expect(snapshot.density.length).toBe(2);
        expect(snapshot.grid[9 * 12 + 5 - (snapshot.materialGridOffset ?? 0)] ?? -1).toBe(-1);
      }
    } finally { random.mockRestore(); hooks._physicsWorker = null; system.dispose(); }
  });

  it('allows settled acid to dissolve a moving wood pixel on contact', () => {
    const system = new ParticleSystem(10);
    system.disableWorker();
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const wood = place(system, 'wood', 'destruct', 5, 8);
      place(system, 'acid', 'settled', 5, 9);
      const health = wood.health;
      system.update(16, settings, 12, 12);
      expect(wood.health).toBe(health - 0.5);
    } finally { random.mockRestore(); system.dispose(); }
  });

  it('rate-limits continuous chemical contact by elapsed simulation time', () => {
    const system = new ParticleSystem(10);
    system.disableWorker();
    const hooks = system as unknown as { _physicsWorker: { postMessage: (s: PhysicsWorkerSnapshot) => void } | null };
    hooks._physicsWorker = { postMessage: vi.fn() };
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const wood = place(system, 'wood', 'destruct', 5, 10);
      const acid = place(system, 'acid', 'settled', 5, 11);
      // Hold the liquid in place to isolate chemistry cadence from fluid motion.
      system.addObstacle('sides-left', 4, 10, 1, 2);
      system.addObstacle('sides-right', 6, 10, 1, 2);
      const health = wood.health;
      system.update(16, settings, 12, 12);
      expect(wood.health).toBe(health - 0.5);
      system.update(16, settings, 12, 12);
      system.update(16, settings, 12, 12);
      expect(wood.health).toBe(health - 0.5);
      system.update(32, settings, 12, 12);
      expect(wood.health).toBe(health - 1);
      expect(acid.active).toBe(true);
    } finally { random.mockRestore(); hooks._physicsWorker = null; system.dispose(); }
  });

  it('bounds contact visual allocation during a large reaction and preserves chemistry', () => {
    const system = new ParticleSystem(100);
    system.disableWorker();
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const pairs = Array.from({ length: 24 }, (_, n) => {
        const x = n * 3 + 1;
        return [place(system, 'lava', 'destruct', x, 8), place(system, 'water', 'settled', x, 9)];
      });
      system.update(16, settings, 80, 10);
      expect(pairs.flat().every(p => p.material === 'rock')).toBe(true);
      expect(system.reactionEffects.length).toBe(16);
    } finally { random.mockRestore(); system.dispose(); }
  });

  it('keeps new impact momentum when a previously posted worker result arrives', () => {
    const system = new ParticleSystem(10);
    system.disableWorker();
    const hooks = system as unknown as {
      _physicsWorker: { postMessage: (s: PhysicsWorkerSnapshot) => void } | null;
      _workerResult: PhysicsWorkerResult | null;
      _applyWorkerResults: () => void;
    };
    hooks._physicsWorker = { postMessage: vi.fn() };
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const rock = place(system, 'rock', 'destruct', 4, 11);
      rock.vx = 4;
      system.update(16, settings, 12, 12);
      const sand = place(system, 'sand', 'settled', 5, 11);
      system.update(16, settings, 12, 12);
      const vx = rock.vx;
      expect(vx).toBeLessThan(4);
      expect(sand.state).toBe('destruct');
      hooks._workerResult = {
        x: new Float32Array([10]), y: new Float32Array([11]),
        vx: new Float32Array([99]), vy: new Float32Array([99]),
        materialAndState: new Uint32Array(1), shouldSettle: new Uint8Array(1),
        shouldFade: new Uint8Array(1), shouldSplash: new Uint8Array(1),
      };
      hooks._applyWorkerResults();
      expect(rock.vx).toBe(vx);
      expect(rock.x).toBe(4);
    } finally { random.mockRestore(); hooks._physicsWorker = null; system.dispose(); }
  });

  it('emits distinct animations for freezing and boiling without creating physical pixels', () => {
    const system = new ParticleSystem(10);
    system.disableWorker();
    try {
      const cold = place(system, 'water', 'settled', 3, 11);
      const hot = place(system, 'water', 'settled', 8, 11);
      cold.temperature = -20;
      hot.temperature = 160;
      system.update(50, settings, 12, 12);
      expect(cold.material).toBe('ice');
      expect(hot.material).toBe('gas');
      expect(system.reactionEffects.map(e => e.type)).toEqual(expect.arrayContaining(['frost_crackle', 'vapor_jet']));
      expect(system.activeCount).toBe(2);
    } finally { system.dispose(); }
  });

  it('dislodges loose material on a hard approach without refreshing pile lifetime', () => {
    const system = new ParticleSystem(10);
    system.disableWorker();
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const rock = place(system, 'rock', 'destruct', 4, 11);
      rock.vx = 4;
      const sand = place(system, 'sand', 'settled', 5, 11);
      system.update(16, settings, 12, 12);
      expect(sand.state).toBe('destruct');
      expect(sand.vy).toBeLessThan(0);
      expect(sand.remainingPileMs).toBeLessThan(2000);
      expect(sand.timer).toBeLessThan(2000);
      expect(system.reactionEffects.some(e => e.type === 'dust_scatter')).toBe(true);
      expect(system.activeCount).toBe(2);
    } finally { random.mockRestore(); system.dispose(); }
  });

  it('does not dislodge rigid material or react with presentation-only or invisible particles', () => {
    const system = new ParticleSystem(20);
    system.disableWorker();
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const mover = place(system, 'rock', 'destruct', 4, 11);
      mover.vx = 4;
      const wall = place(system, 'diamond', 'settled', 5, 11);
      const lava = place(system, 'lava', 'sustain', 8, 8);
      const water = place(system, 'water', 'settled', 8, 9);
      const invisible = place(system, 'lava', 'destruct', 9, 8);
      invisible.alpha = 0;
      system.update(16, settings, 12, 12);
      expect(wall.state).toBe('settled');
      expect(lava.material).toBe('lava');
      expect(water.material).toBe('water');
      expect(invisible.material).toBe('lava');
    } finally { random.mockRestore(); system.dispose(); }
  });
});
