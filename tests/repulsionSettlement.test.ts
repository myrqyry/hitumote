import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { ParticleSystem } from '../utils/physicsEngine';
import { getMaterialMotionLifetimeMs } from '../utils/materialMotion';

const base = {
  ...DEFAULT_SETTINGS, assemblyStyle: 'instant' as const,
  physicsGravity: 0.35,
  physicsDrag: 0.96,
  pileDuration: 10_000,
  fadeDuration: 1500,
  destructForce: 0,
  trailLength: 0,
};

function run(repulsion: number) {
  const system = new ParticleSystem(280);
  system.disableWorker();
  const settings = {...base, collisionRepulsion: repulsion};
  try {
    for (let i = 0; i < 225; i++) {
      const x = 65 + (i % 15), y = 16 + Math.floor(i / 15);
      const idx = system.spawn(x, y, x, y, '#bbb', 1, 'sand', 'default', 'square', settings);
      const p = system.particles[idx];
      p.state = 'destruct';
      p.timer = getMaterialMotionLifetimeMs('sand');
      p.vx = 0;
      p.vy = 0;
    }
    const reports: {step:number;settled:number;moving:number;maxY:number}[] = [];
    for(let step = 1;step <= 600;step++){
      system.update(1000 / 60, settings, 160, 150);
      if([120,240,360,600].includes(step)) {
        let settled=0,moving=0,maxY=0;
        for(const id of system.activeIndices){const p=system.particles[id];if(p.state==='settled')settled++; if(p.state==='destruct')moving++;maxY=Math.max(maxY,p.y)}
        reports.push({step,settled,moving,maxY});
      }
    }
    return reports;
  } finally {system.dispose();}
}

describe('particle repulsion permits sand to settle', () => {
  it('compares no repulsion, default repulsion and maximum UI repulsion', () => {
    const old=vi.spyOn(Math, 'random');
    old.mockReturnValue(0.25);
    try {
      const zero=run(0), normal=run(0.35), high=run(2);
      expect(zero[1].settled).toBeGreaterThan(100);
      expect(normal[1].settled).toBeGreaterThan(150);
      expect(high[1].settled).toBeGreaterThan(150);
    }finally{old.mockRestore();}
  });

  it('does not levitate a moving particle one cell above another moving pixel at UI-max repulsion', () => {
    const s = {...base, collisionRepulsion: 2};
    const system = new ParticleSystem(8);
    system.disableWorker();
    try {
      const movingId = system.spawn(80,80,80,80,'#bbb',1,'sand','default','square',s);
      const supportId = system.spawn(80,81,80,81,'#bbb',1,'sand','default','square',s);
      const support = system.particles[supportId];
      support.state = 'destruct'; support.timer = getMaterialMotionLifetimeMs('sand');
      const moving = system.particles[movingId];
      moving.state = 'destruct'; moving.timer = getMaterialMotionLifetimeMs('sand');
      moving.vx = 0; moving.vy = 0;
      system.update(1000/60,s,160,150);
      expect(moving.y).toBeGreaterThanOrEqual(80);
      expect(moving.vy).toBeGreaterThanOrEqual(0);
    } finally {system.dispose();}
  });
});
