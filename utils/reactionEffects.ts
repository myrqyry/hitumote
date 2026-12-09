import { ReactionEffect, ReactionEffectParticle, ReactionEffectType } from '../types';

export function spawnReactionEffect(
  reactionEffects: ReactionEffect[],
  type: ReactionEffectType,
  x: number,
  y: number,
  baseColor?: string,
  effectIntensity: number = 1,
  effectLifetime: number = 1
): ReactionEffect {
  const effect: ReactionEffect = {
    type,
    x,
    y,
    age: 0,
    lifetime: getEffectLifetime(type) * effectLifetime,
    color: baseColor || getEffectDefaultColor(type),
    scale: 1,
    particles: [],
  };

  const baseCount = getEffectParticleCount(type);
  const count = Math.max(1, Math.round(baseCount * effectIntensity));
  for (let i = 0; i < count; i++) {
    effect.particles.push(createEffectParticle(type, effect.color, i, count));
  }

  reactionEffects.push(effect);
  if (reactionEffects.length > 50) {
    reactionEffects.shift();
  }
  return effect;
}

export function updateReactionEffects(dt: number, reactionEffects: ReactionEffect[]): void {
  for (let i = reactionEffects.length - 1; i >= 0; i--) {
    const effect = reactionEffects[i];
    effect.age += dt;

    if (effect.age >= effect.lifetime) {
      reactionEffects.splice(i, 1);
      continue;
    }

    const progress = effect.age / effect.lifetime;

    for (let j = 0; j < effect.particles.length; j++) {
      const p = effect.particles[j];
      p.x += p.vx * (dt / 16);
      p.y += p.vy * (dt / 16);

      if (effect.type === 'spark_burst') {
        p.vy += 0.1 * (dt / 16);
        p.alpha = 1 - progress;
      } else if (effect.type === 'steam_puff' || effect.type === 'smoke_plume') {
        p.size += 0.02 * (dt / 16);
        p.alpha = (1 - progress) * 0.3;
      } else if (effect.type === 'acid_bubble') {
        p.alpha = Math.sin(progress * Math.PI) * 0.7;
      } else if (effect.type === 'magic_sparkle') {
        p.alpha = (1 - progress) * (0.5 + 0.5 * Math.sin(effect.age * 0.02));
      } else if (effect.type === 'glow_pulse' || effect.type === 'explosion_flash') {
        p.size = effect.type === 'glow_pulse' ? 4 + progress * 20 : 20 + progress * 40;
        p.alpha = (1 - progress) * (effect.type === 'glow_pulse' ? 0.5 : 1);
      } else if (effect.type === 'splash') {
        p.vy += 0.15 * (dt / 16);
        p.alpha = 1 - progress;
      } else if (effect.type === 'embers') {
        p.vx += Math.sin(effect.age * 0.01 + j) * 0.05 * (dt / 16);
        p.alpha = (1 - progress) * (0.8 + 0.2 * Math.sin(effect.age * 0.05));
      } else if (effect.type === 'dust_scatter') {
        p.vy += 0.12 * (dt / 16);
        p.vx *= Math.pow(0.94, dt / 16);
        p.alpha = (1 - progress) * 0.85;
      } else if (effect.type === 'frost_crackle') {
        p.vx *= Math.pow(0.92, dt / 16);
        p.vy *= Math.pow(0.92, dt / 16);
        p.alpha = (1 - progress) * (0.65 + 0.35 * Math.cos(progress * Math.PI * 5 + j));
        p.size = Math.max(1, 2 * (1 - progress));
      } else if (effect.type === 'vapor_jet') {
        p.vy -= 0.025 * (dt / 16);
        p.size += 0.035 * (dt / 16);
        p.alpha = (1 - progress) * 0.55;
      } else if (effect.type === 'shock_ring') {
        // Radial points form an expanding ring, not a filled flash.
        p.alpha = (1 - progress) ** 2;
        p.size = 1 + (1 - progress) * 2;
      } else if (effect.type === 'acid_fizz') {
        p.vx += (Math.random() - 0.5) * 0.2;
        p.alpha = 1 - progress;
        p.size *= Math.pow(0.95, dt / 16);
      }
      // The ambient layer is intentionally quieter than triggered reactions.
      if (effect.ambient) p.alpha *= 0.55;
    }
  }
}

