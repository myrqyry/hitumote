import { describe, expect, it, vi } from 'vitest';
import type { PhysicsWorkerResult } from '../utils/physicsWorker';
import { DEFAULT_SETTINGS } from '../constants';
import { ParticleSystem } from '../utils/physicsEngine';

const settings = {
  ...DEFAULT_SETTINGS, assemblyStyle: 'instant' as const,
  physicsGravity: 0, physicsDrag: 1, collisionRepulsion: 0,
};
function make(material: 'rock' | 'ice' | 'void' | 'iron' | 'water') {
  const system = new ParticleSystem(10);
  system.disableWorker();
  const idx = system.spawn(16, 16, 16, 16, '#aaaaaa', 1,
    material, 'default', 'square', settings);
  const particle = system.particles[idx];
  particle.state = 'destruct';
  particle.timer = 60000;
  return { system, particle };
}
function simulate(system: ParticleSystem, fps: number, seconds: number) {
  for (let frame = 0; frame < fps * seconds; frame++) {
    system.update(1000 / fps, settings, 64, 64);
  }
}
describe('elapsed-time thermal simulation', () => {
  it.each([30, 60, 120])('cools an isolated particle by the same amount at %i FPS', fps => {
    const { system, particle } = make('rock');
    particle.temperature = 120;
    simulate(system, fps, 1);
    expect(particle.temperature).toBeCloseTo(20 + 100 * (0.995 ** 20), 4);
  });

  it('does not cool before 50ms has elapsed and cools once at 50ms', () => {
    const { system, particle } = make('rock');
    particle.temperature = 120;
    system.update(25, settings, 64, 64);
    expect(particle.temperature).toBe(120);
    system.update(25, settings, 64, 64);
    expect(particle.temperature).toBeCloseTo(119.5, 6);
  });

  it('bounds catch-up after a suspended browser frame without retaining thermal debt', () => {
    const { system, particle } = make('rock');
    particle.temperature = 120;
    system.update(3000, settings, 64, 64);
    expect(particle.temperature).toBeCloseTo(20 + 100 * (0.995 ** 5), 5);
    const cooled = particle.temperature;
    system.update(0, settings, 64, 64);
    expect(particle.temperature).toBe(cooled);
  });

  it('resets partial thermal elapsed time when the particle pool is cleared', () => {
    const { system } = make('rock');
    system.update(25, settings, 64, 64);
    system.clearActiveParticles();
    const nextId = system.spawn(16, 16, 16, 16, '#aaaaaa', 1,
      'rock', 'default', 'square', settings);
    const next = system.particles[nextId];
    next.state = 'destruct';
    next.timer = 60000;
    next.temperature = 120;
    system.update(25, settings, 64, 64);
    expect(next.temperature).toBe(120);
    system.update(25, settings, 64, 64);
    expect(next.temperature).toBeCloseTo(119.5, 5);
  });

  it('warms and melts isolated ice when it crosses its existing temperature threshold', () => {
    const { system, particle } = make('ice');
    particle.temperature = -0.01;
    system.update(50, settings, 64, 64);
    expect(particle.material).toBe('water');
    expect(particle.state).toBe('destruct');
  });

  it('discards a worker response produced for the old material after a phase change', () => {
    const { system, particle } = make('water');
    const hooks = system as unknown as {
      _physicsWorker: { postMessage: (message: unknown) => void } | null;
      _postWorkerSnapshot: (pSize: number, cols: number, rows: number) => void;
      _applyWorkerResults: () => void;
      _workerResult: PhysicsWorkerResult | null;
    };
    hooks._physicsWorker = { postMessage: vi.fn() };
    hooks._postWorkerSnapshot(1, 0, 0);
    particle.temperature = -5;
    system.handlePhaseTransitions(particle, settings);
    expect(particle.material).toBe('ice');
    expect(particle.state).toBe('destruct');
    hooks._workerResult = {
      x: new Float32Array([42]), y: new Float32Array([42]),
      vx: new Float32Array([4]), vy: new Float32Array([4]),
      materialAndState: new Uint32Array([0]),
      shouldSettle: new Uint8Array([0]),
      shouldFade: new Uint8Array([0]),
      shouldSplash: new Uint8Array([0]),
    };
    hooks._applyWorkerResults();
    expect(particle.x).toBe(16);
    expect(particle.y).toBe(16);
  });

  it('does not change the exceptional absolute-zero void material', () => {
    const { system, particle } = make('void');
    simulate(system, 30, 1);
    expect(particle.temperature).toBe(-273);
    expect(particle.material).toBe('void');
  });

  it('transfers heat between adjacent settled particles at both 30 and 60 FPS', () => {
    function run(fps: number) {
      const { system, particle: left } = make('rock');
      const id = system.spawn(17, 63, 17, 63, '#888888', 1,
        'iron', 'default', 'square', settings);
      const right = system.particles[id];
      // Floor-supported grid cells persist across frames. Midair particles
      // would legitimately leave settled state before exchanging heat.
      left.y = 63;
      left.state = 'settled'; right.state = 'settled';
      left.temperature = 180; right.temperature = 20;
      left.timer = 60000; right.timer = 60000;
      simulate(system, fps, 1);
      return { left: left.temperature, right: right.temperature };
    }
    const a = run(30);
    const b = run(60);
    expect(a.left).toBeLessThan(180);
    expect(a.right).toBeGreaterThan(20);
    expect(a.left).toBeCloseTo(b.left, 4);
    expect(a.right).toBeCloseTo(b.right, 4);
  });
});
