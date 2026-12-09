import { describe, expect, it, vi } from 'vitest';
import { createMotionResult, sweepParticleMotion } from '../utils/emoteRicochet';
import { ParticleSystem } from '../utils/physicsEngine';
import { DEFAULT_SETTINGS } from '../constants';
import type { PhysicsWorkerSnapshot, PhysicsWorkerResult } from '../utils/physicsWorker';

describe('occupied grid row bands',()=>{
  it('preserves global cell addresses and multi-impact trajectories across cropped layers',()=>{
    const cols=40,rows=100;
    const material=new Int32Array(cols*rows).fill(-1);
    const body=new Int32Array(cols*rows);
    material[70*cols+12]=17;
    body[70*cols+4]=2;
    const full=createMotionResult(), crop=createMotionResult();
    sweepParticleMotion(material,body,cols,rows,0,8,70,30,0,1,true,full);
    sweepParticleMotion(material.subarray(70*cols,71*cols),body.subarray(70*cols,71*cols),cols,rows,0,8,70,30,0,1,true,crop,70*cols,70*cols);
    expect(crop).toEqual(full);
    expect(crop.hits[0].materialCell).toBe(70*cols+12);
    expect(crop.hitCount).toBe(2);
    sweepParticleMotion(undefined,body.subarray(70*cols,71*cols),cols,rows,0,8,20,10,0,1,true,crop,0,70*cols);
    expect(crop.hitCount).toBe(0);
    expect(crop.x).toBe(18);
  });

  it('clears only rows written after the read snapshot, including new floor settlements',()=>{
    const system=new ParticleSystem(8);
    system.disableWorker();
    const settings={...DEFAULT_SETTINGS, assemblyStyle: 'instant' as const,physicsGravity:0,physicsDrag:1,collisionRepulsion:0,ambientEmissionLevel:'off' as const};
    try{
      const p=system.particles[system.spawn(10,99,10,99,'#aaa',1,'rock','default','square',settings)];
      p.state='destruct';p.timer=10000;
      system.update(1000/60,settings,40,100);
      expect(p.state).toBe('settled');
      expect(system.gridBuffer![99*40+10]).toBe(p.id);
      expect(system.gridBufferRead![99*40+10]).toBe(-1);
      p.state='sustain';p.x=20;p.y=50;
      const fill=vi.spyOn(system.gridBuffer!,'fill');
      try{
        system.update(1000/60,settings,40,100);
        expect(fill).toHaveBeenCalledWith(-1,99*40,100*40);
        expect(system.gridBuffer![99*40+10]).toBe(-1);
        fill.mockClear();
        system.update(1000/60,settings,40,100);
        expect(fill).not.toHaveBeenCalled();
      }finally{fill.mockRestore();}
    }finally{system.dispose();}
  });

  it('preserves dense/full-height and disjoint narrow-band trajectories over seeded cases',()=>{
    const cols=48,rows=96;
    const material=new Int32Array(cols*rows).fill(-1);
    const body=new Int32Array(cols*rows);
    for(let y=48;y<55;y++)for(let x=15;x<30;x++)if((x+y)%3===0)material[y*cols+x]=x+y;
    for(let y=10;y<20;y++)for(let x=4;x<15;x++)if((x+y)%2===0)body[y*cols+x]=1;
    let rng=427;
    const next=()=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng/4294967296;};
    const full=createMotionResult(), crop=createMotionResult();
    for(let i=0;i<300;i++){
      const x=next()*(cols-1),y=next()*(rows-1),vx=next()*100-50,vy=next()*100-50;
      const step=next()*6,owner=i%3===0?1:0,settle=i%5!==0;
      sweepParticleMotion(material,body,cols,rows,owner,x,y,vx,vy,step,settle,full);
      sweepParticleMotion(material.subarray(48*cols,55*cols),body.subarray(10*cols,20*cols),cols,rows,owner,x,y,vx,vy,step,settle,crop,48*cols,10*cols);
      expect(crop).toEqual(full);
    }
  });

  it('rebuilds the grid on equal-area dimension changes without phantom body or material hits',()=>{
    const system=new ParticleSystem(8);
    system.disableWorker();
    const settings={...DEFAULT_SETTINGS, assemblyStyle: 'instant' as const,physicsGravity:0,physicsDrag:1,collisionRepulsion:0,ambientEmissionLevel:'off' as const};
    try{
      const place=(x:number,y:number)=>system.particles[system.spawn(x,y,x,y,'#aaa',1,'rock','default','square',settings)];
      const p=place(4,20);p.state='destruct';p.timer=10000;p.vx=0;
      const b=place(10,20);b.state='sustain';b.timer=10000;b.clusterId='body';
      system.addObstacle('old',10,20,1,1);
      system.update(1000/60,settings,40,100);
      expect(system.gridBufferRead![20*40+10]).toBe(-5);
      system.removeObstacle('old');
      b.x=b.tx=10;b.y=b.ty=30;
      // The old flat body cell is now (10,10) in the wider canvas.
      p.x=4;p.y=10;p.vx=12;p.vy=0;
      system.update(1000/60,settings,80,50);
      expect(system.gridBufferRead![810]).toBe(-1);
      expect(p.x).toBeCloseTo(16);
      expect(p.vx).toBe(12);
    }finally{system.dispose();}
  });

  it('preserves worker liquid and powder support reads above and inside a cropped band',async()=>{
    vi.resetModules();
    let result:PhysicsWorkerResult|undefined;
    const scope:{onmessage:((e:{data:PhysicsWorkerSnapshot})=>void)|null;postMessage:(r:PhysicsWorkerResult)=>void}={onmessage:null,postMessage:r=>{result=r;}};
    vi.stubGlobal('self',scope);
    const random=vi.spyOn(Math,'random').mockReturnValue(0.4);
    try{
      await import('../utils/physicsWorker');
      const cols=40,rows=100;
      const grid=new Int32Array(cols*rows).fill(-1);
      grid.fill(-5,80*cols,81*cols);
      const make=(crop:boolean):PhysicsWorkerSnapshot=>({
        x:new Float32Array([5,6,7,8]),y:new Float32Array([79,79,20,20]),
        vx:new Float32Array(4),vy:new Float32Array(4),
        density:new Float32Array([1,4,1,4]),viscosity:new Float32Array(4).fill(1),
        surfaceTension:new Float32Array(4),temperature:new Float32Array(4).fill(20),
        isFire:new Uint8Array(4),materialAndState:new Uint32Array(4).fill(2),
        gravity:1,drag:1,collisionRepulsion:0,deltaMs:1000/60,pSize:1,
        cols,rows,width:cols,height:rows,hasMaterialColliders:true,
        grid:crop?grid.slice(80*cols,81*cols):grid.slice(),materialGridOffset:crop?80*cols:0,
      });
      scope.onmessage!({data:make(false)});
      const expected=result!;
      scope.onmessage!({data:make(true)});
      for(const key of ['x','y','vx','vy','shouldFade','shouldSettle','sweptContactCount'] as const)expect(result![key]).toEqual(expected[key]);
    }finally{random.mockRestore();vi.unstubAllGlobals();}
  });

  it('sends cropped bands, clears retired read rows, and keeps swept target identity',async()=>{
    vi.resetModules();
    const scope:{onmessage:((e:{data:PhysicsWorkerSnapshot})=>void)|null;postMessage:(r:PhysicsWorkerResult)=>void}={onmessage:null,postMessage:()=>{}};
    vi.stubGlobal('self',scope);
    const system=new ParticleSystem(16);
    system.disableWorker();
    const hooks=system as unknown as {_physicsWorker:{postMessage:(s:PhysicsWorkerSnapshot)=>void;terminate:()=>void}|null;_workerResult:PhysicsWorkerResult|null;_workerBusy:boolean;_applyWorkerResults:()=>void};
    const settings={...DEFAULT_SETTINGS, assemblyStyle: 'instant' as const,physicsGravity:0,physicsDrag:1,collisionRepulsion:0,ambientEmissionLevel:'off' as const};
    try{
      await import('../utils/physicsWorker');
      let sent!:PhysicsWorkerSnapshot;
      scope.postMessage=r=>{hooks._workerResult=r;hooks._workerBusy=false;};
      hooks._physicsWorker={postMessage:s=>{sent=s;scope.onmessage!({data:s});},terminate:()=>{}};
      const place=(x:number,y:number,state:'destruct'|'settled'|'sustain',material:'rock'|'sand'='rock')=>{
        const p=system.particles[system.spawn(x,y,x,y,'#aaa',1,material,'default','square',settings)];
        p.state=state;p.timer=10000;
        if(state==='settled')p.remainingPileMs=10000;
        return p;
      };
      const p=place(8,80,'destruct');p.vx=16;
      const target=place(12,80,'settled','sand');
      system.addObstacle('support',0,81,40,1);
      const body=place(25,30,'sustain');body.clusterId='body';
      system.update(1000/60,settings,40,100);
      expect(sent.materialGridOffset).toBe(80*40);
      expect(sent.grid.length).toBe(2*40);
      expect(sent.bodyGridOffset).toBe(30*40);
      expect(sent.bodyGrid!.length).toBe(40);
      expect(sent.grid[12]).toBe(target.id);
      expect(target.y).toBe(80);
      expect(target.state).toBe('settled');
      expect(hooks._workerResult!.sweptContacts![1]).toBe(80*40+12);
      system.update(1000/60,settings,40,100);
      expect(target.state).toBe('destruct');
      expect(target.vy).toBeLessThan(0);
      system.removeObstacle('support');
      body.y=60;
      system.update(1000/60,settings,40,100);
      expect(system.gridBufferRead![81*40+12]).toBe(-1);
      expect(sent.bodyGridOffset).toBe(60*40);
      expect(sent.bodyGrid!.length).toBe(40);
      expect(sent.bodyGrid![25]).toBeGreaterThan(0);
    }finally{system.dispose();vi.unstubAllGlobals();}
  });
});
