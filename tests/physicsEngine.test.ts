import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ParticleSystem } from '../utils/physicsEngine';
import { DEFAULT_SETTINGS } from '../constants';
import { AppSettings } from '../types';
import type { PhysicsWorkerResult, PhysicsWorkerSnapshot } from '../utils/physicsWorker';
import { clearCustomReactionRules, registerReactionRule } from '../utils/reactionEngine';

const mockSettings: AppSettings = {
  twitchChannel: 'test',
  kickChannel: '',
  enableTwitch: true,
  enableKick: false,
  r3fPreferWebGPU: false,
  emoteHeight: 0,
  screenPixelScale: 4,
  physicsGravity: 1,
  physicsDrag: 0.99,
  sustainDuration: 2000,
  pileDuration: 0,
  fadeDuration: 0,
  maxParticles: 100,
  transparencyThreshold: 10,
  destructForce: 5,
  animationSpeed: 1,
  collisionRepulsion: 0.35,
  particleShape: 'square',
  trailLength: 0,
  destructStyle: 'shatter',
  assemblyStyle: 'instant',
  assemblyDuration: 1000,
  paletteSize: 42,
  canvasWidth: 800,
  canvasHeight: 600,
  maxDuplicateEmotes: 2,
  maxTotalDuplicateEmotes: 10,
  duplicateChargeEnabled: true,
  previewMode: false,
  showFPS: false,
  textCommandEnabled: true,
  textMagneticForce: 0.8,
  textVolatileMaterial: 'nitro',
  theme: 'vanilla',
  ditheringMethod: 'none',
  advancedMaterialDetection: false,
  safeEmoteMode: false,
  fadeSizeCurve: null,
  fadeOpacityCurve: null,
  velocityCurve: null,
  ambientEmissionLevel: 'off',
  bloomIntensity: 0.3,
  effectIntensity: 1.0,
  effectLifetime: 1.0,
  customEmotes: [],
  eventTriggers: [],
    settingsVersion: 18
};

