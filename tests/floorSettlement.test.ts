import { describe, expect, it, vi } from 'vitest';
import { applyDestructStyle } from '../utils/destructStyles';
import { DEFAULT_SETTINGS } from '../constants';
import { ParticleSystem } from '../utils/physicsEngine';
import { getMaterialMotionLifetimeMs } from '../utils/materialMotion';

const settings={
  ...DEFAULT_SETTINGS,
  physicsGravity:0.35,physicsDrag:0.96,collisionRepulsion:0.35,
  pileDuration:10000,fadeDuration:1500,
  sustainDuration:8600,destructForce:6,
  assemblyStyle:'instant' as const,
};

describe('settled floor occupancy and lifetime correctness',()=>{
  it.each(['sand','rock'] as const)(
    'settles an exploded 225-particle %s emote and expires remain hold normally',
    (material) => {
      const system = new ParticleSystem(300);
      system.disableWorker();
      const simulationSettings = { ...settings, destructStyle:'explode' as const };
      let seed=73;
      const rand=vi.spyOn(Math,'random').mockImplementation(()=>{
        seed=(seed*1664525+1013904223)>>>0;
        return seed/4294967296;
      });
      try {
        for(let i=0;i<225;i++){
          const x=32+(i%15), y=15+Math.floor(i/15);
          const id=system.spawn(x,y,x,y,'#aaa',1,material,'default','square',simulationSettings);
          const p=system.particles[id];
          p.state='destruct';
          p.timer=getMaterialMotionLifetimeMs(material);
          applyDestructStyle(p,simulationSettings,1);
        }
        for(let frame=0;frame<120;frame++) system.update(1000/60,simulationSettings,80,60);
        // Faster free-fall can leave a few grains rearranging through gaps
        // while the rest of the heap has already settled. These must still
        // expire within the original remain-motion budget below.
        const settled = system.activeIndices.filter(id => system.particles[id].state === 'settled').length;
        expect(settled).toBeGreaterThanOrEqual(215);
        expect(system.activeCount).toBe(225);
        // 10-second Remain Hold then 1.5-second Fade must not be
        // renewed indefinitely by repeated floor impacts.
        for(let frame=120;frame<900;frame++) system.update(1000/60,simulationSettings,80,60);
        expect(system.activeCount).toBe(0);
      } finally {
        rand.mockRestore();
        system.dispose();
      }
    }
  );

  it('settles on top of an occupied floor cell rather than bouncing and restarting remain',()=>{
    const system=new ParticleSystem(20);system.disableWorker();
    const floorId=system.spawn(4,9,4,9,'#aaa',1,'rock','default','square',settings);
    const moverId=system.spawn(4,9,4,9,'#bbb',1,'rock','default','square',settings);
    const floor=system.particles[floorId];floor.state='settled';
    const mover=system.particles[moverId];mover.state='destruct';mover.timer=175;
    const grid=new Int32Array(100).fill(-1);grid[9*10+4]=floorId;
    system.settleParticle(mover,settings,10,10,grid,moverId);
    expect(mover.state).toBe('settled');
    expect(mover.y).toBe(8);
    expect(mover.x).toBe(4);
    expect(mover.timer).toBe(settings.pileDuration);
    expect(grid[8*10+4]).toBe(moverId);
    expect(grid[9*10+4]).toBe(floorId);
  });

  it('can form a supported three-high stack with no overlapping occupied cells',()=>{
    const system=new ParticleSystem(20);system.disableWorker();
    const ids=[0,1,2].map(()=>system.spawn(4,9,4,9,'#aaa',1,'rock','default','square',settings));
    const grid=new Int32Array(100).fill(-1);
    for(const id of ids){
      const p=system.particles[id];p.state='destruct';p.timer=200;
      system.settleParticle(p,settings,10,10,grid,id);
    }
    expect(ids.map(id=>system.particles[id].state)).toEqual(['settled','settled','settled']);
    expect(ids.map(id=>system.particles[id].y)).toEqual([9,8,7]);
    expect([grid[9*10+4],grid[8*10+4],grid[7*10+4]]).toEqual(ids);
  });

  it('retains elapsed remain lifetime across dislodging and successful resettling',()=>{
    const system=new ParticleSystem(10);system.disableWorker();
    const id=system.spawn(4,9,4,9,'#aaa',1,'rock','default','square',settings);
    const p=system.particles[id];p.state='destruct';p.timer=200;
    const grid=new Int32Array(100).fill(-1);
    system.settleParticle(p,settings,10,10,grid,id);
    expect(p.timer).toBe(10000);
    system.update(3000,settings,10,10);
    expect(p.state).toBe('settled');
    p.state='destruct';p.timer=2000;
    const empty=new Int32Array(100).fill(-1);
    system.settleParticle(p,settings,10,10,empty,id);
    expect(p.state).toBe('settled');
    expect(p.timer).toBeCloseTo(7000,3);
  });

  it('does not replace destruct remaining life with 10 seconds if the entire grid is blocked',()=>{
    const system=new ParticleSystem(10);system.disableWorker();
    const id=system.spawn(4,9,4,9,'#aaa',1,'rock','default','square',settings);
    const p=system.particles[id];p.state='destruct';p.timer=250;
    const blocked=new Int32Array(100).fill(-5);
    system.settleParticle(p,settings,10,10,blocked,id);
    expect(p.state).toBe('destruct');
    expect(p.timer).toBe(250);
  });

  it('bounds remaining life to the material motion safety lifetime when settled particles lose support',()=>{
    const system=new ParticleSystem(10);system.disableWorker();
    const id=system.spawn(4,5,4,5,'#aaa',1,'rock','default','square',settings);
    const p=system.particles[id];p.state='settled';p.timer=10000;
    system.update(1000/60,settings,10,10);
    expect(p.state).toBe('destruct');
    expect(p.timer).toBeLessThanOrEqual(getMaterialMotionLifetimeMs('rock'));
  });
});
