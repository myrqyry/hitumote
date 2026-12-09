import type { AppSettings, MaterialType } from '../types';
import type { ParticleSystem } from './physicsEngine';

/**
 * Narrow imperative API over ParticleSystem for chat commands / event triggers.
 * Inspired by use-cannon's body `api` pattern (applyForce, etc.) without adopting
 * rigid-body physics — callers never need the full engine surface.
 */
export interface PhysicsFacade {
  isReady: () => boolean;
  getActiveCount: () => number;
  getMaxParticles: () => number;
  spawnText: (
    text: string,
    x: number,
    y: number,
    style: 'magnetic' | 'volatile',
    settings: AppSettings,
    clusterId: string,
  ) => boolean;
  dropMaterial: (material: MaterialType, x: number, y: number, w: number, h: number, settings: AppSettings) => number;
  applyExplosion: (x: number, y: number, force: number, settings: AppSettings) => boolean;
  applyVortex: (x: number, y: number, force: number) => boolean;
  clear: () => boolean;
  hasCluster: (clusterId: string) => boolean;
  destructCluster: (clusterId: string, settings: AppSettings) => boolean;
}

export function createPhysicsFacade(
  getSystem: () => ParticleSystem | null | undefined,
): PhysicsFacade {
  const withSystem = <T>(fn: (system: ParticleSystem) => T, fallback: T): T => {
    const system = getSystem();
    if (!system) return fallback;
    return fn(system);
  };

  return {
    isReady: () => !!getSystem(),
    getActiveCount: () => withSystem((s) => s.activeCount, 0),
    getMaxParticles: () => withSystem((s) => s.maxParticles, 0),
    spawnText: (text, x, y, style, settings, clusterId) =>
      withSystem((s) => {
        s.spawnText(text, x, y, style, settings, clusterId);
        return true;
      }, false),
    dropMaterial: (material, x, y, w, h, settings) =>
      withSystem(s => s.dropMaterial(material, x, y, w, h, settings), 0),
    applyExplosion: (x, y, force, settings) =>
      withSystem((s) => s.applyExplosion(x, y, force, settings), false),
    applyVortex: (x, y, force) =>
      withSystem((s) => s.applyVortex(x, y, force), false),
    hasCluster: (id) => withSystem(s => s.hasCluster(id), false),
    destructCluster: (id, settings) => withSystem(s => s.destructCluster(id, settings), false),
    clear: () =>
      withSystem((s) => {
        s.clearActiveParticles();
        return true;
      }, false),
  };
}

/** One owned imperative runtime per overlay. Creation never reads a React ref;
 * the canvas attaches and detaches its engine through the stable holder.
 */
export function createPhysicsRuntime() {
  const systemRef: { current: ParticleSystem | null } = { current: null };
  return { systemRef, physics: createPhysicsFacade(() => systemRef.current) };
}
