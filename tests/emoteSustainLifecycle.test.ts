import { describe, expect, it, vi } from 'vitest';
import { ParticleSystem } from '../utils/physicsEngine';
import { DEFAULT_SETTINGS } from '../constants';

const settings = {
  ...DEFAULT_SETTINGS,
  assemblyStyle: 'converge' as const,
  assemblyDuration: 100,
  sustainDuration: 2000,
  physicsGravity: 0,
  physicsDrag: 1,
  collisionRepulsion: 0,
};

function spawnEmote(isAnimated: boolean) {
  const system = new ParticleSystem(16);
  system.disableWorker();
  system.spawnFromMaterialMap(12, 12, {
    particles: [{ localX: 0, localY: 0, material: 'rock',
      variant: 'default', color: 'rgb(120,120,120)', alpha: 1 }],
    width: 1, height: 1, isAnimated,
  }, settings, 'animated-emote');
  return { system, particle: system.particles[system.activeIndices[0]] };
}

describe('emote assembly to sustain lifecycle', () => {
  it('does not let fire material ticks fade a pixel while the emote is still assembling', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    const system = new ParticleSystem(16);
    system.disableWorker();
    try {
      system.spawnFromMaterialMap(12, 12, {
        particles: [{
          localX: 0,
          localY: 0,
          material: 'fire',
          variant: 'fire',
          color: 'rgb(255,80,40)',
          alpha: 1,
        }],
        width: 1,
        height: 1,
        isAnimated: true,
      }, settings, 'animated-fire-emote');

      const particle = system.particles[system.activeIndices[0]];
      system.update(16, settings, 100, 100, new Map());

      expect(particle.state).toBe('assemble');
      expect(particle.timer).toBe(84);
    } finally {
      system.dispose();
      random.mockRestore();
    }
  });

  it('does not let thermal phase changes destruct a pixel while the emote is still assembling', () => {
    const thermalSettings = {
      ...settings,
      assemblyDuration: 1000,
    };
    const system = new ParticleSystem(16);
    system.disableWorker();
    try {
      system.spawnFromMaterialMap(12, 12, {
        particles: [{
          localX: 0,
          localY: 0,
          material: 'molten_iron',
          variant: 'default',
          color: 'rgb(255,140,70)',
          alpha: 1,
        }],
        width: 1,
        height: 1,
        isAnimated: true,
      }, thermalSettings, 'animated-molten-emote');

      const particle = system.particles[system.activeIndices[0]];
      for (let elapsed = 0; elapsed < 750; elapsed += 50) {
        system.update(50, thermalSettings, 100, 100, new Map());
      }

      expect(particle.state).toBe('assemble');
      expect(particle.material).toBe('molten_iron');
      expect(particle.timer).toBe(250);
    } finally {
      system.dispose();
    }
  });

  it('keeps sustain particles out of thermal simulation until destruction', () => {
    const instantSettings = {
      ...settings,
      assemblyStyle: 'instant' as const,
      sustainDuration: 2000,
    };
    const system = new ParticleSystem(16);
    system.disableWorker();
    try {
      const heldId = system.spawn(
        10, 10, 10, 10,
        'rgb(180,220,255)', 1,
        'ice', 'default', 'square', instantSettings,
      );
      const hotId = system.spawn(
        11, 10, 11, 10,
        'rgb(255,140,70)', 1,
        'molten_iron', 'default', 'square', instantSettings,
      );
      const held = system.particles[heldId];
      const hot = system.particles[hotId];
      hot.state = 'destruct';
      hot.timer = 2000;

      const heldTemperature = held.temperature;
      system.update(50, instantSettings, 100, 100, new Map());

      expect(held.state).toBe('sustain');
      expect(held.temperature).toBe(heldTemperature);
      expect(held.material).toBe('ice');
    } finally {
      system.dispose();
    }
  });

  it('does not let sustain pixels act as collision bodies before destruction', () => {
    const instantSettings = {
      ...settings,
      assemblyStyle: 'instant' as const,
      sustainDuration: 2000,
    };
    const system = new ParticleSystem(16);
    system.disableWorker();
    try {
      system.spawn(
        10, 10, 10, 10,
        'rgb(120,120,120)', 1,
        'rock', 'default', 'square', instantSettings,
      );
      const moverId = system.spawn(
        9, 10, 9, 10,
        'rgb(200,180,120)', 1,
        'sand', 'default', 'square', instantSettings,
      );
      const mover = system.particles[moverId];
      mover.state = 'destruct';
      mover.timer = 2000;
      mover.vx = 1;
      mover.vy = 0;

      system.update(1000 / 60, instantSettings, 100, 100, new Map());

      expect(mover.x).toBeGreaterThan(9.5);
    } finally {
      system.dispose();
    }
  });

  it('keeps physics velocity dormant through assembly and sustain', () => {
    const { system, particle } = spawnEmote(false);
    try {
      expect(particle.state).toBe('assemble');
      expect(particle.vx).toBe(0);
      expect(particle.vy).toBe(0);

      system.update(100, settings, 100, 100, new Map());

      expect(particle.state).toBe('sustain');
      expect(particle.vx).toBe(0);
      expect(particle.vy).toBe(0);
    } finally {
      system.dispose();
    }
  });

  it('keeps an animated emote assembled for the configured hold even if no frame is ready', () => {
    const { system, particle } = spawnEmote(true);
    const temporarilyMissingFrames = new Map();

    system.update(100, settings, 100, 100, temporarilyMissingFrames);

    expect(particle.state).toBe('sustain');
    expect(particle.timer).toBe(2000);
    expect(particle.x).toBe(particle.tx);
    expect(particle.y).toBe(particle.ty);

    system.update(1000, settings, 100, 100, temporarilyMissingFrames);
    expect(particle.state).toBe('sustain');
    expect(particle.timer).toBe(1000);

    system.update(1000, settings, 100, 100, temporarilyMissingFrames);
    expect(particle.state).toBe('destruct');
  });

  it('holds a static emote through sustain and destructs only after its timer elapses', () => {
    const { system, particle } = spawnEmote(false);
    system.update(100, settings, 100, 100, new Map());
    expect(particle.state).toBe('sustain');
    system.update(1999, settings, 100, 100, new Map());
    expect(particle.state).toBe('sustain');
    system.update(1, settings, 100, 100, new Map());
    expect(particle.state).toBe('destruct');
  });

  it('holds all pixels of a fully assembled emote, without collision-grid breakup', () => {
    const system = new ParticleSystem(128);
    system.disableWorker();
    system.spawnFromMaterialMap(12, 12, {
      particles: Array.from({ length: 25 }, (_, i) => ({
        localX: i % 5, localY: Math.floor(i / 5), material: 'rock' as const,
        variant: 'default' as const, color: 'rgb(120,120,120)', alpha: 1,
      })),
      width: 5, height: 5, isAnimated: true,
    }, settings, 'animated-emote');
    const missingFrames = new Map();
    system.update(100, settings, 100, 100, missingFrames);
    system.update(500, settings, 100, 100, missingFrames);
    expect(system.activeIndices).toHaveLength(25);
    expect(system.activeIndices.every(i => system.particles[i].state === 'sustain')).toBe(true);
  });

  it('does not destruct animated emotes when the entire cluster frame map is temporarily unavailable', () => {
    const { system, particle } = spawnEmote(true);
    system.update(100, settings, 100, 100);
    expect(particle.state).toBe('sustain');
    system.update(250, settings, 100, 100);
    expect(particle.state).toBe('sustain');
  });
});
