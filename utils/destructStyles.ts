import { Particle, AppSettings } from '../types';

import { ReactionEffectType } from '../types';

export type DestructStyleFn = (p: Particle, settings: AppSettings, speed: number, spawnEffect?: (type: ReactionEffectType, x: number, y: number, color?: string) => void) => void;

function applyExplodeDefault(p: Particle, settings: AppSettings, speed: number): void {
    const angle = Math.random() * Math.PI * 2;
    const force = settings.destructForce * (0.5 + Math.random() * 0.7) * speed;
    const upwardPop = 2.5 + Math.random() * 1.5;
    p.vx = Math.cos(angle) * force;
    p.vy = Math.sin(angle) * force - upwardPop;
    if (Math.abs(p.vx) < 0.1 && Math.abs(p.vy) < 0.1) {
        p.state = 'fading';
        p.timer = settings.fadeDuration;
    }
}

const DESTRUCT_STYLES: Record<string, DestructStyleFn> = {
    drop(p, settings, speed) {
        p.vx = (Math.random() - 0.5) * 0.6 * speed;
        p.vy = settings.destructForce * 0.3 * speed;
    },
    shatter(p, settings, speed) {
        const angle = Math.random() * Math.PI * 2;
        const force = settings.destructForce * (0.8 + Math.random() * 2.5) * speed;
        p.vx = Math.cos(angle) * force;
        p.vy = Math.sin(angle) * force - Math.random() * settings.destructForce * speed;
    },
    fountain(p, settings, speed) {
        p.vx = (Math.random() - 0.5) * settings.destructForce * 1.5 * speed;
        p.vy = (-Math.random() * settings.destructForce * 2.5 - 1.5) * speed;
    },
    spiral(p, settings, speed) {
        const dx = p.x - p.cx;
        const dy = p.y - p.cy;
        const angle = Math.atan2(dy, dx);
        const force = settings.destructForce * 1.2 * speed;
        p.vx = Math.cos(angle + Math.PI / 4) * force;
        p.vy = Math.sin(angle + Math.PI / 4) * force - force * 0.5;
    },
    vortex(p, settings, speed) {
        const dx = p.x - p.cx;
        const dy = p.y - p.cy;
        const angle = Math.atan2(dy, dx);
        const force = settings.destructForce * 1.3 * speed;
        p.vx = -Math.sin(angle) * force * 2;
        p.vy = Math.cos(angle) * force * 2 - force * 0.3;
    },
    rise(p, settings, speed) {
        p.vx = (Math.random() - 0.5) * 0.8 * speed;
        p.vy = -settings.destructForce * 1.5 * speed;
    },
    wind(p, settings, speed) {
        p.vx = (Math.random() + 0.8) * settings.destructForce * 1.8 * speed;
        p.vy = (Math.random() - 0.5) * settings.destructForce * 0.8 * speed - settings.destructForce * 0.5 * speed;
    },
    bounce(p, settings, speed) {
        const angle = Math.random() * Math.PI * 2;
        const force = settings.destructForce * (1.8 + Math.random()) * speed;
        p.vx = Math.cos(angle) * force * 1.2;
        p.vy = -Math.abs(Math.sin(angle) * force * 1.2) - settings.destructForce * 0.5 * speed;
    },
    firework(p, settings, speed) {
        const dx = p.x - p.cx;
        const spreadForce = settings.destructForce * 0.8 * speed;
        p.vx = dx * 0.015 + (Math.random() - 0.5) * spreadForce * 0.15;
        p.vy = -settings.destructForce * 1.8 * speed - Math.random() * settings.destructForce * 0.4 * speed;
        p.fireworkBurstPending = true;
        p.fireworkAscentMs = 0;
    },
    tornado(p, settings, speed) {
        const dx = p.x - p.cx;
        const dy = p.y - p.cy;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const angle = Math.atan2(dy, dx);
        const tangent = angle + Math.PI / 2;
        const force = settings.destructForce * 1.8 * speed;
        p.vx = Math.cos(tangent) * force + (dx / dist) * force * 0.8;
        p.vy = Math.sin(tangent) * force - force * 1.2;
    },
    implode(p, settings, speed) {
        const dx = p.x - p.cx;
        const dy = p.y - p.cy;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const force = settings.destructForce * 1.2 * speed;
        p.vx = -(dx / dist) * force * 0.8 + (Math.random() - 0.5) * force * 0.5;
        p.vy = -(dy / dist) * force * 0.8 + (Math.random() - 0.5) * force * 0.5;
    },
    wave(p, settings, speed) {
        const dx = p.x - p.cx;
        const phase = (p.y - p.cy) * 0.15;
        const force = settings.destructForce * 1.5 * speed;
        p.vx = Math.sin(phase) * force * 1.2 + dx * 0.05;
        p.vy = Math.cos(phase) * force * 0.8;
    },
    rain(p, settings, speed) {
        const force = settings.destructForce * 0.4 * speed;
        p.vx = (Math.random() - 0.5) * force * 0.5;
        p.vy = settings.destructForce * speed * (0.8 + Math.random() * 0.4);
    },
    magnetic(p, settings, speed) {
        const centerX = p.cx;
        const centerY = p.cy;
        const dx = centerX - p.x;
        const dy = centerY - p.y;
        const distance = Math.sqrt(dx * dx + dy * dy) || 1;
        const force = settings.destructForce * 0.5 * speed;
        p.vx += (dx / distance) * force * 0.3;
        p.vy += (dy / distance) * force * 0.3;
        p.vx += (-dy / distance) * force * 0.1;
        p.vy += (dx / distance) * force * 0.1;
    },
    chain(p, settings, speed) {
        // The propagation handler requires at least one seed to begin a chain.
        // Sparse seeds can actually propagate to initially untriggered neighbors.
        p.chainReactionPotential = p.id % 8 === 7;
        const angle = Math.random() * Math.PI * 2;
        const force = settings.destructForce * (0.8 + Math.random() * 1.2) * speed;
        p.vx = Math.cos(angle) * force;
        p.vy = Math.sin(angle) * force - settings.destructForce * 0.5 * speed;
    },
    disk_burst(p, settings, speed) {
        const angle = Math.random() * Math.PI * 2;
        const innerRadius = 0.3;
        const outerRadius = 1.0;
        const r = innerRadius + Math.random() * (outerRadius - innerRadius);
        const force = settings.destructForce * r * 1.5 * speed;
        p.vx = Math.cos(angle) * force;
        p.vy = Math.sin(angle) * force * 0.3;
    },
    cone_spray(p, settings, speed) {
        const coneAngle = Math.PI / 6;
        const baseAngle = -Math.PI / 2;
        const angle = baseAngle + (Math.random() - 0.5) * coneAngle * 2;
        const heightFactor = 0.5 + Math.random() * 0.5;
        const force = settings.destructForce * heightFactor * 2 * speed;
        p.vx = Math.cos(angle) * force;
        p.vy = Math.sin(angle) * force;
    },
    ring_burst(p, settings, speed) {
        const dx = p.x - p.cx;
        const dy = p.y - p.cy;
        const baseAngle = Math.atan2(dy, dx);
        const angle = baseAngle + (Math.random() - 0.5) * 0.3;
        const force = settings.destructForce * (1.0 + Math.random() * 0.5) * speed;
        p.vx = Math.cos(angle) * force;
        p.vy = Math.sin(angle) * force - settings.destructForce * 0.3 * speed;
    },
    portal(p, settings, speed, spawnEffect?: (type: ReactionEffectType, x: number, y: number, color?: string) => void) {
        // Spatial discontinuity is the defining behavior: warp to the opposite
        // side of the emote center, then release outward from the exit.
        const dx = p.x - p.cx;
        const dy = p.y - p.cy;
        const angle = Math.atan2(dy, dx) + Math.PI + (Math.random() - 0.5) * 0.5;
        const distance = Math.max(12, Math.hypot(dx, dy)) + 15 + Math.random() * 22;
        if (spawnEffect && p.id % 16 === 0) spawnEffect('magic_sparkle', p.x, p.y, p.color);
        p.x = p.cx + Math.cos(angle) * distance;
        p.y = p.cy + Math.sin(angle) * distance;
        const force = settings.destructForce * 1.2 * speed;
        p.vx = Math.cos(angle) * force;
        p.vy = Math.sin(angle) * force - settings.destructForce * 0.25 * speed;
        if (spawnEffect && p.id % 16 === 0) spawnEffect('magic_sparkle', p.x, p.y, p.color);
    },
    explode: applyExplodeDefault,
};

export function applyDestructStyle(
    p: Particle,
    settings: AppSettings,
    speed: number,
    spawnEffect?: (type: ReactionEffectType, x: number, y: number, color?: string) => void
): void {
    const styleFn = DESTRUCT_STYLES[settings.destructStyle];
    if (styleFn) {
        styleFn(p, settings, speed, spawnEffect);
    } else {
        applyExplodeDefault(p, settings, speed);
    }
}

export function burstFirework(p: Particle, settings: AppSettings, speed: number): void {
    if (!p.fireworkBurstPending) return;
    p.fireworkBurstPending = false;
    const angle = Math.random() * Math.PI * 2;
    const force = settings.destructForce * (0.8 + Math.random() * 1.1) * speed;
    p.vx = Math.cos(angle) * force;
    p.vy = Math.sin(angle) * force;
}

export { DESTRUCT_STYLES };
