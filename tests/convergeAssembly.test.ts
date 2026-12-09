import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { ParticleSystem } from '../utils/physicsEngine';
import { particleRenderCoordinate } from '../utils/renderingUtils';

describe('Converge entrance', () => {
  it('renders fractional assembly motion without sacrificing exact material pixel alignment', () => {
    expect(particleRenderCoordinate(100.25, 1, true)).toBe(100.75);
    expect(particleRenderCoordinate(100.75, 1, true)).toBe(101.25);
    expect(particleRenderCoordinate(100.75, 1, false)).toBe(100.5);
    expect(particleRenderCoordinate(100, 1, true)).toBe(particleRenderCoordinate(100, 1, false));
  });
  it('spreads individual pixels from the center with staggered monotone progress and lands exactly on the target grid', () => {
    const settings = { ...DEFAULT_SETTINGS, assemblyStyle: 'converge' as const, assemblyDuration: 900 };
    const system = new ParticleSystem(64);
    system.disableWorker();
    try {
      const map = {
        width: 8, height: 8,
        particles: Array.from({length:64}, (_, i) => ({
          localX: i % 8, localY: Math.floor(i / 8),
          color: '#ffddaa', alpha: 1, material: 'rock' as const, variant: 'default' as const,
        })),
      };
      system.spawnFromMaterialMap(100,100,map,settings,'converge-fixture');
      const particles = system.activeIndices.map(i => system.particles[i]);
      expect(particles.every(p => p.x === 104 && p.y === 104)).toBe(true);
      const previous = particles.map(p => Math.hypot(p.tx-p.x,p.ty-p.y));
      const midProgress = new Set<number>();
      for (let frame=1;frame<=90;frame++) {
        system.update(10,settings,300,300);
        particles.forEach((p,i) => {
          const dx=p.tx-p.cx, dy=p.ty-p.cy;
          const total=dx*dx+dy*dy;
          if(total>0) {
            const progress=((p.x-p.cx)*dx+(p.y-p.cy)*dy)/total;
            expect(progress).toBeGreaterThanOrEqual(-1e-8);
            expect(progress).toBeLessThanOrEqual(1+1e-8);
            if(frame===30)midProgress.add(Math.round(progress*1000));
          }
          const remaining=Math.hypot(p.tx-p.x,p.ty-p.y);
          expect(remaining).toBeLessThanOrEqual(previous[i]+1e-8);
          previous[i]=remaining;
        });
      }
      expect(midProgress.size).toBeGreaterThan(8);
      expect(particles.every(p=>p.state==='sustain' && p.x===p.tx && p.y===p.ty)).toBe(true);
    } finally { system.dispose(); }
  });
});