describe('Declarative Reactions & State Transitions', () => {
    let system: ParticleSystem;

    beforeEach(() => {
        system = new ParticleSystem(100);
        clearCustomReactionRules();
    });

    it('should melt ice to water when hot', () => {
        const id = system.spawn(100, 100, 100, 100, '#ffffff', 1, 'ice', 'default', 'square', mockSettings);
        const p = system.particles[id];
        p.temperature = 10; // hot enough to melt
        
        system.handlePhaseTransitions(p, mockSettings);
        
        expect(p.material).toBe('water');
        expect(p.state).toBe('destruct');
    });

    it('should freeze water to ice when cold', () => {
        const id = system.spawn(100, 100, 100, 100, '#0000ff', 1, 'water', 'water', 'square', mockSettings);
        const p = system.particles[id];
        p.temperature = -5; // cold enough to freeze
        
        system.handlePhaseTransitions(p, mockSettings);
        
        expect(p.material).toBe('ice');
    });

    it('should perform declarative reactions (water + lava -> rock)', () => {
        const id1 = system.spawn(100, 100, 100, 100, '#0000ff', 1, 'water', 'water', 'square', mockSettings);
        const id2 = system.spawn(104, 100, 104, 100, '#ff0000', 1, 'lava', 'default', 'square', mockSettings);
        
        const p1 = system.particles[id1];
        const p2 = system.particles[id2];
        
        system.applyReaction(p1, p2, mockSettings);
        
        expect(p1.material).toBe('rock');
        expect(p2.material).toBe('rock');
    });

    it('should perform acid dissolution', () => {
        const id1 = system.spawn(100, 100, 100, 100, '#00ff00', 1, 'acid', 'default', 'square', mockSettings);
        const id2 = system.spawn(104, 100, 104, 100, '#ffffff', 1, 'wood', 'default', 'square', mockSettings);
        
        const p1 = system.particles[id1];
        const p2 = system.particles[id2];
        
        const initialHealth = p2.health;
        system.applyReaction(p1, p2, mockSettings);
        
        // Wood health should decrease
        expect(p2.health).toBeLessThan(initialHealth);
    });

    it('should not dissolve non-reactive targets', () => {
        const id1 = system.spawn(100, 100, 100, 100, '#00ff00', 1, 'acid', 'default', 'square', mockSettings);
        const id2 = system.spawn(104, 100, 104, 100, '#777777', 1, 'rock', 'default', 'square', mockSettings);

        const p1 = system.particles[id1];
        const p2 = system.particles[id2];
        const initialHealth = p2.health;

        system.applyReaction(p1, p2, mockSettings);

        expect(p2.health).toBe(initialHealth);
        expect(p2.material).toBe('rock');
    });

    it('should allow custom reaction rule registration', () => {
        registerReactionRule({
            id: 'test-water-to-holy',
            matches: ({ m1, m2 }) => m1 === 'water' && m2 === 'water',
            execute: ({ p1, setMaterial }) => {
                setMaterial(p1, 'holy');
            },
        });

        const id1 = system.spawn(100, 100, 100, 100, '#00aaff', 1, 'water', 'water', 'square', mockSettings);
        const id2 = system.spawn(104, 100, 104, 100, '#00aaff', 1, 'water', 'water', 'square', mockSettings);

        const p1 = system.particles[id1];
        const p2 = system.particles[id2];
        system.applyReaction(p1, p2, mockSettings);

        expect(p1.material).toBe('holy');
    });

    it('applies explosion effects through the particle system API', () => {
        const id = system.spawn(120, 100, 120, 100, '#ffffff', 1, 'sand', 'default', 'square', mockSettings);
        const p = system.particles[id];

        const effectSettings = {
            ...mockSettings,
            effectIntensity: 2,
            effectLifetime: 2,
        };
        system.applyExplosion(100, 100, 1, effectSettings);

        expect(system.reactionEffects).toEqual([
            expect.objectContaining({
                type: 'explosion_flash',
                x: 100,
                y: 100,
                color: '#ffffff',
                lifetime: 1000,
                scale: 3,
                particles: [
                    expect.objectContaining({ alpha: 1, size: 20, color: '#ffffff' }),
                    expect.objectContaining({ alpha: 1, size: 20, color: '#ffffff' }),
                ],
            }),
        ]);
        expect(p.vx).toBeGreaterThan(0);
        expect(p.state).toBe('destruct');
    });

    it('applies vortex effects through the particle system API', () => {
        const id = system.spawn(50, 100, 50, 100, '#ffffff', 1, 'sand', 'default', 'square', mockSettings);
        const p = system.particles[id];

        system.applyVortex(100, 100, 1.5);

        expect(p.vx).toBeGreaterThan(0);
        expect(p.vy).toBe(0);
        expect(p.state).toBe('destruct');
    });

    it('gives charged duplicate spawns a visible bloom signal', () => {
        const chargedSettings = {
            ...mockSettings,
            duplicateChargeEnabled: true,
            sustainDuration: DEFAULT_SETTINGS.sustainDuration * 1.2,
            effectIntensity: 2,
            effectLifetime: 2,
        };
        system.spawnFromMaterialMap(10, 10, {
            width: 1,
            height: 1,
            isAnimated: false,
            particles: [{
                localX: 0,
                localY: 0,
                color: '#888888',
                alpha: 1,
                material: 'rock',
                variant: 'default',
            }],
        }, chargedSettings, 'charged');

        const particle = system.particles[system.activeIndices[0]];
        expect(particle.bloom).toBeGreaterThan(0);
        const glow = system.reactionEffects.find((effect) => effect.type === 'glow_pulse');
        expect(glow).toBeDefined();
        expect(glow?.particles).toHaveLength(2);
        expect(glow?.lifetime).toBe(600);
    });

    it('clears active particles through the particle system API', () => {
        const id1 = system.spawn(100, 100, 100, 100, '#ffffff', 1, 'sand', 'default', 'square', mockSettings);
        const id2 = system.spawn(120, 100, 120, 100, '#ffffff', 1, 'sand', 'default', 'square', mockSettings);

        system.addObstacle('cluster', 10, 10, 20, 20);
        system.spawnedAreas.push({ x: 10, y: 10, w: 20, h: 20, timestamp: Date.now(), reservationTime: 1000 });
        system.textMagnets.push({ x: 10, y: 10, clusterId: 'cluster', startTime: Date.now() });
        system.spawnEffect('embers', 10, 10);

        expect(system.activeCount).toBe(2);
        expect(system.reactionEffects).toHaveLength(1);

        system.clearActiveParticles();

        expect(system.particles[id1].active).toBe(false);
        expect(system.particles[id2].active).toBe(false);
        expect(system.activeCount).toBe(0);
        expect(system.activeIndices).toHaveLength(0);
        expect(system.obstacles).toHaveLength(0);
        expect(system.spawnedAreas).toHaveLength(0);
        expect(system.textMagnets).toHaveLength(0);
        expect(system.reactionEffects).toHaveLength(0);
    });

    it('removes killed particles from active indices without rebuilding the pool', () => {
        const first = system.spawn(100, 100, 100, 100, '#ffffff', 1, 'sand', 'default', 'square', mockSettings);
        const second = system.spawn(120, 100, 120, 100, '#ffffff', 1, 'sand', 'default', 'square', mockSettings);

        system.kill(first);

        expect(system.activeIndices).toEqual([second]);
        expect(system.activeCount).toBe(1);
    });

    it('rejects spawn footprints larger than the canvas', () => {
        expect(system.reserveSpawnSpot(201, 20, 1000, 200, 200, 4)).toBeNull();
        expect(system.spawnedAreas).toHaveLength(0);
    });
});

