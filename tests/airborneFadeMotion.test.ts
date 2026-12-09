import { describe, expect, it } from 'vitest';
import { ParticleSystem } from '../utils/physicsEngine';
import { DEFAULT_SETTINGS } from '../constants';
import type { MaterialType } from '../types';

const settings = { ...DEFAULT_SETTINGS, physicsGravity: 0.35, physicsDrag: 0.96,
  fadeDuration: 60_000, collisionRepulsion: 0, velocityCurve: null };

function fadingParticle(material: MaterialType) {
  const system = new ParticleSystem(4);
  system.disableWorker();
  const id = system.spawn(20, 20, 20, 20, '#fff', 1, material, 'default', 'square', settings);
  const p = system.particles[id];
  p.state = 'fading'; p.timer = 60_000; p.vx = 0; p.vy = 0;
  return { system, p };
}

describe('airborne material fade', () => {
  it('continues falling under gravity rather than drifting almost stationary', () => {
    const { system, p } = fadingParticle('wood');
    for (let i = 0; i < 20; i++) system.update(1000 / 60, settings, 100, 500);
    expect(p.y).toBeGreaterThan(55);
    system.dispose();
  });
  it('does not keep isolated pixels visible for a minute even with a legacy long fade setting', () => {
    const { system, p } = fadingParticle('sand');
    for (let i = 0; i < 90; i++) system.update(1000 / 60, settings, 100, 500);
    expect(p.active).toBe(false);
    system.dispose();
  });
  it('does not force gaseous particles to fall downward', () => {
    const { system, p } = fadingParticle('gas');
    for (let i = 0; i < 15; i++) system.update(1000 / 60, settings, 100, 500);
    expect(p.y).toBeLessThan(20);
    system.dispose();
  });
});
