import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { ParticleSystem } from '../utils/physicsEngine';
import { getMaterialMotionLifetimeMs } from '../utils/materialMotion';

const settings = {
  ...DEFAULT_SETTINGS,
  physicsGravity: 0.35,
  physicsDrag: 0.96,
  collisionRepulsion: 0,
};

function travelOver(milliseconds: number, updates: number) {
  const system = new ParticleSystem(8);
  system.disableWorker();
  try {
    const id = system.spawn(180, 5, 180, 5, '#eee', 1, 'sand', 'default', 'square', settings);
    const p = system.particles[id];
    p.state = 'destruct';
    p.timer = getMaterialMotionLifetimeMs('sand');
    p.vx = 0;
    p.vy = 0;
    for (let i = 0; i < updates; i++) {
      system.update(milliseconds / updates, settings, 400, 350);
    }
    return { y: p.y, vy: p.vy, state: p.state };
  } finally {
    system.dispose();
  }
}

describe('destruct gravity under slower render cadence', () => {
  it('covers comparable distance in the same elapsed time at 60 Hz and 15 Hz', () => {
    const sixtyHz = travelOver(666.667, 40);
    const fifteenHz = travelOver(666.667, 10);
    expect(sixtyHz.state).toBe('destruct');
    expect(fifteenHz.state).toBe('destruct');
    expect(fifteenHz.y).toBeGreaterThan(sixtyHz.y * 0.75);
    expect(fifteenHz.y).toBeLessThan(sixtyHz.y * 1.25);
  });
});


it('preserves skipped elapsed time while the physics worker is busy', () => {
  const system = new ParticleSystem(8);
  const postMessage = vi.fn();
  const hooks = system as unknown as {
    _physicsWorker: { postMessage: typeof postMessage; terminate: () => void } | null;
    _workerBusy: boolean;
  };
  hooks._physicsWorker = { postMessage, terminate: () => {} };
  try {
    const id = system.spawn(180, 5, 180, 5, '#eee', 1, 'sand', 'default', 'square', settings);
    const p = system.particles[id];
    p.state = 'destruct';
    p.timer = getMaterialMotionLifetimeMs('sand');
    system.update(50, settings, 400, 350);
    system.update(50, settings, 400, 350);
    system.update(50, settings, 400, 350);
    expect(postMessage).toHaveBeenCalledTimes(1);
    hooks._workerBusy = false; // Deliver completed worker response.
    system.update(50, settings, 400, 350);
    expect(postMessage).toHaveBeenCalledTimes(2);
    expect(postMessage.mock.calls[1][0].deltaMs).toBe(100);
  } finally {
    system.dispose();
  }
});
