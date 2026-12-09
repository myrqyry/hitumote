import { Particle, AppSettings, MaterialType, ReactionEffectType } from '../types';
import { MATERIAL_REGISTRY, getReactionDef, isAcidReactiveMaterial, type ReactionDef } from './materialRegistry';

// Callback type for particle operations that need the parent system
export interface ReactionCallbacks {
    getMaterialColor: (m: MaterialType, settings: AppSettings) => string;
    kill: (index: number) => void;
    updateMaterialProperties: (p: Particle) => void;
    spawnEffect: (type: ReactionEffectType, x: number, y: number, baseColor?: string) => void;
}

interface ReactionContext {
    p1: Particle;
    p2: Particle;
    m1: MaterialType;
    m2: MaterialType;
    settings: AppSettings;
    cb: ReactionCallbacks;
}

interface ReactionRule {
    id: string;
    matches: (ctx: ReactionContext) => boolean;
    execute: (ctx: ReactionContext) => void;
}

export interface CustomReactionRule {
    id: string;
    matches: (ctx: {
        p1: Particle;
        p2: Particle;
        m1: MaterialType;
        m2: MaterialType;
        settings: AppSettings;
    }) => boolean;
    execute: (ctx: {
        p1: Particle;
        p2: Particle;
        m1: MaterialType;
        m2: MaterialType;
        settings: AppSettings;
        cb: ReactionCallbacks;
        setMaterial: (particle: Particle, material: MaterialType) => void;
    }) => void;
}

const ACID_DISSOLVE_BUBBLE_CHANCE = 0.2;
const ACID_DISSOLVE_FIZZ_CHANCE = 0.4;
const ACID_DISSOLVE_DAMAGE = 0.5;
const ACID_SELF_CONSUME_CHANCE = 0.1;

function setParticleMaterial(
    particle: Particle,
    material: MaterialType,
    settings: AppSettings,
    cb: ReactionCallbacks
) {
    particle.material = material;
    if (!particle.clusterId || !particle.isAnimated) {
        particle.color = cb.getMaterialColor(material, settings);
    }
    cb.updateMaterialProperties(particle);
    particle.state = 'destruct';
}

function applyDeclarativeReaction(ctx: ReactionContext, reaction: ReactionDef): boolean {

    if (reaction.chance && Math.random() > reaction.chance) {
        return true;
    }
    if (reaction.tempMin !== undefined && ctx.p1.temperature < reaction.tempMin) {
        return true;
    }
    if (reaction.tempMax !== undefined && ctx.p1.temperature > reaction.tempMax) {
        return true;
    }

    if (reaction.effect1) {
        ctx.cb.spawnEffect(reaction.effect1, ctx.p1.x, ctx.p1.y, reaction.effect1Color);
    }
    if (reaction.effect2) {
        ctx.cb.spawnEffect(reaction.effect2, ctx.p2.x, ctx.p2.y, reaction.effect2Color);
    }

    if (reaction.func) {
        reaction.func(ctx.p1, ctx.p2);
    }

    if (reaction.elem1 !== undefined) {
        if (reaction.elem1 === null) {
            ctx.cb.kill(ctx.p1.id);
        } else {
            setParticleMaterial(ctx.p1, reaction.elem1, ctx.settings, ctx.cb);
        }
    }

    if (reaction.elem2 !== undefined) {
        if (reaction.elem2 === null) {
            ctx.cb.kill(ctx.p2.id);
        } else {
            setParticleMaterial(ctx.p2, reaction.elem2, ctx.settings, ctx.cb);
        }
    }

    return true;
}

