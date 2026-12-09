import { describe, expect, it, vi } from 'vitest';
import {
  CANVAS_DOWNSAMPLE_FACTOR,
  getDownsampledCanvasStyle,
  initializeParticleRuntime,
} from '../components/R3FCanvas';
import { EFFECT_COLOR_CACHE_MAX, getCachedEffectColor } from '../components/hooks/useParticleRenderer';
import { ParticleSystem } from '../utils/physicsEngine';

describe('canvas render scale math', () => {
  it('maps internal canvas dimensions using the selected screen pixel scale', () => {
    const defaultStyle = getDownsampledCanvasStyle(320, 180, 4);
    const detailedStyle = getDownsampledCanvasStyle(320, 180, 2);

    expect(CANVAS_DOWNSAMPLE_FACTOR).toBe(4);
    expect(defaultStyle.width).toBe('1280px');
    expect(defaultStyle.height).toBe('720px');
    expect(detailedStyle.width).toBe('640px');
    expect(detailedStyle.height).toBe('360px');
    expect(detailedStyle.imageRendering).toBe('pixelated');
  });

  it('fits the preview using the selected screen pixel scale', async () => {
    const { fitCanvasInStage } = await import('../components/hooks/useCanvasSize');

    expect(fitCanvasInStage(320, 180, 1280, 720, 4)).toEqual({ width: 1280, height: 720 });
    expect(fitCanvasInStage(320, 180, 1280, 720, 2)).toEqual({ width: 640, height: 360 });
  });

  it('evicts one least-recently-used effect color on insertion', () => {
    const cache = new Map<string, { r: number; g: number; b: number }>();
    for (let i = 0; i < EFFECT_COLOR_CACHE_MAX; i += 1) {
      cache.set(`#${i.toString(16).padStart(6, '0')}`, { r: i, g: i, b: i });
    }

    getCachedEffectColor(cache, '#000000');
    getCachedEffectColor(cache, '#ffffff');

    expect(cache.size).toBe(EFFECT_COLOR_CACHE_MAX);
    expect(cache.has('#000001')).toBe(false);
    expect(cache.has('#000000')).toBe(true);
    expect(cache.has('#ffffff')).toBe(true);
  });

  it('clears active clusters when particle runtime is recreated', () => {
    const systemRef = { current: null as ParticleSystem | null };
    const animationControllerRef = { current: null };
    const activeClustersRef = { current: new Map<string, unknown>([['stale-cluster', {}]]) };

    initializeParticleRuntime(10, systemRef, animationControllerRef, activeClustersRef);

    expect(systemRef.current).toBeInstanceOf(ParticleSystem);
    expect(animationControllerRef.current).not.toBeNull();
    expect(activeClustersRef.current.size).toBe(0);
  });

  it('disposes the previous system before replacing the runtime', () => {
    const systemRef = { current: null as ParticleSystem | null };
    const animationControllerRef = { current: null };
    const activeClustersRef = { current: new Map<string, unknown>() };

    initializeParticleRuntime(10, systemRef, animationControllerRef, activeClustersRef);
    const oldSystem = systemRef.current!;
    const disposeSpy = vi.spyOn(oldSystem, 'dispose');

    initializeParticleRuntime(20, systemRef, animationControllerRef, activeClustersRef);

    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(systemRef.current).not.toBe(oldSystem);
  });
});
