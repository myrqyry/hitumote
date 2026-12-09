import { describe, expect, it, vi } from 'vitest';
import { createWorkerParticleBlock, particleTransferBuffers } from '../utils/workerParticleBlock';
import { DEFAULT_SETTINGS } from '../constants';
import { ParticleSystem } from '../utils/physicsEngine';
import type { PhysicsWorkerSnapshot, PhysicsWorkerResult } from '../utils/physicsWorker';

describe('packed particle snapshot storage', () => {
  it('keeps all thirteen field views distinct and aligned in one backing buffer', () => {
    const fields = createWorkerParticleBlock(5);
    const arrays = Object.values(fields);
    expect(arrays).toHaveLength(13);
    expect(new Set(arrays.map(a=>a.buffer)).size).toBe(1);
    expect(arrays[0].buffer.byteLength).toBe(8*40);
    for(let i=0;i<arrays.length;i++) arrays[i].fill(i+1);
    for(let i=0;i<arrays.length;i++){
      expect(arrays[i].length).toBe(5);
      expect(Array.from(arrays[i])).toEqual(Array(5).fill(i+1));
    }
    expect(particleTransferBuffers(arrays)).toHaveLength(1);
  });

  it('retains capacity when shrinking and grows without aliasing old storage', () => {
    const a=createWorkerParticleBlock(9);
    const b=createWorkerParticleBlock(3,a.x.buffer);
    const c=createWorkerParticleBlock(17,b.x.buffer);
    expect(b.x.buffer).toBe(a.x.buffer);
    expect(b.temperature.byteOffset).toBe(a.temperature.byteOffset);
    expect(b.x.length).toBe(3);
    expect(c.x.buffer).not.toBe(a.x.buffer);
    expect(c.x.buffer.byteLength).toBe(32*40);
  });

  it('accepts legacy separate fields in transfer lists without duplication',()=>{
    const a=createWorkerParticleBlock(3);
    const grid=new Int32Array(20);
    expect(particleTransferBuffers([a.x,a.vy,grid,a.shouldFade,undefined,grid])).toEqual([a.x.buffer,grid.buffer]);
  });

  it('uses a single particle backing buffer through the real worker handler and reuses it',async()=>{
    vi.resetModules();
    const system=new ParticleSystem(10);
    system.disableWorker();
    const scope:{onmessage:((e:{data:PhysicsWorkerSnapshot})=>void)|null;postMessage:(r:PhysicsWorkerResult,opts:{transfer:ArrayBuffer[]})=>void}={
      onmessage:null,postMessage:()=>{},
    };
    const hooks=system as unknown as {
      _physicsWorker:{postMessage:(s:PhysicsWorkerSnapshot,o:{transfer:ArrayBuffer[]})=>void;terminate:()=>void}|null;
      _workerResult:PhysicsWorkerResult|null;
      _workerBusy:boolean;
      _applyWorkerResults:()=>void;
    };
    vi.stubGlobal('self',scope);
    try{
      await import('../utils/physicsWorker');
      let sent:PhysicsWorkerSnapshot|undefined;
      let returned:PhysicsWorkerResult|undefined;
      scope.postMessage=(result,opts)=>{
        expect(opts.transfer.length).toBe(new Set(opts.transfer).size);
        returned=result;
        hooks._workerResult=result;
        hooks._workerBusy=false;
      };
      hooks._physicsWorker={postMessage:(snapshot,opts)=>{
        sent=snapshot;
        expect(opts.transfer.length).toBe(new Set(opts.transfer).size);
        expect(snapshot.x.buffer).toBe(snapshot.temperature.buffer);
        expect(snapshot.x.buffer).toBe(snapshot.shouldSettle!.buffer);
        scope.onmessage!({data:snapshot});
      },terminate:()=>{}};
      const settings={...DEFAULT_SETTINGS, assemblyStyle: 'instant' as const,physicsGravity:0,physicsDrag:1,collisionRepulsion:0,ambientEmissionLevel:'off' as const};
      for(let i=0;i<2;i++){
        const p=system.particles[system.spawn(2+i*3,2,2+i*3,2,'#fff',1,'rock','default','square',settings)];
        p.state='destruct';p.timer=2000;p.vx=1;
      }
      system.update(1000/60,settings,20,20);
      const first=sent!.x.buffer;
      expect(returned!.x.buffer).toBe(first);
      expect(returned!.recycled!.temperature.buffer).toBe(first);
      expect(returned!.shouldFade.buffer).toBe(first);
      hooks._applyWorkerResults();
      expect(system.particles[system.activeIndices[0]].x).toBe(3);
      system.kill(system.activeIndices[1]);
      system.update(1000/60,settings,20,20);
      expect(sent!.x.length).toBe(1);
      expect(sent!.x.buffer).toBe(first);
      hooks._applyWorkerResults();
      expect(system.particles[system.activeIndices[0]].x).toBe(4);
    }finally{system.dispose();vi.unstubAllGlobals();}
  });
});