describe('ParticleSystem update() integration', () => {
  it('increments frameCount on every update', () => {
    const system = new ParticleSystem(50);
    const initial = system.frameCount;
    system.update(16, mockSettings, 200, 200);
    system.update(16, mockSettings, 200, 200);
    expect(system.frameCount).toBe(initial + 2);
  });

  it('moves a free particle under gravity', () => {
    const system = new ParticleSystem(10);
    const id = system.spawn(100, 50, 100, 50, '#ffffff', 1, 'sand', 'default', 'square', {
      ...mockSettings,
      assemblyStyle: 'instant',
      sustainDuration: 60000,
    });
    system.disableWorker();
    const p = system.particles[id];
    p.state = 'destruct'; p.timer = 10000;
    const startY = p.y;
    system.update(1000 / 60, { ...mockSettings, physicsDrag: 1 }, 200, 200);
    expect(p.state).toBe('destruct');
    expect(p.y).toBeCloseTo(startY + 1);
    expect(p.vy).toBeCloseTo(1);
    system.dispose();
  });

  it('keeps animated frame colors aligned with static particle colors', () => {
    const system = new ParticleSystem(2);
    const id = system.spawn(40, 40, 40, 40, 'rgb(50,50,50)', 1, 'sand', 'default', 'square', {
      ...mockSettings,
      assemblyStyle: 'instant',
      physicsGravity: 0,
      sustainDuration: 60000,
    });
    const particle = system.particles[id];
    particle.state = 'sustain';
    particle.timer = 1000;
    particle.clusterId = 'animated';
    particle.localX = 0;
    particle.localY = 0;
    particle.isAnimated = true;

    system.update(16, mockSettings, 200, 200, new Map([
      ['animated', {
        // getImageData exposes straight RGB, even at partial alpha.
        pixels: new Uint8ClampedArray([12, 34, 56, 128]),
        w: 1,
        h: 1,
        origW: 1,
        origH: 1,
      }],
    ]));

    expect(particle.color).toBe('rgb(12,34,56)');
  });

  it('settles a stationary sand particle when it reaches the floor', () => {
    const system = new ParticleSystem(10);
    system.disableWorker();
    const settings = { ...mockSettings, physicsGravity: 0.35, physicsDrag: 0.96, pileDuration: 5000, fadeDuration: 1000 };
    const id = system.spawn(100, 190, 100, 190, '#ffffff', 1, 'sand', 'default', 'square', settings);
    const p = system.particles[id];
    p.state = 'destruct'; p.timer = 10000;
    for (let frame = 0; frame < 180 && p.state === 'destruct'; frame++) {
      system.update(1000 / 60, settings, 200, 200);
    }
    expect(p.state).toBe('settled');
    expect(p.y).toBe(199);
    expect(p.vx).toBe(0);
    expect(p.vy).toBe(0);
    system.dispose();
  });

  it('fades settled particles when their timer expires even if they move on that frame', () => {
    const system = new ParticleSystem(10);
    const belowId = system.spawn(100, 24, 100, 24, '#ffffff', 1, 'sand', 'default', 'square', mockSettings);
    const id = system.spawn(100, 20, 100, 20, '#00aaff', 1, 'water', 'water', 'square', mockSettings);

    const below = system.particles[belowId];
    below.state = 'settled';
    below.timer = 1000;

    const p = system.particles[id];
    p.state = 'settled';
    p.timer = 0;

    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0);
    system.update(16, mockSettings, 200, 200);
    randomSpy.mockRestore();

    expect(p.state).toBe('fading');
  });

  it('allows settled water to spread horizontally along the floor without leaving the grid', () => {
    const system = new ParticleSystem(10);
    const settings = { ...mockSettings, pileDuration: 60000 };
    const id = system.spawn(5, 9, 5, 9, '#00aaff', 1, 'water', 'water', 'square', settings);
    const particle = system.particles[id];
    particle.state = 'settled';
    particle.timer = 60000;
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      system.update(17, settings, 10, 10);
      expect(particle.y).toBe(9);
      expect(particle.x).not.toBe(5);
      expect(particle.x).toBeGreaterThanOrEqual(0);
      expect(particle.x).toBeLessThan(10);
    } finally { randomSpy.mockRestore(); }
  });

  it('keeps a settled sand pile still when every particle has support', () => {
    const system = new ParticleSystem(20);
    const settings = { ...mockSettings, pileDuration: 60000 };
    const ids = [
      [0, 9], [1, 9], [2, 9], [3, 9], [4, 9],
      [1, 8], [2, 8], [3, 8],
    ].map(([x, y]) => system.spawn(x, y, x, y, '#ffffff', 1, 'sand', 'default', 'square', settings));

    for (const id of ids) {
      const particle = system.particles[id];
      particle.state = 'settled';
      particle.timer = settings.pileDuration;
    }

    const positions = ids.map((id) => [system.particles[id].x, system.particles[id].y]);
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0);
    system.update(16, settings, 10, 10);
    randomSpy.mockRestore();

    expect(ids.map((id) => [system.particles[id].x, system.particles[id].y])).toEqual(positions);
  });

  it('reinitializes the spatial grid when the canvas is resized', () => {
    const system = new ParticleSystem(20);
    const settings = { ...mockSettings, pileDuration: 60000 };
    const ids = [
      [0, 9], [1, 9], [2, 9], [3, 9], [4, 9],
      [1, 8], [2, 8], [3, 8],
    ].map(([x, y]) => system.spawn(x, y, x, y, '#ffffff', 1, 'sand', 'default', 'square', settings));

    for (const id of ids) {
      const particle = system.particles[id];
      particle.state = 'settled';
      particle.timer = settings.pileDuration;
    }

    system.update(16, settings, 10, 10);
    const positions = ids.map((id) => [system.particles[id].x, system.particles[id].y]);
    system.update(16, settings, 12, 10);

    expect(ids.map((id) => [system.particles[id].x, system.particles[id].y])).toEqual(positions);
  });

  it('moves crowded duplicate settled particles onto an available supported cell', () => {
    const system = new ParticleSystem(10);
    const settings = { ...mockSettings, pileDuration: 60000 };
    const floorId = system.spawn(2, 9, 2, 9, '#ffffff', 1, 'sand', 'default', 'square', settings);
    const firstId = system.spawn(2, 8, 2, 8, '#ffffff', 1, 'sand', 'default', 'square', settings);
    const duplicateId = system.spawn(2, 8, 2, 8, '#ffffff', 1, 'sand', 'default', 'square', settings);

    for (const id of [floorId, firstId, duplicateId]) {
      const particle = system.particles[id];
      particle.state = 'settled';
      particle.timer = settings.pileDuration;
    }

    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(1);
    system.update(16, settings, 10, 10);
    randomSpy.mockRestore();

    expect(system.particles[floorId].state).toBe('settled');
    expect(system.particles[firstId].state).toBe('settled');
    expect(system.particles[duplicateId].state).toBe('settled');
    expect(system.particles[duplicateId].gridCellX).toBe(2);
    expect(system.particles[duplicateId].gridCellY).toBe(7);
    expect(system.particles[duplicateId].timer).toBe(settings.pileDuration);
    const occupied = [floorId, firstId, duplicateId].map(id => {
      const p = system.particles[id];
      return String(p.gridCellX) + ',' + String(p.gridCellY);
    });
    expect(new Set(occupied).size).toBe(3);
  });

  it('recycles trail array in place (does not allocate a new array each frame)', () => {
    const system = new ParticleSystem(20);
    const id = system.spawn(100, 100, 100, 100, '#ffffff', 1, 'sand', 'default', 'square', mockSettings);
    const p = system.particles[id];
    const trailRef = p.trail;
    // Force a settled state and run several updates
    p.state = 'settled';
    p.trail.push({ x: 0, y: 0 });
    system.update(16, mockSettings, 200, 200);
    system.update(16, mockSettings, 200, 200);
    // After the cellular automata branch runs, the array should be cleared in place,
    // not replaced. The reference should be preserved.
    expect(p.trail).toBe(trailRef);
    expect(p.trail.length).toBe(0);
  });

  it('clears expired text magnets in place (does not allocate per frame)', () => {
    const system = new ParticleSystem(20);
    // Add an old magnet that has expired
    system.textMagnets.push({ x: 0, y: 0, clusterId: 'old', startTime: 0 });
    const magnetsRef = system.textMagnets;
    system.update(16, { ...mockSettings, sustainDuration: 100 }, 200, 200);
    // The expired magnet is removed but the array reference is preserved.
    expect(system.textMagnets).toBe(magnetsRef);
    expect(system.textMagnets.length).toBe(0);
  });
});

