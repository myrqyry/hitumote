import { describe, expect, it, vi } from 'vitest';
import * as curves from '../utils/curveEvaluator';
import { DEFAULT_SETTINGS } from '../constants';
import { ParticleSystem } from '../utils/physicsEngine';
import type { CurveData } from '../types';

describe('runtime fade curves', () => {
  function fade(curve: CurveData | null, progress: number) {
    const settings = { ...DEFAULT_SETTINGS, assemblyStyle:'instant' as const, fadeDuration: 1000, physicsGravity:0, physicsDrag:1, collisionRepulsion:0, ambientEmissionLevel:'off' as const, fadeOpacityCurve:curve, velocityCurve:curve };
    const system = new ParticleSystem(2);
    system.disableWorker();
    try {
      const id = system.spawn(100,100,100,100,'#fff',1,'rock','default','square',settings);
      const p = system.particles[id];
      p.state='fading'; p.timer = (1-progress)*1000 + 1000/60;
      p.remainingPileMs = 1000; p.vx=1;
      system.update(1000/60,settings,200,200);
      return {alpha:p.alpha,vx:p.vx};
    } finally { system.dispose(); }
  }

  it('uses the baked table for a persisted preset but preserves the curve within numerical tolerance', () => {
    const spy = vi.spyOn(curves,'sampleLUT');
    try {
      const curve = structuredClone(curves.CURVE_PULSE);
      const progress = 0.37123;
      const expected = curves.evaluateCurve(curve,progress);
      const result = fade(curve,progress);
      expect(spy).toHaveBeenCalledTimes(2);
      expect(Math.abs(result.alpha-expected)).toBeLessThan(0.000006);
      expect(Math.abs(result.vx-expected)).toBeLessThan(0.000006);
    } finally { spy.mockRestore(); }
  });

  it('does not approximate narrow imported curves or null defaults', () => {
    const spy = vi.spyOn(curves,'sampleLUT');
    try {
      const curve = {points:[{pos:[0,1]},{pos:[0.50001,0]},{pos:[0.50002,1]},{pos:[1,0]}]} as CurveData;
      const progress = 0.500015;
      const expected = curves.evaluateCurve(curve,progress);
      const result = fade(curve,progress);
      expect(result.alpha).toBeCloseTo(expected,9);
      expect(result.vx).toBeCloseTo(expected,9);
      expect(fade(null,0.25)).toEqual({alpha:0.75,vx:0.75});
      expect(spy).not.toHaveBeenCalled();
    } finally { spy.mockRestore(); }
  });
});
