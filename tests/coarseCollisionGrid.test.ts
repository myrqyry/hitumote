import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { ParticleSystem } from '../utils/physicsEngine';
import type { PhysicsWorkerResult, PhysicsWorkerSnapshot } from '../utils/physicsWorker';

const settings = {...DEFAULT_SETTINGS, assemblyStyle: 'instant' as const,physicsGravity:0,physicsDrag:1,collisionRepulsion:0,ambientEmissionLevel:'off' as const};
describe('adaptive coarse collision grid',()=>{
  it('clears only its previous sparse span and skips clearing when empty',()=>{
    const system=new ParticleSystem(32);
    system.disableWorker();
    try {
      const p=system.particles[system.spawn(10,20,10,20,'#aaa',1,'rock','default','square',settings)];
      p.state='destruct';p.timer=10000;
      system.update(16,settings,320,180);
      const heads=system.colGridHead!;
      const old=10*160+5;
      expect(heads[old]).toBe(p.id);
      const fill=vi.spyOn(heads,'fill');
      try{
        p.x=60;p.y=80;
        system.update(16,settings,320,180);
        expect(fill).toHaveBeenCalledWith(-1,old,old+1);
        expect(heads[old]).toBe(-1);
        expect(heads[40*160+30]).toBe(p.id);
        p.state='sustain';
        system.update(16,settings,320,180);
        expect(heads.every(v=>v===-1)).toBe(true);
        fill.mockClear();
        system.update(16,settings,320,180);
        expect(fill).not.toHaveBeenCalled();
      }finally{fill.mockRestore();}
    }finally{system.dispose();}
  });

  it('includes late insertions from contact wakes, then clears them on reset',()=>{
    const system=new ParticleSystem(32);system.disableWorker();
    try{
      const place=(x:number,y:number,material:'rock'|'sand')=>{
        const p=system.particles[system.spawn(x,y,x,y,'#aaa',1,material,'default','square',settings)];
        p.timer=10000;return p;
      };
      const a=place(11,20,'rock');a.state='destruct';a.vx=8;
      const b=place(12,20,'sand');b.state='settled';b.remainingPileMs=10000;
      system.addObstacle('support',0,21,320,1);
      system.update(16,settings,320,180);
      expect(b.state).toBe('destruct');
      const head=system.colGridHead!;
      expect(head[10*160+6]).toBe(b.id);
      system.clearActiveParticles();
      system.update(16,settings,320,180);
      expect(head.every(v=>v===-1)).toBe(true);
    }finally{system.dispose();}
  });

  it('preserves dense chains, sparse transition and equal-area resize',()=>{
    const system=new ParticleSystem(256);system.disableWorker();
    try{
      for(let i=0;i<128;i++){
        const x=4+i%4,y=4+Math.floor(i/4)%4;
        const p=system.particles[system.spawn(x,y,x,y,'#aaa',1,'rock','default','square',settings)];
        p.state='destruct';p.timer=10000;
      }
      system.update(16,settings,64,64);
      const heads=system.colGridHead!,next=system.colGridNext!;
      const visited=new Set<number>();
      for(let i=0;i<heads.length;i++)for(let j=heads[i];j!==-1;j=next[j]){
        expect(visited.has(j)).toBe(false);visited.add(j);
      }
      expect(visited.size).toBe(128);
      system.clearActiveParticles();
      system.update(16,settings,64,64);
      expect(heads.every(v=>v===-1)).toBe(true);
      system.update(16,settings,128,32);
      expect(system.colGridHead!.every(v=>v===-1)).toBe(true);
    }finally{system.dispose();}
  });

  it('clears old worker spans when repulsion is re-enabled after skipped frames',async()=>{
    vi.resetModules();
    let result:PhysicsWorkerResult|undefined;
    const scope:{onmessage:((e:{data:PhysicsWorkerSnapshot})=>void)|null;postMessage:(r:PhysicsWorkerResult)=>void}={onmessage:null,postMessage:r=>{result=r;}};
    vi.stubGlobal('self',scope);
    const fill=vi.spyOn(Int32Array.prototype,'fill');
    try{
      await import('../utils/physicsWorker');
      const snap=(x:number,y:number,repulsion:number):PhysicsWorkerSnapshot=>({
        x:new Float32Array([x,x+1]),y:new Float32Array([y,y]),
        vx:new Float32Array(2),vy:new Float32Array(2),
        density:new Float32Array([4,4]),viscosity:new Float32Array(2),
        surfaceTension:new Float32Array(2),temperature:new Float32Array([20,20]),
        isFire:new Uint8Array(2),materialAndState:new Uint32Array([2,2]),
        gravity:0,drag:1,deltaMs:1000/60,collisionRepulsion:repulsion,
        pSize:1,width:320,height:180,cols:320,rows:180,hasMaterialColliders:false,grid:new Int32Array(0),
      });
      scope.onmessage!({data:snap(10,20,0.5)});
      const reference=Array.from(result!.vx);
      scope.onmessage!({data:snap(40,60,0)});
      fill.mockClear();
      scope.onmessage!({data:snap(40,60,0.5)});
      expect(fill).toHaveBeenCalledWith(-1,1605,1606);
      expect(Array.from(result!.vx)).toEqual(reference);
      // Old locations can be visited again without stale links.
      scope.onmessage!({data:snap(10,20,0.5)});
      expect(Array.from(result!.vx)).toEqual(reference);
    }finally{fill.mockRestore();vi.unstubAllGlobals();}
  });
});