describe('ParticleSystem color shift', () => {
  it('applies color shift to active particles with colorShift metadata', () => {
    const system = new ParticleSystem(5);
    const id = system.spawn(50, 50, 50, 50, 'rgb(100,150,200)', 1, 'lava', 'default', 'square', {
      ...mockSettings,
      assemblyStyle: 'instant',
    });
    const p = system.particles[id];
    p.colorShift = { frequency: 1, amplitude: 50, offset: 0 };
    p.state = 'destruct';

    const originalColor = p.color;
    system.update(16, mockSettings, 200, 200);
    // Color should be re-emitted as rgb(...) with shifted values.
    expect(p.color).toMatch(/^rgb\(\d+,\d+,\d+\)$/);
    // The original color string is gone (replaced with the shifted rgb).
    expect(p.color).not.toBe(originalColor);
  });

  it('does not shift color for particles in assemble or sustain state', () => {
    const system = new ParticleSystem(5);
    const id = system.spawn(50, 50, 50, 50, 'rgb(100,150,200)', 1, 'lava', 'default', 'square', mockSettings);
    const p = system.particles[id];
    p.colorShift = { frequency: 1, amplitude: 50, offset: 0 };
    p.state = 'sustain';
    const before = p.color;
    system.update(16, mockSettings, 200, 200);
    expect(p.color).toBe(before);
  });
});

