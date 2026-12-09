import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { ParticleSystem } from '../utils/physicsEngine';

const baseSettings = {
  ...DEFAULT_SETTINGS,
  assemblyDuration: 900,
  sustainDuration: 8600,
};

// Stress the legacy obstacle API against a reserved emote. Production
// placement reservations themselves are not physical obstacles.
describe('reserved emote sustains intact before breaking', () => {
  it.each(['instant', 'converge', 'fall'] as const)('%s assembly does not destruct against its own reservation', (assemblyStyle) => {
    const settings = { ...baseSettings, assemblyStyle };
    const system = new ParticleSystem(16);
    system.disableWorker();
    try {
      const map = {
        width: 2,
        height: 2,
        particles: [
          { localX: 0, localY: 0, color: '#abc', alpha: 1, material: 'sand' as const, variant: 'default' as const },
          { localX: 1, localY: 0, color: '#abc', alpha: 1, material: 'sand' as const, variant: 'default' as const },
          { localX: 0, localY: 1, color: '#abc', alpha: 1, material: 'sand' as const, variant: 'default' as const },
          { localX: 1, localY: 1, color: '#abc', alpha: 1, material: 'sand' as const, variant: 'default' as const },
        ],
      };
      const pos = system.reserveSpawnSpot(2, 2, 9500, 50, 50, 1);
      expect(pos).not.toBeNull();
      system.addObstacle('actual-emote', pos!.x, pos!.y, 2, 2);
      system.spawnFromMaterialMap(pos!.x, pos!.y, map, settings, 'actual-emote');
      expect(system.activeCount).toBe(4);

      // The emote is present and stable throughout its configured hold.
      for (let frame = 0; frame < 180; frame++) {
        system.update(1000 / 60, settings, 50, 50);
      }
      expect(system.activeIndices.every((id) => system.particles[id].state === 'sustain')).toBe(true);
      expect(system.particles[system.activeIndices[0]].timer).toBeGreaterThan(
        assemblyStyle === 'instant' ? 5500 : 6300
      );

      // After assembly + full sustain time the transition is intentional.
      for (let frame = 180; frame < 590; frame++) {
        system.update(1000 / 60, settings, 50, 50);
      }
      expect(system.activeIndices.some((id) => system.particles[id].state !== 'sustain')).toBe(true);
    } finally {
      system.dispose();
    }
  });
});
