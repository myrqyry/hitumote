import { describe, expect, it, vi } from 'vitest';
import { ASSEMBLY_STYLE_OPTIONS, DESTRUCT_STYLE_OPTIONS, DEFAULT_SETTINGS } from '../constants';
import { ParticleSystem } from '../utils/physicsEngine';
import { applyDestructStyle, DESTRUCT_STYLES } from '../utils/destructStyles';

function seededSystem(style: typeof DEFAULT_SETTINGS.destructStyle) {
  const settings = {
    ...DEFAULT_SETTINGS,
    assemblyStyle: 'instant' as const,
    destructStyle: style,
    sustainDuration: 0,
    physicsGravity: 0,
    physicsDrag: 1,
    collisionRepulsion: 0,
    destructForce: 6,
  };
  const system = new ParticleSystem(8);
  system.disableWorker();
  const id = system.spawn(80, 75, 90, 90, '#bbbbbb', 1, 'rock', 'default', 'square', settings);
  return { system, settings, p: system.particles[id] };
}

describe('every offered style reaches actual particle behavior', () => {
  it('has an explicit destruction implementation for every visible option', () => {
    expect(Object.keys(DESTRUCT_STYLES).sort()).toEqual(
      DESTRUCT_STYLE_OPTIONS.map(({ value }) => value).sort()
    );
  });

  it.each(DESTRUCT_STYLE_OPTIONS)('$label applies a finite nonzero movement impulse', ({ value }) => {
    const { system, settings, p } = seededSystem(value);
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.31);
    try {
      system.update(16, settings, 200, 200);
      expect(p.state).toBe('destruct');
      expect(Number.isFinite(p.vx)).toBe(true);
      expect(Number.isFinite(p.vy)).toBe(true);
      expect(Math.hypot(p.vx, p.vy)).toBeGreaterThan(0);
    } finally { random.mockRestore(); system.dispose(); }
  });

  it.each(ASSEMBLY_STYLE_OPTIONS)('$label reaches its emote target and sustains', ({ value }) => {
    const settings = {
      ...DEFAULT_SETTINGS,
      assemblyStyle: value,
      assemblyDuration: 200,
      sustainDuration: 1000,
      physicsGravity: 0,
    };
    const system = new ParticleSystem(8);
    system.disableWorker();
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.31);
    try {
      const id = system.spawn(80, 75, 90, 90, '#bbb', 1, 'rock', 'default', 'square', settings);
      const p = system.particles[id];
      expect(p.state).toBe(value === 'instant' ? 'sustain' : 'assemble');
      if (p.state === 'assemble') {
        expect(Number.isFinite(p.sx)).toBe(true);
        expect(Number.isFinite(p.sy)).toBe(true);
        system.update(200, settings, 200, 200);
      }
      expect(p.state).toBe('sustain');
      expect(p.x).toBe(80);
      expect(p.y).toBe(75);
    } finally { random.mockRestore(); system.dispose(); }
  });

  it.each([
    ['drop', 'down'], ['rain', 'down'], ['rise', 'up'],
    ['fountain', 'up'], ['wind', 'right'], ['cone_spray', 'up'],
  ] as const)('%s produces its advertised initial %s motion', (value, direction) => {
    const { system, settings, p } = seededSystem(value);
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.31);
    try {
      applyDestructStyle(p, settings, 1);
      const directionVelocity = direction === 'right' ? p.vx : p.vy;
      expect(directionVelocity * (direction === 'up' ? -1 : 1)).toBeGreaterThan(0);
    } finally { random.mockRestore(); system.dispose(); }
  });
});