describe('ParticleSystem worker slot generations', () => {
  type WorkerHooks = {
    _physicsWorker: { postMessage: (msg: unknown) => void } | null;
    _workerResult: PhysicsWorkerResult | null;
    _workerBusy: boolean;
    _workerIndexMap: Int32Array | null;
    _workerGenerationMap: Int32Array | null;
    _slotGenerations: Int32Array;
    _postWorkerSnapshot: (pSize: number, cCols: number, cRows: number) => void;
    _applyWorkerResults: () => void;
  };

  function makeResult(n: number, x: number[], y: number[], vx: number[], vy: number[]): PhysicsWorkerResult {
    return {
      x: new Float32Array(x),
      y: new Float32Array(y),
      vx: new Float32Array(vx),
      vy: new Float32Array(vy),
      materialAndState: new Uint32Array(n),
      shouldSettle: new Uint8Array(n),
      shouldFade: new Uint8Array(n),
      shouldSplash: new Uint8Array(n),
    };
  }

  it('discards a stale worker result after the slot is reused by a new particle', () => {
    const system = new ParticleSystem(10);
    const hooks = system as unknown as WorkerHooks;
    hooks._physicsWorker = { postMessage: vi.fn() };

    const firstIdx = system.spawn(100, 100, 100, 100, '#ffffff', 1, 'sand', 'default', 'square', mockSettings);
    system.particles[firstIdx].state = 'destruct';
    system.particles[firstIdx].x = 10;
    system.particles[firstIdx].y = 20;

    hooks._postWorkerSnapshot(1, 0, 0);
    expect(hooks._workerIndexMap![0]).toBe(firstIdx);
    const postedGeneration = hooks._workerGenerationMap![0];

    system.kill(firstIdx);
    const secondIdx = system.spawn(200, 200, 200, 200, '#000000', 1, 'water', 'water', 'square', mockSettings);
    expect(secondIdx).toBe(firstIdx);

    const newP = system.particles[secondIdx];
    newP.x = 123;
    newP.y = 456;
    newP.vx = 7;
    newP.vy = 8;

    hooks._workerResult = makeResult(1, [999], [999], [999], [999]);
    hooks._applyWorkerResults();

    expect(postedGeneration).toBeLessThan(hooks._slotGenerations[secondIdx]);
    expect(newP.x).toBe(123);
    expect(newP.y).toBe(456);
    expect(newP.vx).toBe(7);
    expect(newP.vy).toBe(8);
  });

  it('applies an in-flight worker result when the slot generation is unchanged', () => {
    const system = new ParticleSystem(10);
    const hooks = system as unknown as WorkerHooks;
    hooks._physicsWorker = { postMessage: vi.fn() };

    const idx = system.spawn(100, 100, 100, 100, '#ffffff', 1, 'sand', 'default', 'square', mockSettings);
    system.particles[idx].state = 'destruct';
    system.particles[idx].x = 10;
    system.particles[idx].y = 20;

    hooks._postWorkerSnapshot(1, 0, 0);
    hooks._workerResult = makeResult(1, [30], [40], [5], [6]);
    hooks._applyWorkerResults();

    const p = system.particles[idx];
    expect(p.x).toBe(30);
    expect(p.y).toBe(40);
    expect(p.vx).toBe(5);
    expect(p.vy).toBe(6);
  });

  it('reuses returned worker buffers after applying results, even when the particle count changes', () => {
    const system = new ParticleSystem(10);
    const postMessage = vi.fn();
    const hooks = system as unknown as WorkerHooks;
    hooks._physicsWorker = { postMessage };
    const first = system.spawn(2, 2, 2, 2, '#fff', 1, 'sand', 'default', 'square', mockSettings);
    const second = system.spawn(3, 2, 3, 2, '#fff', 1, 'sand', 'default', 'square', mockSettings);
    system.particles[first].state = 'destruct';
    system.particles[second].state = 'destruct';
    system.addObstacle('shelf', 0, 8, 10, 1);
    system.update(16, mockSettings, 10, 10);
    const sent = postMessage.mock.calls[0][0] as PhysicsWorkerSnapshot;
    const initialMap = hooks._workerIndexMap!.buffer;
    const initialGenerationMap = hooks._workerGenerationMap!.buffer;
    const result = {
      ...makeResult(2, [2,3], [2,2], [0,0], [0,0]),
      x: sent.x, y: sent.y, vx: sent.vx, vy: sent.vy, materialAndState: sent.materialAndState,
      shouldSettle: sent.shouldSettle!, shouldFade: sent.shouldFade!, shouldSplash: sent.shouldSplash!,
      recycled: { density: sent.density, viscosity: sent.viscosity, surfaceTension: sent.surfaceTension,
        temperature: sent.temperature, isFire: sent.isFire, grid: sent.grid },
    };
    hooks._workerResult = result;
    hooks._workerBusy = false;
    hooks._applyWorkerResults();
    system.kill(second);
    system.update(16, mockSettings, 10, 10);
    const next = postMessage.mock.calls[1][0] as PhysicsWorkerSnapshot;
    expect(next.x.length).toBe(1);
    expect(next.x.buffer).toBe(result.x.buffer);
    expect(next.density.buffer).toBe(result.recycled.density.buffer);
    expect(next.grid.buffer).toBe(result.recycled.grid.buffer);
    expect(next.shouldSettle?.buffer).toBe(result.shouldSettle.buffer);
    expect(hooks._workerIndexMap!.buffer).toBe(initialMap);
    expect(hooks._workerGenerationMap!.buffer).toBe(initialGenerationMap);
  });

  it('sends implicit empty occupancy when no material colliders exist', () => {
    const system = new ParticleSystem(10);
    const postMessage = vi.fn();
    const hooks = system as unknown as WorkerHooks;
    hooks._physicsWorker = { postMessage };

    const idx = system.spawn(2, 2, 2, 2, '#ffffff', 1, 'sand', 'default', 'square', mockSettings);
    system.particles[idx].state = 'destruct';

    system.update(16, mockSettings, 4, 4);

    const snapshot = postMessage.mock.calls[0][0] as PhysicsWorkerSnapshot;
    expect(snapshot.hasMaterialColliders).toBe(false);
    expect(snapshot.grid.length).toBe(0);
    expect(snapshot.cols * snapshot.rows).toBe(16);
  });

  it('sends and reclaims real material grid storage across occupied and empty frames', () => {
    const system = new ParticleSystem(10);
    const postMessage = vi.fn();
    const hooks = system as unknown as WorkerHooks;
    hooks._physicsWorker = { postMessage };
    const mover = system.spawn(2, 2, 2, 2, '#fff', 1, 'rock', 'default', 'square', mockSettings);
    system.particles[mover].state = 'destruct';
    system.particles[mover].timer = 2000;
    system.addObstacle('wall', 5, 0, 1, 10);
    const tick=()=>{
      system.update(16,mockSettings,10,10);
      const sent=postMessage.mock.calls.at(-1)![0] as PhysicsWorkerSnapshot;
      hooks._workerResult={
        ...makeResult(1,[2],[2],[0],[0]),
        x:sent.x,y:sent.y,vx:sent.vx,vy:sent.vy,materialAndState:sent.materialAndState,
        shouldSettle:sent.shouldSettle!,shouldFade:sent.shouldFade!,shouldSplash:sent.shouldSplash!,
        recycled:{density:sent.density,viscosity:sent.viscosity,surfaceTension:sent.surfaceTension,temperature:sent.temperature,isFire:sent.isFire,grid:sent.grid},
      };
      hooks._workerBusy=false;
      hooks._applyWorkerResults();
      return sent;
    };
    const occupied=tick();
    expect(occupied.grid[5]).toBe(-5);
    expect(occupied.hasMaterialColliders).toBe(true);
    system.removeObstacle('wall');
    const empty=tick();
    expect(empty.hasMaterialColliders).toBe(false);
    expect(empty.grid.length).toBe(0);
    system.addObstacle('wall2',6,0,1,10);
    const occupiedAgain=tick();
    expect(occupiedAgain.grid.buffer).toBe(occupied.grid.buffer);
    expect(occupiedAgain.grid[5]).toBe(-1);
    expect(occupiedAgain.grid[6]).toBe(-5);
  });

  it('uses the shared powder classification for dense low-viscosity materials', () => {
    const system = new ParticleSystem(10);
    const lavaId = system.spawn(2, 2, 2, 2, '#ff6600', 1, 'lava', 'default', 'square', mockSettings);
    const waterId = system.spawn(3, 2, 3, 2, '#0066ff', 1, 'water', 'water', 'square', mockSettings);
    const hooks = system as unknown as {
      isPowder: (particle: (typeof system.particles)[number]) => boolean;
    };

    expect(hooks.isPowder(system.particles[lavaId])).toBe(true);
    expect(hooks.isPowder(system.particles[waterId])).toBe(false);
  });
});

