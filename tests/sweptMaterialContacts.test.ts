import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { ParticleSystem } from '../utils/physicsEngine';
import type { PhysicsWorkerSnapshot, PhysicsWorkerResult } from '../utils/physicsWorker';
import type { ParticleState } from '../types';

const settings = { ...DEFAULT_SETTINGS, assemblyStyle: 'instant' as const, physicsGravity: 0,
  physicsDrag: 1, collisionRepulsion: 0, ambientEmissionLevel: 'off' as const, pileDuration: 60000 };
const dt = 1000 / 60;
function place(system: ParticleSystem, x: number, y: number, state: ParticleState, clusterId = 'source') {
  const p = system.particles[system.spawn(x, y, x, y, '#aabbcc', 1, 'rock', 'default', 'square', settings)];
  p.state = state;
  p.clusterId = clusterId;
  p.timer = 2000;
  if (state === 'settled') p.remainingPileMs = 2000;
  return p;
}
type Hooks = {
  _physicsWorker: { postMessage: (s: PhysicsWorkerSnapshot) => void } | null;
  _workerResult: PhysicsWorkerResult | null;
  _workerBusy: boolean;
  currentSettings: typeof settings | null;
  _applyWorkerResults: () => void;
};
async function withEngine(worker: boolean, test: (system: ParticleSystem, update: () => void) => void) {
  const system = new ParticleSystem(100);
  system.disableWorker();
  const hooks = system as unknown as Hooks;
  try {
    if (worker) {
      vi.resetModules();
      const scope: {onmessage: ((e: {data: PhysicsWorkerSnapshot}) => void) | null; postMessage: (r: PhysicsWorkerResult) => void} = {
        onmessage: null,
        postMessage: result => { hooks._workerResult = result; hooks._workerBusy = false; },
      };
      vi.stubGlobal('self', scope);
      await import('../utils/physicsWorker');
      hooks._physicsWorker = {postMessage: snap => scope.onmessage!({data:snap})};
    }
    test(system, () => {
      system.update(dt, settings, 40, 20);
      if (worker) {
        hooks.currentSettings = settings;
        hooks._applyWorkerResults();
        hooks.currentSettings = null;
      }
    });
  } finally {
    hooks._physicsWorker = null;
    system.dispose();
    if (worker) vi.unstubAllGlobals();
  }
}

