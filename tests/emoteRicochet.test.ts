import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { ParticleSystem } from '../utils/physicsEngine';
import type { PhysicsWorkerSnapshot, PhysicsWorkerResult } from '../utils/physicsWorker';
import type { ParticleState } from '../types';

const settings = { ...DEFAULT_SETTINGS, assemblyStyle: 'instant' as const, physicsGravity: 0,
  physicsDrag: 1, collisionRepulsion: 0, ambientEmissionLevel: 'off' as const };
function place(system: ParticleSystem, x: number, y: number, state: ParticleState, clusterId: string) {
  const p = system.particles[system.spawn(x, y, x, y, '#aabbcc', 1, 'rock', 'default', 'square', settings)];
  p.state = state;
  p.clusterId = clusterId;
  p.timer = 2000;
  return p;
}

describe('intact emote ricochets', () => {
  it('reflects a fast fragment at the first visible pixel instead of tunneling', () => {
    const system = new ParticleSystem(20);
    system.disableWorker();
    try {
      const fragment = place(system, 2, 5, 'destruct', 'a');
      fragment.vx = 20;
      fragment.vy = 2;
      const body = place(system, 10, 6, 'sustain', 'b');
      system.update(1000 / 60, settings, 40, 20);
      expect(fragment.vx).toBeLessThan(0);
      expect(fragment.vy).toBeGreaterThan(0);
      expect(fragment.x).toBeLessThan(9.5);
      expect(fragment.state).toBe('destruct');
      expect(body.state).toBe('sustain');
      expect([body.x, body.y, body.vx, body.vy]).toEqual([10, 6, 0, 0]);
      expect(system.activeCount).toBe(2);
    } finally { system.dispose(); }
  });

  it.each(['own', 'transparent', 'fading', 'expired'] as const)('passes through %s pixels', kind => {
    const system = new ParticleSystem(20);
    system.disableWorker();
    try {
      const fragment = place(system, 2, 5, 'destruct', 'a');
      fragment.vx = 20;
      const body = place(system, 10, 5, kind === 'fading' ? 'fading' : 'sustain', kind === 'own' ? 'a' : 'b');
      if (kind === 'transparent') body.alpha = 0;
      if (kind === 'expired') body.timer = 1;
      system.update(1000 / 60, settings, 40, 20);
      expect(fragment.x).toBeCloseTo(22);
      expect(fragment.vx).toBeGreaterThan(0);
    } finally { system.dispose(); }
  });

  it('reflects off an assembling foreign pixel at its actual position, not its target', () => {
    const system = new ParticleSystem(20);
    system.disableWorker();
    try {
      const fragment = place(system, 2, 5, 'destruct', 'a');
      fragment.vx = 20;
      const body = place(system, 10, 5, 'assemble', 'b');
      body.tx = 30;
      body.ty = 15;
      system.update(1000 / 60, settings, 40, 20);
      expect(fragment.vx).toBeLessThan(0);
    } finally { system.dispose(); }
  });

  it.each([0, 255])('uses the new animation frame rather than the previous alpha (%s)', alpha => {
    const system = new ParticleSystem(20);
    system.disableWorker();
    try {
      const fragment = place(system, 2, 5, 'destruct', 'a');
      fragment.vx = 20;
      const body = place(system, 10, 5, 'sustain', 'b');
      body.isAnimated = true;
      body.localX = 0;
      body.localY = 0;
      body.alpha = alpha === 0 ? 1 : 0;
      const frames = new Map([['b', { pixels: new Uint8ClampedArray([80, 90, 100, alpha]), w: 1, h: 1, origW: 1, origH: 1 }]]);
      system.update(1000 / 60, settings, 40, 20, frames);
      expect(body.alpha).toBe(alpha === 0 ? 0 : 1);
      if (alpha === 0) expect(fragment.x).toBeCloseTo(22);
      else expect(fragment.vx).toBeLessThan(0);
    } finally { system.dispose(); }
  });

  it('uses the same snapped cell as the renderer for a fractional body position', () => {
    const system = new ParticleSystem(20);
    system.disableWorker();
    try {
      const fragment = place(system, 2, 5, 'destruct', 'a');
      fragment.vx = 20;
      place(system, 10.8, 5.8, 'sustain', 'b');
      system.update(1000 / 60, settings, 40, 20);
      expect(fragment.vx).toBeLessThan(0);
    } finally { system.dispose(); }
  });

  it('does not emit unbounded impact effects during a burst', () => {
    const system = new ParticleSystem(80);
    system.disableWorker();
    try {
      for (let y = 2; y < 22; y++) {
        const fragment = place(system, 2, y, 'destruct', 'a');
        fragment.vx = 20;
        place(system, 10, y, 'sustain', 'b');
      }
      system.update(1000 / 60, settings, 40, 25);
      expect(system.reactionEffects.filter(e => e.type === 'dust_scatter')).toHaveLength(8);
      expect(system.activeCount).toBe(40);
    } finally { system.dispose(); }
  });

  it('allows a fragment already inside an overlapping body to escape', () => {
    const system = new ParticleSystem(20);
    system.disableWorker();
    try {
      const fragment = place(system, 10, 5, 'destruct', 'a');
      fragment.vx = 4;
      place(system, 10, 5, 'sustain', 'b');
      system.update(1000 / 60, settings, 40, 20);
      expect(fragment.x).toBeCloseTo(14);
      expect(fragment.vx).toBeGreaterThan(0);
    } finally { system.dispose(); }
  });

  it('uses the same collision behavior in the real worker handler', async () => {
    vi.resetModules();
    const scope: {onmessage: ((e: {data: PhysicsWorkerSnapshot}) => void) | null; postMessage: (r: PhysicsWorkerResult) => void} = {
      onmessage: null, postMessage: () => {},
    };
    vi.stubGlobal('self', scope);
    const system = new ParticleSystem(20);
    system.disableWorker();
    const hooks = system as unknown as {
      _physicsWorker: {postMessage: (s: PhysicsWorkerSnapshot) => void} | null;
      _workerResult: PhysicsWorkerResult | null;
      _workerBusy: boolean;
      _applyWorkerResults: () => void;
    };
    try {
      await import('../utils/physicsWorker');
      hooks._physicsWorker = {postMessage: snap => scope.onmessage!({data:snap})};
      scope.postMessage = result => { hooks._workerResult = result; hooks._workerBusy = false; };
      const fragment = place(system, 2, 5, 'destruct', 'a');
      fragment.vx = 20;
      fragment.vy = 2;
      const body = place(system, 10, 6, 'sustain', 'b');
      system.update(1000 / 60, settings, 40, 20);
      hooks._applyWorkerResults();
      expect(fragment.vx).toBeLessThan(0);
      expect(fragment.vy).toBeGreaterThan(0);
      expect(fragment.x).toBeLessThan(9.5);
      expect(body.state).toBe('sustain');
      expect(system.activeCount).toBe(2);
    } finally { hooks._physicsWorker = null; system.dispose(); vi.unstubAllGlobals(); }
  });
});