describe('Particle settling', () => {
  it('keeps a settled particle supported by another settled particle', () => {
    const system = new ParticleSystem(4);
    system.disableWorker();

    const bottom = system.spawn(5, 9, 5, 9, '#fff', 1, 'sand', 'default', 'square', mockSettings);
    const top = system.spawn(5, 8, 5, 8, '#fff', 1, 'sand', 'default', 'square', mockSettings);

    system.particles[bottom].state = 'settled';
    system.particles[bottom].timer = 1000;
    system.particles[top].state = 'settled';
    system.particles[top].timer = 1000;

    system.update(16, mockSettings, 10, 10);
    system.update(16, mockSettings, 10, 10);

    expect(system.particles[top].state).toBe('settled');
    expect(system.particles[bottom].state).toBe('settled');
  });
});

describe('ParticleSystem dispose()', () => {
  type DisposeHooks = {
    _physicsWorker: { postMessage: (msg: unknown) => void; terminate: () => void } | null;
    _workerIndexMap: Int32Array | null;
    _workerGenerationMap: Int32Array | null;
  };

  it('terminates the physics worker and clears worker state', () => {
    const system = new ParticleSystem(10);
    const hooks = system as unknown as DisposeHooks;
    const terminate = vi.fn();
    hooks._physicsWorker = { postMessage: vi.fn(), terminate };
    hooks._workerIndexMap = new Int32Array(4);
    hooks._workerGenerationMap = new Int32Array(4);

    system.dispose();

    expect(terminate).toHaveBeenCalledTimes(1);
    expect(hooks._physicsWorker).toBeNull();
    expect(hooks._workerIndexMap).toBeNull();
    expect(hooks._workerGenerationMap).toBeNull();
  });

  it('is idempotent across a double call', () => {
    const system = new ParticleSystem(10);
    const hooks = system as unknown as DisposeHooks;
    const terminate = vi.fn();
    hooks._physicsWorker = { postMessage: vi.fn(), terminate };

    system.dispose();
    system.dispose();

    expect(terminate).toHaveBeenCalledTimes(1);
    expect(hooks._physicsWorker).toBeNull();
  });

  it('is safe after the worker already errored out (worker null)', () => {
    const system = new ParticleSystem(10);
    const hooks = system as unknown as DisposeHooks;
    hooks._physicsWorker = null;
    hooks._workerIndexMap = new Int32Array(2);
    hooks._workerGenerationMap = new Int32Array(2);

    expect(() => system.dispose()).not.toThrow();
    expect(hooks._workerIndexMap).toBeNull();
    expect(hooks._workerGenerationMap).toBeNull();
  });

  it('re-enabling after dispose creates a fresh worker, not the dead one', () => {
    const system = new ParticleSystem(10);
    const hooks = system as unknown as DisposeHooks;
    const deadTerminate = vi.fn();
    hooks._physicsWorker = { postMessage: vi.fn(), terminate: deadTerminate };

    system.dispose();
    expect(deadTerminate).toHaveBeenCalledTimes(1);
    expect(hooks._physicsWorker).toBeNull();

    const created: Array<{ terminate: ReturnType<typeof vi.fn>; postMessage: ReturnType<typeof vi.fn> }> = [];
    class MockWorker {
      onmessage: unknown = null;
      onerror: unknown = null;
      terminate = vi.fn();
      postMessage = vi.fn();
      constructor() {
        created.push(this);
      }
    }
    vi.stubGlobal('Worker', MockWorker);
    try {
      system.enableWorker();
    } finally {
      vi.unstubAllGlobals();
    }

    expect(created).toHaveLength(1);
    expect(hooks._physicsWorker).toBe(created[0]);
  });
});

