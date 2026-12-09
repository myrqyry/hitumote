import { describe, expect, it, vi } from 'vitest';
import { WORKER_MATERIAL_GAS } from '../utils/workerParticleBlock';
import type { PhysicsWorkerResult, PhysicsWorkerSnapshot } from '../utils/physicsWorker';

type TestWorkerScope = {
  onmessage: ((event: { data: PhysicsWorkerSnapshot }) => void) | null;
  postMessage: (result: PhysicsWorkerResult) => void;
};

function travel(scope: TestWorkerScope, milliseconds: number, updates: number) {
  let x = new Float32Array([180]);
  let y = new Float32Array([5]);
  let vx = new Float32Array([0]);
  let vy = new Float32Array([0]);
  let latest: PhysicsWorkerResult | null = null;
  scope.postMessage = (result) => { latest = result; };
  for (let i = 0; i < updates; i++) {
    const snapshot: PhysicsWorkerSnapshot = {
      x, y, vx, vy,
      density: new Float32Array([4]),
      viscosity: new Float32Array([0.1]),
      surfaceTension: new Float32Array([0]),
      temperature: new Float32Array([20]),
      isFire: new Uint8Array([0]),
      materialAndState: new Uint32Array([2]),
      gravity: 0.35,
      drag: 0.96,
      collisionRepulsion: 0,
      pSize: 1,
      width: 400,
      height: 350,
      cols: 400,
      rows: 350,
      grid: new Int32Array(400 * 350).fill(-1),
      deltaMs: milliseconds / updates,
    } as PhysicsWorkerSnapshot;
    if (!scope.onmessage) throw new Error('Worker handler not installed');
    scope.onmessage({ data: snapshot });
    if (!latest) throw new Error('Worker did not post a physics result');
    const result = latest as PhysicsWorkerResult;
    x = result.x;
    y = result.y;
    vx = result.vx;
    vy = result.vy;
    latest = null;
  }
  return y[0];
}