describe('claimed style behavior', () => {
  it('Bounce always launches upward, including the largest downward random component', () => {
    const {system,settings,p}=seededSystem('bounce');
    const random=vi.spyOn(Math,'random');
    try {
      random.mockReturnValueOnce(0.25).mockReturnValueOnce(0.999);
      applyDestructStyle(p,settings,1);
      expect(p.vy).toBeLessThan(0);
    } finally {random.mockRestore();system.dispose();}
  });

  it('does not carry a partial Pop scale into a reused Instant particle', () => {
    const {system,settings,p}=seededSystem('drop');
    try {
      p.renderScale=0.01;
      system.kill(p.id);
      const index=system.spawn(80,75,90,90,'#bbb',1,'rock','default','square',settings);
      expect(system.particles[index].renderScale ?? 1).toBe(1);
    } finally {system.dispose();}
  });

  it('seeds an actual chain reaction from particles entering destruct state', () => {
    const { system, settings, p } = seededSystem('chain');
    try {
      system.update(16, settings, 200, 200);
      expect(p.state).toBe('destruct');
      expect(p.chainReactionPotential).toBe(true);
    } finally { system.dispose(); }
  });

  it('does not pre-seed every particle and propagates a chain to a close neighbor', () => {
    const { system, settings, p } = seededSystem('chain');
    const id2 = system.spawn(81, 75, 90, 90, '#aaaaaa', 1, 'rock', 'default', 'square', settings);
    const neighbor = system.particles[id2];
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      system.update(16, settings, 200, 200);
      expect(p.chainReactionPotential).toBe(true);
      expect(neighbor.chainReactionPotential).toBe(false);
      p.x = 80; p.y = 75; p.vx = 0; p.vy = 0;
      neighbor.x = 81; neighbor.y = 75; neighbor.vx = 0; neighbor.vy = 0;
      system.update(16, settings, 200, 200);
      expect(neighbor.chainReactionPotential).toBe(true);
    } finally { random.mockRestore(); system.dispose(); }
  });

  it('bursts a firework after a bounded ascent even if gravity is zero', () => {
    const { system, settings, p } = seededSystem('firework');
    try {
      system.update(16, settings, 200, 200);
      expect(p.fireworkBurstPending).toBe(true);
      // A zero-gravity particle never reaches a natural apex. It must still burst.
      for (let n = 0; n < 40 && p.fireworkBurstPending; n++) {
        p.vy = -1;
        system.update(16, settings, 200, 200);
      }
      expect(p.fireworkBurstPending).toBe(false);
    } finally { system.dispose(); }
  });

  it('launches a firework then changes velocity into a radial burst at its apex', () => {
    const { system, settings, p } = seededSystem('firework');
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.2);
    try {
      system.update(16, settings, 200, 200);
      expect(p.fireworkBurstPending).toBe(true);
      p.vy = 0;
      system.update(16, settings, 200, 200);
      expect(p.fireworkBurstPending).toBe(false);
      expect(Math.hypot(p.vx, p.vy)).toBeGreaterThan(0);
    } finally { random.mockRestore(); system.dispose(); }
  });

  it('portal style warps particle position instead of only applying ordinary random velocity', () => {
    const { system, settings, p } = seededSystem('portal');
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.3);
    try {
      const start = { x: p.x, y: p.y };
      applyDestructStyle(p, settings, 1);
      expect(Math.hypot(p.x - start.x, p.y - start.y)).toBeGreaterThan(5);
    } finally { random.mockRestore(); system.dispose(); }
  });

  it('resets style-specific state when a particle pool slot is reused', () => {
    const { system, settings, p } = seededSystem('firework');
    try {
      applyDestructStyle(p, settings, 1);
      expect(p.fireworkBurstPending).toBe(true);
      const index = p.id;
      system.kill(index);
      const reused = system.spawn(80, 75, 90, 90, '#bbbbbb', 1, 'rock', 'default', 'square', settings);
      expect(system.particles[reused].fireworkBurstPending).toBe(false);
      expect(system.particles[reused].chainReactionPotential).toBe(false);
    } finally { system.dispose(); }
  });

  it('magnetic assembly follows a curved attraction path rather than a generic straight scatter', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.2);
    const settings = { ...DEFAULT_SETTINGS, assemblyStyle: 'magnetic' as const, assemblyDuration: 1000 };
    const system = new ParticleSystem(8);
    system.disableWorker();
    try {
      const id = system.spawn(80, 75, 90, 90, '#bbbbbb', 1, 'rock', 'default', 'square', settings);
      const p = system.particles[id];
      const origin = { x: p.sx, y: p.sy };
      system.update(500, settings, 200, 200);
      // The path bends relative to the direct start -> target line.
      const dx = p.tx - origin.x, dy = p.ty - origin.y;
      const cross = Math.abs((p.x - origin.x) * dy - (p.y - origin.y) * dx);
      expect(cross).toBeGreaterThan(1);
    } finally { random.mockRestore(); system.dispose(); }
  });
});
