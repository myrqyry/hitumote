import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { ParticleSystem } from '../utils/physicsEngine';
import {
  MAX_MATERIAL_MOTION_LIFETIME_MS,
  getMaterialMotionLifetimeMs,
} from '../utils/materialMotion';

describe('material-driven breakup motion lifetime', () => {
  it('keeps all safety lifetimes well below the removed one-minute user timer', () => {
    expect(MAX_MATERIAL_MOTION_LIFETIME_MS).toBeLessThanOrEqual(8_000);
    for (const material of ['fire', 'gas', 'water', 'sand', 'wood', 'rock'] as const) {
      expect(getMaterialMotionLifetimeMs(material)).toBeGreaterThan(0);
      expect(getMaterialMotionLifetimeMs(material)).toBeLessThanOrEqual(MAX_MATERIAL_MOTION_LIFETIME_MS);
    }
  });

  it('lets flowing liquids move longer than rigid solids while short-lived fire expires fastest', () => {
    expect(getMaterialMotionLifetimeMs('fire')).toBeLessThan(getMaterialMotionLifetimeMs('wood'));
    expect(getMaterialMotionLifetimeMs('wood')).toBeLessThan(getMaterialMotionLifetimeMs('water'));
  });

  it('clamps a stale one-minute destruct timer on the next physics update', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      physicsGravity: 0,
      physicsDrag: 1,
      collisionRepulsion: 0,
    };
    const system = new ParticleSystem(4);
    system.disableWorker();
    const idx = system.spawn(
      8, 8, 8, 8,
      'rgb(120,80,40)', 1,
      'wood', 'default', 'square',
      settings,
    );
    const particle = system.particles[idx];
    particle.state = 'destruct';
    particle.timer = 60_000;

    system.update(16, settings, 64, 64);

    expect(particle.timer).toBeLessThanOrEqual(getMaterialMotionLifetimeMs('wood'));
  });
});