describe('real physics worker motion timestep', () => {
  it('returns owned input buffers and clears reusable output flags', async () => {
    vi.resetModules();
    let output: PhysicsWorkerResult | undefined;
    const scope: TestWorkerScope = { onmessage: null, postMessage: r => { output = r; } };
    vi.stubGlobal('self', scope);
    try {
      await import('../utils/physicsWorker');
      const snap: PhysicsWorkerSnapshot = {
        x: new Float32Array([2]), y: new Float32Array([2]), vx: new Float32Array(1), vy: new Float32Array(1),
        density: new Float32Array([4]), viscosity: new Float32Array([1]), surfaceTension: new Float32Array(1),
        temperature: new Float32Array([20]), isFire: new Uint8Array(1), materialAndState: new Uint32Array([2]),
        gravity: 0, drag: 1, deltaMs: 16, collisionRepulsion: 0, pSize: 1, width: 10, height: 10,
        cols: 10, rows: 10, grid: new Int32Array(100).fill(-1),
        shouldSettle: new Uint8Array([1]), shouldFade: new Uint8Array([1]), shouldSplash: new Uint8Array([1]),
      };
      scope.onmessage!({data:snap});
      expect(output!.recycled?.density).toBe(snap.density);
      expect(output!.recycled?.grid).toBe(snap.grid);
      expect(output!.shouldSettle).toBe(snap.shouldSettle);
      expect([...output!.shouldSettle,...output!.shouldFade,...output!.shouldSplash]).toEqual([0,0,0]);
    } finally { vi.unstubAllGlobals(); }
  });

  it('matches explicit empty occupancy for every motion material and floor/edge case', async () => {
    vi.resetModules();
    let result: PhysicsWorkerResult | undefined;
    const scope: TestWorkerScope = { onmessage:null, postMessage:r=>{result=r;} };
    vi.stubGlobal('self',scope);
    const random=vi.spyOn(Math,'random').mockReturnValue(0.4);
    try {
      await import('../utils/physicsWorker');
      const make=(compact:boolean):PhysicsWorkerSnapshot=>({
        x:new Float32Array([2,3,5,7,0,9,2,3]),
        y:new Float32Array([2,2,2,2,9,9,9,2]),
        vx:new Float32Array([0,0,0,0,0,0,1,0]),
        vy:new Float32Array(8),
        density:new Float32Array([4,1,0,0,1,4,1,4]),
        viscosity:new Float32Array(8).fill(1),
        surfaceTension:new Float32Array(8),
        temperature:new Float32Array([20,20,20,800,20,20,20,20]),
        isFire:new Uint8Array([0,0,0,1,0,0,0,0]),
        materialAndState:new Uint32Array(8).fill(2),
        gravity:0.35,drag:0.98,deltaMs:1000/60,collisionRepulsion:0,
        pSize:1,width:10,height:10,cols:10,rows:10,
        hasMaterialColliders:false,grid:new Int32Array(compact?0:100).fill(-1),
      });
      scope.onmessage!({data:make(false)});
      const expected=result!;
      scope.onmessage!({data:make(true)});
      for(const field of ['x','y','vx','vy','shouldSettle','shouldFade','shouldSplash'] as const)expect(result![field]).toEqual(expected[field]);
      expect(result!.recycled!.grid.length).toBe(0);
    }finally{random.mockRestore();vi.unstubAllGlobals();}
  });

  it('skips the coarse grid when neither repulsion nor gas near fire needs it',async()=>{
    vi.resetModules();
    let result:PhysicsWorkerResult|undefined;
    const scope:TestWorkerScope={onmessage:null,postMessage:r=>{result=r;}};
    vi.stubGlobal('self',scope);
    const random=vi.spyOn(Math,'random').mockReturnValue(0.5);
    const fill=vi.spyOn(Int32Array.prototype,'fill');
    try {
      await import('../utils/physicsWorker');
      const snap=(fire:boolean,repulsion:number):PhysicsWorkerSnapshot=>({
        x:new Float32Array([4,5]),y:new Float32Array([4,4]),
        vx:new Float32Array(2),vy:new Float32Array(2),
        density:new Float32Array([0,fire?0:4]),viscosity:new Float32Array(2),
        surfaceTension:new Float32Array(2),temperature:new Float32Array([20,fire?800:20]),
        isFire:new Uint8Array([0,fire?1:0]),materialAndState:new Uint32Array([2 | WORKER_MATERIAL_GAS,2]),
        gravity:1,drag:1,deltaMs:1000/60,collisionRepulsion:repulsion,
        pSize:1,width:100,height:100,cols:100,rows:100,
        hasMaterialColliders:false,grid:new Int32Array(0),
      });
      fill.mockClear();
      scope.onmessage!({data:snap(false,0)});
      expect(fill).not.toHaveBeenCalled();
      expect(result!.vy[0]).toBeCloseTo(-0.5);
      scope.onmessage!({data:snap(true,0)});
      expect(fill).toHaveBeenCalled();
      expect(result!.vy[0]).toBeCloseTo(-0.8);
      fill.mockClear();
      scope.onmessage!({data:snap(false,0.5)});
      expect(fill).toHaveBeenCalled();
      expect(result!.vy[0]).toBeCloseTo(-0.5);
      fill.mockClear();
      scope.onmessage!({data:snap(false,0)});
      expect(fill).not.toHaveBeenCalled();
      expect(result!.vy[0]).toBeCloseTo(-0.5);
    }finally{fill.mockRestore();random.mockRestore();vi.unstubAllGlobals();}
  });

  it('covers comparable distance at 15 Hz and 60 Hz for the same wall time', async () => {
    vi.resetModules();
    const scope: TestWorkerScope = { onmessage: null, postMessage: () => {} };
    vi.stubGlobal('self', scope);
    try {
      await import('../utils/physicsWorker');
      const sixtyHz = travel(scope, 666.667, 40);
      const fifteenHz = travel(scope, 666.667, 10);
      expect(fifteenHz).toBeGreaterThan(sixtyHz * 0.75);
      expect(fifteenHz).toBeLessThan(sixtyHz * 1.25);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