const acidDissolveRule: ReactionRule = {
    id: 'acid-dissolve-reactive-targets',
    matches: (ctx) => ctx.m1 === 'acid' && isAcidReactiveMaterial(ctx.m2),
    execute: (ctx) => {
        if (Math.random() < ACID_DISSOLVE_BUBBLE_CHANCE) {
            ctx.cb.spawnEffect('acid_bubble', ctx.p2.x, ctx.p2.y);
        }
        if (Math.random() < ACID_DISSOLVE_FIZZ_CHANCE) {
            ctx.cb.spawnEffect('acid_fizz', ctx.p2.x, ctx.p2.y);
        }

        ctx.p2.health -= ACID_DISSOLVE_DAMAGE;
        if (ctx.p2.health <= 0) {
            ctx.cb.spawnEffect('smoke_plume', ctx.p2.x, ctx.p2.y, 'rgb(100, 80, 60)');
            setParticleMaterial(ctx.p2, 'gas', ctx.settings, ctx.cb);
        }

        if (Math.random() < ACID_SELF_CONSUME_CHANCE) {
            ctx.cb.kill(ctx.p1.id);
        }
    }
};

const BUILTIN_REACTION_RULES: readonly ReactionRule[] = [acidDissolveRule];
const customReactionRules = new Map<string, ReactionRule>();

export const registerReactionRule = (rule: CustomReactionRule) => {
    const adapted: ReactionRule = {
        id: rule.id,
        matches: (ctx) =>
            rule.matches({
                p1: ctx.p1,
                p2: ctx.p2,
                m1: ctx.m1,
                m2: ctx.m2,
                settings: ctx.settings,
            }),
        execute: (ctx) =>
            rule.execute({
                p1: ctx.p1,
                p2: ctx.p2,
                m1: ctx.m1,
                m2: ctx.m2,
                settings: ctx.settings,
                cb: ctx.cb,
                setMaterial: (particle, material) => {
                    setParticleMaterial(particle, material, ctx.settings, ctx.cb);
                },
            }),
    };

    customReactionRules.set(rule.id, adapted);
};

export const clearCustomReactionRules = () => {
    customReactionRules.clear();
};

function applyCustomReactionRules(ctx: ReactionContext): boolean {
    for (const rule of customReactionRules.values()) {
        if (!rule.matches(ctx)) continue;
        rule.execute(ctx);
        return true;
    }
    for (const rule of BUILTIN_REACTION_RULES) {
        if (!rule.matches(ctx)) continue;
        rule.execute(ctx);
        return true;
    }

    return false;
}

export function applyReaction(
    p1: Particle,
    p2: Particle,
    settings: AppSettings,
    cb: ReactionCallbacks
) {
    const reaction = getReactionDef(p1.material, p2.material);
    // Most neighboring material pairs are inert. Avoid allocating a reaction
    // context unless a declarative, custom or built-in rule can match.
    if (!reaction && customReactionRules.size === 0 &&
        !(p1.material === 'acid' && isAcidReactiveMaterial(p2.material))) return false;
    const context: ReactionContext = {
        p1,
        p2,
        m1: p1.material,
        m2: p2.material,
        settings,
        cb,
    };

    return reaction ? applyDeclarativeReaction(context, reaction) : applyCustomReactionRules(context);
}

export function handlePhaseTransitions(
    p: Particle,
    settings: AppSettings,
    cb: ReactionCallbacks
) {
    const def = MATERIAL_REGISTRY[p.material];
    if (!def) return;

    if (def.tempHigh !== undefined && def.stateHigh !== undefined && p.temperature >= def.tempHigh) {
        p.material = def.stateHigh;
        // Do NOT override color if the particle is part of an animated cluster re-sampling loop
        if (!p.clusterId || !p.isAnimated) {
            p.color = cb.getMaterialColor(def.stateHigh, settings);
        }
        cb.updateMaterialProperties(p);
        p.state = 'destruct';
        return;
    }

    if (def.tempLow !== undefined && def.stateLow !== undefined && p.temperature <= def.tempLow) {
        p.material = def.stateLow;
        // Do NOT override color if the particle is part of an animated cluster re-sampling loop
        if (!p.clusterId || !p.isAnimated) {
            p.color = cb.getMaterialColor(def.stateLow, settings);
        }
        cb.updateMaterialProperties(p);
        p.state = 'destruct';
        return;
    }

}

/** Apply the existing 0.5% relaxation once per 50ms thermal tick.
 * Unlike phase changes, ambient exchange must run for isolated particles.
 */
export function coolTowardAmbient(p: Particle): void {
    if (p.material === 'void') return;
    p.temperature += (20 - p.temperature) * 0.005;
}