describe('Breakout cluster destruction', () => {
  it('releases only the collided cluster through normal material destruction', () => {
    const system = new ParticleSystem(20);
    const a = system.spawn(20, 20, 20, 20, '#ffcc00', 1, 'sand', 'default', 'square', mockSettings);
    const b = system.spawn(40, 20, 40, 20, '#ffcc00', 1, 'sand', 'default', 'square', mockSettings);
    system.particles[a].clusterId = 'brick-a';
    system.particles[b].clusterId = 'brick-b';
    expect(system.destructCluster('brick-a', mockSettings)).toBe(true);
    expect(system.particles[a].state).toBe('destruct');
    expect(system.particles[a].timer).toBeGreaterThan(0);
    expect(system.particles[b].state).toBe('sustain');
    expect(system.destructCluster('missing', mockSettings)).toBe(false);
  });
});


describe('fixed-size material pixels', () => {
  it('never scales down a square material pixel while fading, even with a size curve', () => {
    const system = new ParticleSystem(4);
    system.disableWorker();
    const settings = { ...DEFAULT_SETTINGS, fadeDuration: 2000,
      fadeSizeCurve: null };
    const i = system.spawn(10, 10, 10, 10, '#fff', 1, 'sand', 'default', 'square', settings);
    const p = system.particles[i];
    p.state = 'fading';
    p.timer = 1000;
    p.renderScale = 0.2;
    system.update(16, settings, 64, 64);
    expect(p.active).toBe(true);
    expect(p.renderScale).toBe(1);
  });
});
