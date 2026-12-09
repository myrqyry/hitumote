import { afterEach, describe, expect, it, vi } from 'vitest';
import { ParticleSystem } from '../utils/physicsEngine';
import { DEFAULT_SETTINGS } from '../constants';
import type { PhysicsWorkerResult, PhysicsWorkerSnapshot } from '../utils/physicsWorker';
import { estimateTextSpawnX } from '../utils/textBitmaps';

const settings = { ...DEFAULT_SETTINGS, assemblyStyle: 'instant' as const, physicsGravity: 0, physicsDrag: 1, collisionRepulsion: 0, ambientEmissionLevel: 'off' as const };
const step = 1000 / 60;
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('audit physics regressions', () => {
  it('renders an upright L, preserves space width, and gives an unsupported code point one glyph', () => {
    const system = new ParticleSystem(100);
    system.spawnText('L 🙂', 10, 10, 'magnetic', settings, 'text');
    const points = system.textMagnets.map(p => [p.x, p.y]);
    expect(points).toContainEqual([13, 17]);
    expect(points).not.toContainEqual([13, 11]);
    expect(points.filter(([x]) => x >= 21).length).toBeGreaterThan(0);
    expect(points.every(([x]) => x < 26)).toBe(true);
    expect(estimateTextSpawnX('L L', 40)).toBe(12.5);
    system.dispose();
  });

  it('keeps a fading particle within the horizontal canvas boundary', () => {
    const system = new ParticleSystem(8);
    system.disableWorker();
    const i = system.spawn(18, 5, 18, 5, '#fff', 1, 'rock', 'default', 'square', settings);
    const p = system.particles[i];
    p.state = 'fading'; p.timer = 1000; p.vx = 12;
    system.update(step, settings, 20, 20);
    expect(p.x).toBe(19);
    expect(p.vx).toBe(0);
    system.dispose();
  });

  it('posts magnetic attraction velocity in the same snapshot instead of overwriting it on reply', () => {
    const posts: PhysicsWorkerSnapshot[] = [];
    vi.stubGlobal('Worker', class { postMessage(s: PhysicsWorkerSnapshot) { posts.push(s); } terminate() {} });
    const system = new ParticleSystem(8);
    const i = system.spawn(10, 10, 10, 10, '#fff', 1, 'rock', 'default', 'square', settings);
    const p = system.particles[i];
    p.state = 'destruct'; p.timer = 1000;
    system.textMagnets.push({ x: 20, y: 10, clusterId: 'text', startTime: Date.now() });
    system.update(step, settings, 100, 100);
    expect(posts).toHaveLength(1);
    expect(posts[0].vx[0]).toBeCloseTo(settings.textMagneticForce * 0.95);
    system.dispose();
  });

  it('preserves magnetic impulses added while a worker reply is pending', () => {
    const posts: PhysicsWorkerSnapshot[] = [];
    class DelayedWorker {
      static instance: DelayedWorker;
      onmessage?: (e: { data: PhysicsWorkerResult }) => void;
      constructor() { DelayedWorker.instance = this; }
      postMessage(s: PhysicsWorkerSnapshot) { posts.push(s); }
      terminate() {}
    }
    vi.stubGlobal('Worker', DelayedWorker);
    const system = new ParticleSystem(8);
    const i = system.spawn(10, 10, 10, 10, '#fff', 1, 'rock', 'default', 'square', settings);
    const p = system.particles[i];
    p.state = 'destruct'; p.timer = 1000;
    system.textMagnets.push({ x: 30, y: 10, clusterId: 'text', startTime: Date.now() });
    system.update(step, settings, 100, 100);
    const sent = posts[0];
    const initialVx = sent.vx[0];
    system.update(step, settings, 100, 100);
    expect(posts).toHaveLength(1);
    const liveVx = p.vx;
    expect(liveVx).toBeGreaterThan(initialVx);
    DelayedWorker.instance.onmessage!({ data: {
      requestId: sent.requestId, x: new Float32Array([10 + initialVx]), y: sent.y,
      vx: new Float32Array([initialVx]), vy: sent.vy, materialAndState: sent.materialAndState,
      shouldSettle: sent.shouldSettle!, shouldFade: sent.shouldFade!, shouldSplash: sent.shouldSplash!,
    } });
    system.update(step, settings, 100, 100);
    expect(posts[1].vx[0]).toBeCloseTo((liveVx + settings.textMagneticForce) * 0.95);
    system.dispose();
  });

  it('does not give solid rock the sand-specific worker spread impulse', async () => {
    const posts: PhysicsWorkerSnapshot[] = [];
    vi.stubGlobal('Worker', class { postMessage(s: PhysicsWorkerSnapshot) { posts.push(s); } terminate() {} });
    const system = new ParticleSystem(8);
    const i = system.spawn(10.2, 10.2, 10.2, 10.2, '#fff', 1, 'rock', 'default', 'square', settings);
    const p = system.particles[i];
    p.state = 'destruct'; p.timer = 1000;
    const sand = system.particles[system.spawn(20.2, 10.2, 20.2, 10.2, '#fff', 1, 'sand', 'default', 'square', settings)];
    sand.state = 'destruct'; sand.timer = 1000;
    system.addObstacle('shelf', 10, 11, 1, 1);
    system.addObstacle('sand-shelf', 20, 11, 1, 1);
    system.update(step, settings, 100, 100);
    let result: PhysicsWorkerResult | undefined;
    const scope = { onmessage: null as ((event: {data: PhysicsWorkerSnapshot}) => void) | null, postMessage: (r: PhysicsWorkerResult) => { result = r; } };
    vi.stubGlobal('self', scope);
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    await import('../utils/physicsWorker');
    scope.onmessage!({ data: posts[0] });
    expect(result!.vx[0]).toBeCloseTo(0);
    expect(result!.vy[0]).toBeCloseTo(0);
    expect(Math.abs(result!.vx[1])).toBeCloseTo(0.5);
    system.dispose();
  });
});
