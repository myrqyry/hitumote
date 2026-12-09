import { describe, expect, it } from 'vitest';
import type { ReactionEffect, ReactionEffectType } from '../types';
import { spawnReactionEffect, updateReactionEffects } from '../utils/reactionEffects';

function effect(type: ReactionEffect['type']): ReactionEffect {
  return {
    type,
    x: 0,
    y: 0,
    age: 0,
    lifetime: 2000,
    color: 'rgb(255,100,20)',
    scale: 1,
    particles: [{
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      alpha: 1,
      size: 10,
      color: 'rgb(255,100,20)',
    }],
  };
}

function advance(type: ReactionEffect['type'], dt: number, totalMs: number): ReactionEffect {
  const current = effect(type);
  for (let elapsed = 0; elapsed < totalMs; elapsed += dt) {
    updateReactionEffects(dt, [current]);
  }
  return current;
}

const EFFECT_TYPES: ReactionEffectType[] = [
  'steam_puff',
  'spark_burst',
  'acid_bubble',
  'magic_sparkle',
  'glow_pulse',
  'smoke_plume',
  'splash',
  'embers',
  'acid_fizz',
  'explosion_flash',
  'dust_scatter',
  'frost_crackle',
  'vapor_jet',
  'shock_ring',
];

describe('reaction effect coverage', () => {
  it('gives every declared effect drawable particles and a finite lifetime', () => {
    for (const type of EFFECT_TYPES) {
      const effects: ReactionEffect[] = [];
      const spawned = spawnReactionEffect(effects, type, 10, 20);

      expect(spawned.particles.length, type).toBeGreaterThan(0);
      expect(spawned.lifetime, type).toBeGreaterThan(0);
      expect(Number.isFinite(spawned.lifetime), type).toBe(true);

      updateReactionEffects(spawned.lifetime, effects);
      expect(effects, type).toHaveLength(0);
    }
  });
});

describe('ambient emission opacity', () => {
  it('applies the same subtle opacity scale at spawn and on animation updates', () => {
    const effects: ReactionEffect[] = [];
    const e = spawnReactionEffect(effects, 'magic_sparkle', 0, 0, undefined, 0.2, 0.65);
    e.ambient = true;
    e.particles[0].alpha *= 0.55;
    expect(e.particles[0].alpha).toBeCloseTo(0.55, 6);
    updateReactionEffects(1, effects);
    const firstExpected = (1 - e.age / e.lifetime) * (0.5 + 0.5 * Math.sin(e.age * 0.02)) * 0.55;
    expect(e.particles[0].alpha).toBeCloseTo(firstExpected, 6);
    updateReactionEffects(1, effects);
    const secondExpected = (1 - e.age / e.lifetime) * (0.5 + 0.5 * Math.sin(e.age * 0.02)) * 0.55;
    expect(e.particles[0].alpha).toBeCloseTo(secondExpected, 6);
  });
});

describe('reaction effect elapsed-time consistency', () => {
  it('keeps ember horizontal drift comparable at 30 and 60 FPS', () => {
    const at60 = advance('embers', 16, 960).particles[0].vx;
    const at30 = advance('embers', 32, 960).particles[0].vx;

    expect(Math.abs(at60 - at30)).toBeLessThan(0.02);
  });

  it('shrinks acid fizz by elapsed time instead of rendered frame count', () => {
    const at60 = advance('acid_fizz', 16, 960).particles[0].size;
    const at30 = advance('acid_fizz', 32, 960).particles[0].size;

    expect(at60).toBeCloseTo(at30, 5);
  });
});

describe('new contact animations', () => {
  it('expands a ring of separate particles and fades it out', () => {
    const effects: ReactionEffect[] = [];
    const ring = spawnReactionEffect(effects, 'shock_ring', 10, 20);
    expect(ring.particles).toHaveLength(16);
    expect(ring.particles.every(p => Math.abs(Math.hypot(p.x, p.y) - 1) < 0.001)).toBe(true);
    updateReactionEffects(80, effects);
    expect(ring.particles.every(p => Math.hypot(p.x, p.y) > 7 && p.alpha < 1)).toBe(true);
    updateReactionEffects(240, effects);
    expect(effects).toHaveLength(0);
  });

  it('makes vapor rise and expand, while loose dust loses horizontal speed', () => {
    const effects: ReactionEffect[] = [];
    const vapor = spawnReactionEffect(effects, 'vapor_jet', 0, 0);
    const dust = spawnReactionEffect(effects, 'dust_scatter', 0, 0);
    const originalSize = vapor.particles[0].size;
    const originalSpeed = Math.abs(dust.particles[0].vx);
    updateReactionEffects(64, effects);
    expect(vapor.particles[0].y).toBeLessThan(0);
    expect(vapor.particles[0].size).toBeGreaterThan(originalSize);
    expect(Math.abs(dust.particles[0].vx)).toBeLessThan(originalSpeed);
  });
});
