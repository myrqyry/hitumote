import { describe, expect, it, vi } from 'vitest';
import type { PhysicsWorkerSnapshot, PhysicsWorkerResult } from '../utils/physicsWorker';

describe('repulsion at packed particle spacing in physics worker', () => {
  it('does not push a properly adjacent particle up against gravity', async () => {
    let handler: ((event:{data:PhysicsWorkerSnapshot})=>void) | undefined;
    let result: PhysicsWorkerResult | undefined;
    vi.stubGlobal('self', {
      postMessage: (message: PhysicsWorkerResult) => { result = message; },
      set onmessage(fn: (event:{data:PhysicsWorkerSnapshot})=>void) { handler = fn; },
    });
    try {
      await import('../utils/physicsWorker');
      const snapshot: PhysicsWorkerSnapshot = {
        x: new Float32Array([80,80]),
        y: new Float32Array([80,81]),
        vx: new Float32Array(2), vy: new Float32Array(2),
        density: new Float32Array([4,4]),
        viscosity: new Float32Array(2),
        surfaceTension: new Float32Array(2),
        temperature: new Float32Array([20,20]),
        isFire: new Uint8Array(2),
        materialAndState: new Uint32Array([2,2]),
        gravity: 0.35,drag:0.96,deltaMs:1000/60,
        collisionRepulsion:2,pSize:1,width:160,height:150,cols:160,rows:150,
        grid:new Int32Array(160*150).fill(-1),
      };
      expect(handler).toBeTypeOf('function');
      handler!({data:snapshot});
      expect(result).toBeDefined();
      expect(result!.y[0]).toBeGreaterThanOrEqual(80);
      expect(result!.vy[0]).toBeGreaterThanOrEqual(0);

      // Actual overlap must still receive a separating response. The worker
      // integrates each particle sequentially, so the second may see its
      // neighbor already displaced; don't assume symmetric impulses here.
      result = undefined;
      handler!({data:{
        ...snapshot,
        x:new Float32Array([80,80.5]), y:new Float32Array([80,80]),
        vx:new Float32Array(2),vy:new Float32Array(2),
      }});
      expect(result!.vx[0]).toBeLessThan(0);
    } finally {vi.unstubAllGlobals();}
  });
});
