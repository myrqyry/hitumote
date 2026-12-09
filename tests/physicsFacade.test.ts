import { describe, expect, it, vi } from 'vitest';
import { createPhysicsFacade, createPhysicsRuntime } from '../utils/physicsFacade';
import { ParticleSystem } from '../utils/physicsEngine';
import type { AppSettings } from '../types';
import { createDefaultSettings } from '../utils/settingsSchema';

function mockSystem(overrides: Partial<ParticleSystem> = {}): ParticleSystem {
  return {
    spawnText: vi.fn(),
    applyExplosion: vi.fn(() => true),
    applyVortex: vi.fn(() => true),
    clearActiveParticles: vi.fn(),
    activeCount: 0,
    maxParticles: 1000,
    ...overrides,
  } as unknown as ParticleSystem;
}

describe('createPhysicsFacade', () => {
  const settings = createDefaultSettings() as AppSettings;

  it('owns an independent attachable engine for each overlay runtime', () => {
    const a = createPhysicsRuntime();
    const b = createPhysicsRuntime();
    const first = mockSystem({ activeCount: 7 });
    const second = mockSystem({ activeCount: 12 });
    a.systemRef.current = first;
    expect(a.physics.getActiveCount()).toBe(7);
    expect(b.physics.isReady()).toBe(false);
    a.systemRef.current = second;
    expect(a.physics.getActiveCount()).toBe(12);
    a.systemRef.current = null;
    expect(a.physics.isReady()).toBe(false);
  });

  it('drops a bounded material sample using real simulation particles', () => {
    const system = new ParticleSystem(100);
    const facade = createPhysicsFacade(() => system);
    expect(facade.dropMaterial('water', 0, 0, 4, 3, settings)).toBe(12);
    expect(system.activeCount).toBe(12);
    expect(system.activeIndices.every(i => {
      const p = system.particles[i];
      return p.material === 'water' && p.state === 'destruct' && p.x >= 0 && p.x < 4 && p.y >= 0 && p.y < 3;
    })).toBe(true);
    expect(facade.dropMaterial('water', 1, 1, 4, 3, settings)).toBe(0);
    system.dispose();
  });

  it('returns false and does nothing when system is null', () => {
    const facade = createPhysicsFacade(() => null);
    expect(facade.spawnText('hi', 1, 2, 'magnetic', settings, 'id')).toBe(false);
    expect(facade.applyExplosion(0, 0, 1, settings)).toBe(false);
    expect(facade.applyVortex(0, 0, 1)).toBe(false);
    expect(facade.clear()).toBe(false);
    expect(facade.isReady()).toBe(false);
  });

  it('forwards spawnText / explosion / vortex / clear to the system', () => {
    const system = mockSystem();
    const facade = createPhysicsFacade(() => system);

    expect(facade.isReady()).toBe(true);
    expect(facade.spawnText('hi', 10, 20, 'volatile', settings, 'c1')).toBe(true);
    expect(system.spawnText).toHaveBeenCalledWith('hi', 10, 20, 'volatile', settings, 'c1');

    expect(facade.applyExplosion(1, 2, 3, settings)).toBe(true);
    expect(system.applyExplosion).toHaveBeenCalledWith(1, 2, 3, settings);

    expect(facade.applyVortex(4, 5, 6)).toBe(true);
    expect(system.applyVortex).toHaveBeenCalledWith(4, 5, 6);

    expect(facade.clear()).toBe(true);
    expect(system.clearActiveParticles).toHaveBeenCalled();
  });

  it('reads activeCount and maxParticles from the current system', () => {
    const system = mockSystem({ activeCount: 42, maxParticles: 500 } as Partial<ParticleSystem>);
    const facade = createPhysicsFacade(() => system);
    expect(facade.getActiveCount()).toBe(42);
    expect(facade.getMaxParticles()).toBe(500);
  });

  it('resolves the system on each call (no stale capture)', () => {
    let system: ParticleSystem | null = null;
    const facade = createPhysicsFacade(() => system);
    expect(facade.clear()).toBe(false);

    system = mockSystem();
    expect(facade.clear()).toBe(true);
    expect(system.clearActiveParticles).toHaveBeenCalled();
  });
});