function getEffectLifetime(type: ReactionEffectType): number {
  switch (type) {
    case 'steam_puff': return 300;
    case 'spark_burst': return 400;
    case 'acid_bubble': return 800;
    case 'magic_sparkle': return 700;
    case 'glow_pulse': return 300;
    case 'smoke_plume': return 400;
    case 'splash': return 300;
    case 'embers': return 600;
    case 'acid_fizz': return 600;
    case 'explosion_flash': return 200;
    case 'dust_scatter': return 380;
    case 'frost_crackle': return 520;
    case 'vapor_jet': return 650;
    case 'shock_ring': return 320;
    default: return 500;
  }
}

function getEffectDefaultColor(type: ReactionEffectType): string {
  switch (type) {
    case 'steam_puff': return 'rgb(220, 220, 230)';
    case 'spark_burst': return 'rgb(255, 180, 50)';
    case 'acid_bubble': return 'rgb(100, 255, 100)';
    case 'magic_sparkle': return 'rgb(200, 150, 255)';
    case 'glow_pulse': return 'rgb(255, 255, 200)';
    case 'smoke_plume': return 'rgb(80, 60, 80)';
    case 'splash': return 'rgb(200, 220, 255)';
    case 'embers': return 'rgb(255, 100, 20)';
    case 'acid_fizz': return 'rgb(150, 255, 50)';
    case 'explosion_flash': return 'rgb(255, 255, 255)';
    case 'dust_scatter': return 'rgb(190, 160, 110)';
    case 'frost_crackle': return 'rgb(180, 235, 255)';
    case 'vapor_jet': return 'rgb(225, 240, 255)';
    case 'shock_ring': return 'rgb(255, 240, 190)';
    default: return 'rgb(255, 255, 255)';
  }
}

function getEffectParticleCount(type: ReactionEffectType): number {
  switch (type) {
    case 'steam_puff': return 8;
    case 'spark_burst': return 12;
    case 'acid_bubble': return 5;
    case 'magic_sparkle': return 10;
    case 'glow_pulse': return 1;
    case 'smoke_plume': return 6;
    case 'splash': return 6;
    case 'embers': return 10;
    case 'acid_fizz': return 15;
    case 'explosion_flash': return 1;
    case 'dust_scatter': return 8;
    case 'frost_crackle': return 8;
    case 'vapor_jet': return 7;
    case 'shock_ring': return 16;
    default: return 6;
  }
}

