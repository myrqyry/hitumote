import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { ParticleSystem } from '../utils/physicsEngine';
import type { MaterialType } from '../types';
import type { PhysicsWorkerSnapshot, PhysicsWorkerResult } from '../utils/physicsWorker';

const settings = { ...DEFAULT_SETTINGS, physicsGravity: 0.35, physicsDrag: 0.96, collisionRepulsion: 0 };

function mainFall(material: MaterialType, frames = 60) {
  const system = new ParticleSystem(4);
  system.disableWorker();
  try {
    const id = system.spawn(100, 10, 100, 10, '#aaa', 1, material, 'default', 'square', settings);
    const p = system.particles[id];
    p.state = 'destruct';
    p.timer = 6000;
    p.vx = 0;
    p.vy = 0;
    for (let i = 0; i < frames; i++) system.update(1000 / 60, settings, 500, 2000);
    return { y: p.y, vy: p.vy, state: p.state };
  } finally { system.dispose(); }
}

describe('unobstructed material free fall', () => {
  it('rigid rock and diamond are not slowed by internal viscosity', () => {
    const sand = mainFall('sand');
    for (const material of ['rock', 'diamond'] as const) {
      const solid = mainFall(material);
      expect(solid.state).toBe('destruct');
      expect(solid.y).toBeGreaterThan(sand.y * 0.95);
      expect(solid.y).toBeLessThan(sand.y * 1.05);
    }
  });
  it('honey falls freely despite resisting horizontal flow when supported', () => {
    const water = mainFall('water');
    const honey = mainFall('honey');
    expect(honey.y).toBeGreaterThan(water.y * 0.9);
  });
});

async function workerFall(viscosity: number, density = 5) {
  let result: PhysicsWorkerResult | null = null;
  const scope: { onmessage: ((event: { data: PhysicsWorkerSnapshot }) => void) | null;
    postMessage: (r: PhysicsWorkerResult) => void } = {
    onmessage: null,
    postMessage(r) { result = r; },
  };
  vi.stubGlobal('self', scope);
  try {
    vi.resetModules();
    await import('../utils/physicsWorker');
    let x = new Float32Array([100]); let y = new Float32Array([10]);
    let vx = new Float32Array([0]); let vy = new Float32Array([0]);
    for (let i = 0; i < 60; i++) {
      const snap: PhysicsWorkerSnapshot = {
        x, y, vx, vy,
        density: new Float32Array([density]), viscosity: new Float32Array([viscosity]),
        surfaceTension: new Float32Array([0]), temperature: new Float32Array([20]),
        isFire: new Uint8Array([0]), materialAndState: new Uint32Array([2]),
        gravity: 0.35, drag: 0.96, deltaMs: 1000 / 60, collisionRepulsion: 0,
        pSize: 1, width: 500, height: 2000, cols: 500, rows: 2000,
        grid: new Int32Array(500 * 2000).fill(-1),
      };
      if (!scope.onmessage) throw new Error('worker handler missing');
      scope.onmessage({ data: snap });
      if (!result) throw new Error('worker result missing');
      const r: PhysicsWorkerResult = result;
      x = r.x; y = r.y; vx = r.vx; vy = r.vy; result = null;
    }
    return y[0];
  } finally { vi.unstubAllGlobals(); }
}

describe('worker material free fall', () => {
  it('does not turn rock viscosity into an air-brake', async () => {
    const normal = await workerFall(10_000);
    const rigid = await workerFall(100_000);
    expect(rigid).toBeGreaterThan(normal * 0.95);
    expect(rigid).toBeLessThan(normal * 1.05);
  });
});
