import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { ParticleSystem } from '../utils/physicsEngine';
import type { AppSettings } from '../types';

const settings = { ...DEFAULT_SETTINGS, physicsGravity: 0, collisionRepulsion: 0,
  sustainDuration: 60_000, ambientEmissionLevel: 'high' as const };
function setup(material: 'water' | 'wood' | 'magic_blue', paletteSize: 8 | 16 | 32 | 42) {
  const system = new ParticleSystem(20);
  system.disableWorker();
  const s = { ...settings, paletteSize };
  const id = system.spawn(30, 30, 30, 30, '#87aabb', 1, material, 'default', 'square', s);
  return { system, p: system.particles[id], s };
}
function tick(system: ParticleSystem, s: AppSettings, ms = 1000) {
  for (let n = 0; n < ms / 50; n++) system.update(50, s, 90, 90);
}
describe('bounded post-destruction ambient material emission', () => {
  it('never emits for intact emotes, or for the eight-material tier', () => {
    const { system, p, s } = setup('water', 16);
    tick(system, s);
    expect(system.reactionEffects).toHaveLength(0);
    p.state = 'destruct'; p.timer = 6000;
    const tier8 = { ...s, paletteSize: 8 as const };
    // The spawn-time access tier, not the current global setting, should govern a particle.
    p.emissionTier = 8;
    tick(system, tier8);
    expect(system.reactionEffects).toHaveLength(0);
    system.dispose();
  });
  it('gates mist, embers/smoke and magic sparkle by each particle access tier', () => {
    for (const [material, tier, expected] of [
      ['water', 16, 'steam_puff'],
      ['wood', 32, 'smoke_plume'],
      ['magic_blue', 42, 'magic_sparkle'],
    ] as const) {
      const { system, p, s } = setup(material, tier);
      p.state = 'destruct'; p.timer = 6000;
      tick(system, s, 350);
      expect(system.reactionEffects.some(e => e.ambient && e.type === expected), `${material} at ${tier}`).toBe(true);
      expect(system.reactionEffects.every(e => e.ambient && e.particles.length <= 4)).toBe(true);
      system.dispose();
    }
  });
  it('does not grant magical effects to a lower access tier', () => {
    const { system, p, s } = setup('magic_blue', 16);
    p.state = 'destruct'; p.timer = 6000;
    tick(system, { ...s, paletteSize: 42 }, 1000);
    expect(system.reactionEffects.some(e => e.ambient)).toBe(false);
    system.dispose();
  });
  it('off does not emit, regardless of available materials', () => {
    const { system, p, s } = setup('magic_blue', 42);
    p.state = 'destruct'; p.timer = 6000;
    tick(system, { ...s, ambientEmissionLevel: 'off' }, 2000);
    expect(system.reactionEffects).toHaveLength(0);
    system.dispose();
  });
  it('caps ambient effects and never creates new material particles', () => {
    const { system, p, s } = setup('water', 16);
    p.state = 'destruct'; p.timer = 6000;
    const originalCount = system.activeCount;
    tick(system, s, 3000);
    expect(system.reactionEffects.filter(e => e.ambient).length).toBeLessThanOrEqual(8);
    expect(system.activeCount).toBeLessThanOrEqual(originalCount);
    system.dispose();
  });
});