function createEffectParticle(type: ReactionEffectType, color: string, index: number, total: number): ReactionEffectParticle {
  const angle = (index / total) * Math.PI * 2 + Math.random() * 0.3;

  switch (type) {
    case 'steam_puff':
      return {
        x: (Math.random() - 0.5) * 6,
        y: 0,
        vx: (Math.random() - 0.5) * 0.5,
        vy: -1 - Math.random() * 1.5,
        alpha: 0.7 + Math.random() * 0.3,
        size: 3 + Math.random() * 4,
        color,
      };
    case 'spark_burst': {
      const sparkSpeed = 2 + Math.random() * 3;
      return {
        x: 0,
        y: 0,
        vx: Math.cos(angle) * sparkSpeed,
        vy: Math.sin(angle) * sparkSpeed - 1,
        alpha: 1,
        size: 1.5 + Math.random() * 1.5,
        color: Math.random() > 0.3 ? color : 'rgb(255, 255, 200)',
      };
    }
    case 'acid_bubble':
      return {
        x: (Math.random() - 0.5) * 8,
        y: 0,
        vx: (Math.random() - 0.5) * 0.3,
        vy: -0.5 - Math.random() * 0.8,
        alpha: 0.6 + Math.random() * 0.3,
        size: 2 + Math.random() * 4,
        color,
      };
    case 'magic_sparkle': {
      const magicSpeed = 1.5 + Math.random() * 2;
      return {
        x: 0,
        y: 0,
        vx: Math.cos(angle) * magicSpeed,
        vy: Math.sin(angle) * magicSpeed,
        alpha: 1,
        size: 1 + Math.random() * 2,
        color: Math.random() > 0.5 ? color : getRandomMagicColor(),
      };
    }
    case 'glow_pulse':
      return { x: 0, y: 0, vx: 0, vy: 0, alpha: 0.8, size: 4, color };
    case 'smoke_plume':
      return {
        x: (Math.random() - 0.5) * 4,
        y: 0,
        vx: (Math.random() - 0.5) * 0.2,
        vy: -0.8 - Math.random() * 0.6,
        alpha: 0.5,
        size: 4 + Math.random() * 3,
        color,
      };
    case 'splash': {
      const splashAngle = Math.PI + (Math.random() - 0.5) * Math.PI;
      const splashSpeed = 1 + Math.random() * 2;
      return {
        x: 0,
        y: 0,
        vx: Math.cos(splashAngle) * splashSpeed,
        vy: Math.sin(splashAngle) * splashSpeed,
        alpha: 0.8,
        size: 1.5 + Math.random(),
        color,
      };
    }
    case 'embers':
      return {
        x: (Math.random() - 0.5) * 10,
        y: (Math.random() - 0.5) * 6,
        vx: (Math.random() - 0.5) * 0.8,
        vy: -0.3 - Math.random() * 0.5,
        alpha: 0.7 + Math.random() * 0.3,
        size: 1 + Math.random() * 2,
        color: Math.random() > 0.5 ? color : 'rgb(255, 200, 50)',
      };
    case 'acid_fizz':
      return {
        x: (Math.random() - 0.5) * 6,
        y: (Math.random() - 0.5) * 6,
        vx: (Math.random() - 0.5) * 1,
        vy: -0.5 - Math.random() * 1,
        alpha: 1,
        size: 1 + Math.random() * 2,
        color,
      };
    case 'dust_scatter': {
      const a = Math.PI + (index / total) * Math.PI;
      const speed = 0.6 + Math.random() * 1.5;
      return { x: 0, y: 0, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed - 0.3, alpha: 0.85, size: 1 + Math.random(), color };
    }
    case 'frost_crackle': {
      const speed = 0.7 + Math.random() * 1.4;
      return { x: 0, y: 0, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, alpha: 1, size: 2, color: index % 3 === 0 ? '#ffffff' : color };
    }
    case 'vapor_jet':
      return { x: (Math.random() - 0.5) * 2, y: 0, vx: (Math.random() - 0.5) * 0.6, vy: -1.5 - Math.random() * 0.8, alpha: 0.55, size: 2 + Math.random(), color };
    case 'shock_ring': {
      const a = (index / total) * Math.PI * 2;
      return { x: Math.cos(a), y: Math.sin(a), vx: Math.cos(a) * 1.4, vy: Math.sin(a) * 1.4, alpha: 1, size: 3, color };
    }
    case 'explosion_flash':
      return { x: 0, y: 0, vx: 0, vy: 0, alpha: 1, size: 20, color };
    default:
      return { x: 0, y: 0, vx: 0, vy: 0, alpha: 1, size: 3, color };
  }
}

function getRandomMagicColor(): string {
  const colors = [
    'rgb(100, 200, 255)',
    'rgb(255, 100, 200)',
    'rgb(200, 255, 100)',
    'rgb(255, 200, 100)',
  ];
  return colors[Math.floor(Math.random() * colors.length)];
}