describe.each([false, true])('first swept surface contact (worker=%s)', worker => {
  it('hits a one-pixel obstacle before the emote behind it', async () => {
    await withEngine(worker, (system, update) => {
      const fragment = place(system, 2, 5, 'destruct');
      fragment.vx = 16;
      system.addObstacle('shelf', 10, 0, 1, 20);
      const body = place(system, 20, 5, 'sustain', 'target');
      update();
      expect(fragment.vx).toBeLessThan(0);
      expect(fragment.x).toBeLessThan(9.5);
      expect(fragment.x).toBeCloseTo(4.399, 2);
      expect(body.state).toBe('sustain');
    });
  });

  it('hits a settled particle before a farther intact emote', async () => {
    await withEngine(worker, (system, update) => {
      const fragment = place(system, 2, 18, 'destruct');
      fragment.vx = 16;
      place(system, 10, 19, 'settled');
      const pile = place(system, 10, 18, 'settled');
      place(system, 20, 18, 'sustain', 'target');
      update();
      expect(fragment.vx).toBeLessThan(0);
      expect(fragment.x).toBeLessThan(9.5);
      expect(pile.state).toBe('settled');
    });
  });

  it('does not tunnel through a shelf when the destination cell is empty', async () => {
    await withEngine(worker, (system, update) => {
      const fragment = place(system, 2, 5, 'destruct');
      fragment.vx = 16;
      system.addObstacle('shelf', 10, 0, 1, 20);
      update();
      expect(fragment.vx).toBeLessThan(0);
      expect(fragment.x).toBeLessThan(9.5);
    });
  });

  it('hits an intact emote before the shelf behind it', async () => {
    await withEngine(worker, (system, update) => {
      const fragment = place(system, 2, 5, 'destruct');
      fragment.vx = 16;
      place(system, 10, 5, 'sustain', 'target');
      system.addObstacle('shelf', 20, 0, 1, 20);
      update();
      expect(fragment.vx).toBeCloseTo(-8.8);
      expect(fragment.x).toBeLessThan(9.5);
    });
  });

  it('transfers a fast impact into loose sand while retaining its original pile lifetime', async () => {
    await withEngine(worker, (system, update) => {
      const fragment = place(system, 2, 19, 'destruct');
      fragment.vx = 16;
      const pile = place(system, 10, 19, 'settled');
      pile.material = 'sand';
      system.updateMaterialProperties(pile);
      // updateMaterialProperties releases settled bookkeeping; the test
      // explicitly establishes the supported pile before the first frame.
      pile.state = 'settled';
      pile.timer = 2000;
      pile.remainingPileMs = 2000;
      update();
      expect(fragment.vx).toBeLessThan(0);
      update();
      expect(pile.state).toBe('destruct');
      expect(pile.vy).toBeLessThan(0);
      expect(pile.remainingPileMs).toBeLessThan(2000);
      expect(system.activeCount).toBe(2);
    });
  });

  it.each(['reused target', 'reused mover', 'moved target'] as const)('discards a deferred contact after a %s', async invalidation => {
    await withEngine(worker, (system, update) => {
      let fragment = place(system, 2, 19, 'destruct');
      fragment.vx = 16;
      let pile = place(system, 10, 19, 'settled');
      pile.material = 'sand';
      system.updateMaterialProperties(pile);
      pile.state = 'settled';
      pile.timer = 2000;
      pile.remainingPileMs = 2000;
      update();
      expect(fragment.vx).toBeLessThan(0);
      if (invalidation === 'reused target') {
        const oldId = pile.id;
        system.kill(oldId);
        pile = place(system, 10, 19, 'settled');
        pile.material = 'sand';
        system.updateMaterialProperties(pile);
        pile.state = 'settled';
        pile.timer = 2000;
        pile.remainingPileMs = 2000;
        expect(pile.id).toBe(oldId);
      } else if (invalidation === 'reused mover') {
        const oldId = fragment.id;
        system.kill(oldId);
        fragment = place(system, 2, 19, 'destruct');
        expect(fragment.id).toBe(oldId);
      } else {
        pile.x = 14;
      }
      update();
      expect(pile.state).toBe('settled');
      expect(pile.vy).toBe(0);
    });
  });

  it('can quench high-speed lava against a settled water pixel', async () => {
    await withEngine(worker, (system, update) => {
      const lava = place(system, 10, 2, 'destruct');
      lava.material = 'lava';
      system.updateMaterialProperties(lava);
      lava.vy = 30;
      const water = place(system, 10, 19, 'settled');
      water.material = 'water';
      system.updateMaterialProperties(water);
      water.state = 'settled';
      water.timer = 2000;
      water.remainingPileMs = 2000;
      system.addObstacle('left', 9, 19, 1, 1);
      system.addObstacle('right', 11, 19, 1, 1);
      update();
      update();
      expect(lava.material).toBe('rock');
      expect(water.material).toBe('rock');
      expect(system.reactionEffects.some(e => e.type === 'steam_puff')).toBe(true);
    });
  });

  it('continues after bouncing off two different emotes in the same update', async () => {
    await withEngine(worker, (system, update) => {
      const fragment = place(system, 8, 5, 'destruct');
      fragment.vx = 30;
      const left = place(system, 4, 5, 'sustain', 'left');
      const right = place(system, 12, 5, 'sustain', 'right');
      update();
      expect(fragment.vx).toBeCloseTo(9.075);
      expect(fragment.x).toBeGreaterThan(4.5);
      expect(fragment.x).toBeLessThan(11.5);
      expect(fragment.x).toBeCloseTo(8.668, 2);
      expect(left.state).toBe('sustain');
      expect(right.state).toBe('sustain');
      expect(system.activeCount).toBe(3);
      const effects = system.reactionEffects.filter(e => e.type === 'dust_scatter');
      expect(effects).toHaveLength(2);
      expect(effects[0].x).toBeCloseTo(11.499, 2);
      expect(effects[1].x).toBeCloseTo(4.501, 2);
    });
  });

  it('stops safely at its third collision in a narrow corridor', async () => {
    await withEngine(worker, (system, update) => {
      const fragment = place(system, 8, 5, 'destruct');
      fragment.vx = 100;
      place(system, 4, 5, 'sustain', 'left');
      place(system, 12, 5, 'sustain', 'right');
      update();
      expect(fragment.vx).toBeCloseTo(-100 * 0.55 ** 3);
      expect(fragment.x).toBeCloseTo(11.499, 2);
      expect(system.reactionEffects.filter(e => e.type === 'dust_scatter')).toHaveLength(3);
    });
  });

  it('slides over a transient body without low-speed vertical jitter or permanent settling', async () => {
    await withEngine(worker, (system, update) => {
      const fragment = place(system, 8, 8.45, 'destruct');
      fragment.vx = 1;
      fragment.vy = 0.2;
      for (let x = 7; x <= 13; x++) place(system, x, 9, 'sustain', 'body');
      update();
      expect(fragment.vy).toBeCloseTo(0);
      expect(fragment.vx).toBeGreaterThan(0);
      expect(fragment.x).toBeGreaterThan(8.5);
      expect(fragment.y).toBeLessThan(8.5);
      expect(fragment.state).toBe('destruct');
      expect(fragment.remainingPileMs).toBeUndefined();
    });
  });

  it('records a second swept physical impact into a loose pile', async () => {
    await withEngine(worker, (system, update) => {
      const fragment = place(system, 8, 19, 'destruct');
      fragment.vx = 30;
      const rigid = place(system, 12, 19, 'settled');
      const loose = place(system, 4, 19, 'settled');
      loose.material = 'sand';
      system.updateMaterialProperties(loose);
      loose.state = 'settled';
      loose.timer = 2000;
      loose.remainingPileMs = 2000;
      update();
      expect(fragment.vx).toBeCloseTo(10.8);
      expect(rigid.state).toBe('settled');
      update();
      expect(loose.state).toBe('destruct');
      expect(loose.vx).toBeLessThan(0);
      expect(loose.vy).toBeLessThan(0);
      expect(loose.remainingPileMs).toBeLessThan(2000);
    });
  });

  it('preserves the global surface effect budget during many multi-impact movements', async () => {
    await withEngine(worker, (system, update) => {
      const fragments = [];
      for (let y = 2; y < 18; y++) {
        const fragment = place(system, 8, y, 'destruct');
        fragment.vx = 30;
        fragments.push(fragment);
        place(system, 4, y, 'sustain', 'left');
        place(system, 12, y, 'sustain', 'right');
      }
      update();
      expect(fragments.every(p => p.vx > 0 && p.x > 4.5 && p.x < 11.5)).toBe(true);
      expect(system.reactionEffects.filter(e => e.type === 'dust_scatter')).toHaveLength(8);
      expect(system.activeCount).toBe(48);
    });
  });

  it('lands softly on a shelf without entering it', async () => {
    await withEngine(worker, (system, update) => {
      const fragment = place(system, 10, 8, 'destruct');
      fragment.vy = 1;
      system.addObstacle('shelf', 0, 9, 40, 1);
      update();
      expect(fragment.state).toBe('settled');
      expect(fragment.y).toBe(8);
      expect(fragment.remainingPileMs).toBe(settings.pileDuration);
    });
  });

  it('resolves the earlier wall and then the later floor in time order', async () => {
    await withEngine(worker, (system, update) => {
      const fragment = place(system, 38, 10, 'destruct');
      fragment.vx = 5;
      fragment.vy = 20;
      update();
      expect(fragment.x).toBeCloseTo(36.93, 2);
      expect(fragment.y).toBeCloseTo(15.7, 2);
      expect(fragment.vx).toBeCloseTo(-2.4);
      expect(fragment.vy).toBeCloseTo(-6);
    });
  });
});
