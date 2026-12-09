import { describe, expect, it, vi } from 'vitest';
import { ASSEMBLY_STYLE_OPTIONS, DEFAULT_SETTINGS } from '../constants';
import { ParticleSystem } from '../utils/physicsEngine';
import type { AppSettings } from '../types';

function fixture(style: AppSettings['assemblyStyle'], duration = 900) {
  const settings = {...DEFAULT_SETTINGS, assemblyStyle: style, assemblyDuration: duration, sustainDuration: 2000};
  const system = new ParticleSystem(16);
  system.disableWorker();
  const p = system.particles[system.spawn(160, 150, 164, 154, '#bbb', 1, 'rock', 'default', 'square', settings)];
  return {system, settings, p};
}

describe('assembly trajectories throughout the animation', () => {
  it.each(ASSEMBLY_STYLE_OPTIONS)('$label has finite monotone target distance, bounded scale and exact final alignment', ({value}) => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.31);
    const {system, settings, p} = fixture(value);
    try {
      let remaining = Math.hypot(p.x-p.tx,p.y-p.ty);
      for (let i=0;i<90;i++) {
        system.update(10,settings,800,600);
        const distance = Math.hypot(p.x-p.tx,p.y-p.ty);
        expect(Number.isFinite(distance)).toBe(true);
        expect(distance).toBeLessThanOrEqual(remaining+1e-7);
        expect(p.renderScale ?? 1).toBeGreaterThan(0);
        expect(p.renderScale ?? 1).toBeLessThanOrEqual(1);
        remaining=distance;
      }
      expect(p.state).toBe('sustain');
      expect([p.x,p.y]).toEqual([p.tx,p.ty]);
    } finally {system.dispose();random.mockRestore();}
  });

  it.each(['spiral','vortex','orbit'] as const)('%s retains visible rotation at mid-entrance', style => {
    const {system,settings,p}=fixture(style);
    try {
      const radius=Math.hypot(p.x-p.tx,p.y-p.ty);
      for(let i=0;i<45;i++)system.update(10,settings,800,600);
      expect(Math.hypot(p.x-p.tx,p.y-p.ty)/radius).toBeGreaterThan(0.25);
    } finally {system.dispose();}
  });

  it('Implode accelerates in the first half instead of almost finishing immediately',()=>{
    const {system,settings,p}=fixture('implode');
    try {
      const start=Math.hypot(p.x-p.tx,p.y-p.ty);
      for(let i=0;i<45;i++)system.update(10,settings,800,600);
      expect(Math.hypot(p.x-p.tx,p.y-p.ty)/start).toBeGreaterThan(0.5);
    } finally {system.dispose();}
  });

  it.each(ASSEMBLY_STYLE_OPTIONS)('$label respects zero duration at spawn',({value})=>{
    const {system,p}=fixture(value,0);
    try {
      expect(p.state).toBe('sustain');
      expect([p.x,p.y]).toEqual([p.tx,p.ty]);
      expect(p.renderScale ?? 1).toBe(1);
    } finally {system.dispose();}
  });
});
