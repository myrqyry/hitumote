import { AppSettings, MaterialType, Particle, ReactionEffectType } from '../types';
import { chanceForElapsed } from './materialTiming';

export interface MaterialTickContext {
    settings: AppSettings;
    deltaMs: number;
}

export interface ReactionDef {
    elem1?: MaterialType | null;
    elem2?: MaterialType | null;
    chance?: number;
    tempMin?: number;
    tempMax?: number;
    effect1?: ReactionEffectType;
    effect1Color?: string;
    effect2?: ReactionEffectType;
    effect2Color?: string;
    func?: (p1: unknown, p2: unknown) => void;
}

export interface MaterialDef {
    density: number;
    temperature: number;
    conductivity: number;
    viscosity: number;
    charge: number;
    magnetism: number;
    health: number;
    fuel: number;
    pressure: number;
    surfaceTension: number;
    bloom: number;
    colorShift: { frequency: number; amplitude: number; offset?: number } | null;
    
    // State transitions
    tempHigh?: number;
    stateHigh?: MaterialType;
    tempLow?: number;
    stateLow?: MaterialType;

    // Rendering presets
    renderPreset?: 'heatGlow' | 'molten' | 'led' | 'none';

    // Reaction hints
    acidReactive?: boolean;

    // Optional UX metadata
    displayName?: string;
    displayColor?: string;

    // Burn system
    burn?: number;
    burnTime?: number;
    burnInto?: MaterialType;
    fireColor?: string;
    
    // Reactions
    reactions?: Partial<Record<MaterialType, ReactionDef>>;

    // Per-material per-frame behavior callback (inspired by Sandboxels' element tick pattern).
    tick?: (particle: Particle, ctx: MaterialTickContext) => void;
}

export const DEFAULT_MATERIAL: Omit<MaterialDef, 'density'> = {
    temperature: 20,
    conductivity: 0.1,
    viscosity: 10000,
    charge: 0,
    magnetism: 0,
    health: 10,
    fuel: 0,
    pressure: 1,
    surfaceTension: 0,
    bloom: 0,
    colorShift: null,
    renderPreset: 'none',
    acidReactive: false
};

const defineMaterial = (props: Partial<MaterialDef> & { density: number }): MaterialDef => {
    return { ...DEFAULT_MATERIAL, ...props };
};

const replaceOther = (
    elem2: MaterialType | null,
    extras: Omit<ReactionDef, 'elem2'> = {}
): ReactionDef => ({ ...extras, elem2 });

const replaceBoth = (
    elem1: MaterialType | null,
    elem2: MaterialType | null,
    extras: Omit<ReactionDef, 'elem1' | 'elem2'> = {}
): ReactionDef => ({ ...extras, elem1, elem2 });

export const MATERIAL_REGISTRY: Record<MaterialType, MaterialDef> = {
    fire: defineMaterial({
        density: -1, temperature: 800, viscosity: 0.01, health: 1, pressure: 1, bloom: 0.8,
        colorShift: { frequency: 0.1, amplitude: 20 },
        reactions: {
            ice: replaceOther('water', { effect1: 'steam_puff' }),
            snow: replaceOther('water', { effect1: 'steam_puff' })
        },
        tick: (p, ctx) => {
            p.temperature = Math.max(p.temperature, 800);
            if (p.fuel <= 0 && Math.random() < chanceForElapsed(0.05, ctx.deltaMs)) {
                p.state = 'fading';
                p.timer = ctx.settings.fadeDuration;
            }
        },
    }),
    lava: defineMaterial({
        density: 3.5, temperature: 1200, viscosity: 100, health: 50, surfaceTension: 0.8, bloom: 0.6,
        colorShift: { frequency: 0.05, amplitude: 10 },
        tempLow: 800, stateLow: 'rock',
        renderPreset: 'heatGlow'
    }),
    molten_iron: defineMaterial({
        density: 5.8, temperature: 1500, conductivity: 0.9, viscosity: 10, magnetism: 0.8, health: 40, surfaceTension: 0.9, bloom: 0.4,
        tempLow: 1400, stateLow: 'iron',
        renderPreset: 'molten'
    }),
    molten_gold: defineMaterial({
        density: 5.5, temperature: 1100, conductivity: 0.8, viscosity: 8, magnetism: 0.6, health: 35, surfaceTension: 0.95, bloom: 0.3,
        tempLow: 1000, stateLow: 'gold',
        renderPreset: 'molten'
    }),
    water: defineMaterial({
        density: 2, conductivity: 0.6, viscosity: 1, surfaceTension: 0.072,
        colorShift: { frequency: 0.02, amplitude: 5 },
        tempHigh: 100, stateHigh: 'gas',
        tempLow: 0, stateLow: 'ice',
        reactions: {
            lava: replaceBoth('rock', 'rock', { effect1: 'steam_puff', effect2: 'shock_ring', effect2Color: 'rgb(255, 100, 50)' }),
            toxic: replaceBoth('water', 'water', { effect1: 'glow_pulse', effect1Color: 'rgb(100, 200, 255)' }),
            molten_iron: replaceOther('iron', { effect1: 'steam_puff', effect2: 'spark_burst', effect2Color: 'rgb(255, 150, 100)' }),
            molten_gold: replaceOther('gold', { effect1: 'steam_puff', effect2: 'spark_burst', effect2Color: 'rgb(255, 215, 100)' })
        }
    }),
    ice: defineMaterial({
        density: 1.25, temperature: -10, conductivity: 0.2, viscosity: 1000, health: 15, surfaceTension: 0.1,
        tempHigh: 0, stateHigh: 'water'
    }),
    snow: defineMaterial({
        density: 1.2, temperature: -5, conductivity: 0.1, viscosity: 100, health: 5, surfaceTension: 0.05,
        tempHigh: 0, stateHigh: 'water'
    }),
    oil: defineMaterial({
        density: 1.5, conductivity: 0.01, viscosity: 50, health: 8, fuel: 100, surfaceTension: 0.03,
        colorShift: { frequency: 0.03, amplitude: 8 },
        burn: 0.2, burnTime: 50, burnInto: 'fire', fireColor: 'rgb(255, 100, 20)'
    }),
    alcohol: defineMaterial({
        density: 1.3, conductivity: 0.05, viscosity: 1.2, health: 6, fuel: 80, surfaceTension: 0.022,
        colorShift: { frequency: 0.04, amplitude: 10 },
        burn: 0.15, burnTime: 40, burnInto: 'gas', fireColor: 'rgb(100, 150, 255)'
    }),
    honey: defineMaterial({
        density: 1.7, conductivity: 0.3, viscosity: 2000, health: 12, fuel: 20, surfaceTension: 0.08,
        colorShift: { frequency: 0.01, amplitude: 4 }
    }),
    acid: defineMaterial({
        density: 1.8, temperature: 25, conductivity: 0.7, viscosity: 1.5, health: 20, surfaceTension: 0.065, bloom: 0.2,
        colorShift: { frequency: 0.15, amplitude: 15 }
    }),
    slime: defineMaterial({
        density: 2.5, conductivity: 0.4, viscosity: 500, health: 25, fuel: 5, surfaceTension: 0.06
    }),
    gas: defineMaterial({
        density: 0, temperature: 30, conductivity: 0.05, viscosity: 0, health: 1, pressure: 0.1
    }),
    sand: defineMaterial({
        density: 3, conductivity: 0.3, magnetism: 0.1, health: 30, acidReactive: true
    }),
    dirt: defineMaterial({
        density: 3.8, conductivity: 0.2, magnetism: 0.05, health: 25, acidReactive: true
    }),
    rock: defineMaterial({
        density: 5, conductivity: 0.1, viscosity: 100000, magnetism: 0.02, health: 100
    }),
    wood: defineMaterial({
        density: 4, conductivity: 0.1, health: 20, fuel: 50,
        burn: 0.05, burnTime: 200, burnInto: 'coal', acidReactive: true
    }),
    coal: defineMaterial({
        density: 4.5, conductivity: 0.2, health: 40, fuel: 80,
        burn: 0.01, burnTime: 500, burnInto: 'gas'
    }),
    grass: defineMaterial({
        density: 0.4, conductivity: 0.15, viscosity: 1000, health: 5, fuel: 30,
        burn: 0.1, burnTime: 30, burnInto: 'gas', acidReactive: true
    }),
    gold: defineMaterial({
        density: 6, conductivity: 0.8, magnetism: 0.4, health: 35,
        tempHigh: 1100, stateHigh: 'molten_gold',
        renderPreset: 'heatGlow'
    }),
    iron: defineMaterial({
        density: 7.8, conductivity: 0.9, magnetism: 0.7, health: 40,
        tempHigh: 1500, stateHigh: 'molten_iron',
        renderPreset: 'heatGlow', acidReactive: true
    }),
    copper: defineMaterial({
        density: 7, conductivity: 0.85, magnetism: 0.3, health: 30,
        renderPreset: 'heatGlow', acidReactive: true
    }),
    silver: defineMaterial({
        density: 7.5, conductivity: 0.9, magnetism: 0.2, health: 32,
        renderPreset: 'heatGlow'
    }),
    diamond: defineMaterial({
        density: 9, conductivity: 0.01, viscosity: 100000, health: 200, bloom: 0.1
    }),
    glass: defineMaterial({
        density: 4.2, health: 15
    }),
    bone: defineMaterial({
        density: 3.9, conductivity: 0.2, health: 50, fuel: 5, acidReactive: true
    }),
    magic_blue: defineMaterial({
        density: 0.9, temperature: -30, viscosity: 2, charge: 0.5, health: 30, surfaceTension: 0.08, bloom: 0.7,
        colorShift: { frequency: 0.1, amplitude: 40 },
        reactions: {
            magic_red: replaceBoth('magic_green', 'magic_green', { effect1: 'magic_sparkle', effect2: 'explosion_flash', effect2Color: 'rgb(100, 255, 100)' })
        }
    }),
    magic_red: defineMaterial({
        density: 0.8, temperature: 120, viscosity: 2, charge: -0.5, health: 30, surfaceTension: 0.08, bloom: 0.7,
        colorShift: { frequency: 0.1, amplitude: 40 }
    }),
    magic_green: defineMaterial({
        density: 0.7, temperature: 20, viscosity: 2, charge: 0, health: 30, surfaceTension: 0.08, bloom: 0.7,
        colorShift: { frequency: 0.12, amplitude: 50 }
    }),
    holy: defineMaterial({
        density: 0.5, temperature: -80, conductivity: 0.8, viscosity: 0.5, charge: 1, health: 100, surfaceTension: 0.1, bloom: 0.9,
        colorShift: { frequency: 0.05, amplitude: 60 },
        reactions: {
            cursed: replaceBoth(null, null, { effect1: 'explosion_flash', effect1Color: 'rgb(255, 255, 200)', effect2: 'magic_sparkle' })
        }
    }),
    cursed: defineMaterial({
        density: -2, temperature: 220, conductivity: 0.8, viscosity: 0.5, charge: -1, health: 100, surfaceTension: 0.1, bloom: 0.9,
        colorShift: { frequency: 0.05, amplitude: 60 },
        reactions: {
            holy: replaceBoth(null, null, { effect1: 'explosion_flash', effect1Color: 'rgb(255, 200, 255)', effect2: 'magic_sparkle' })
        }
    }),
    toxic: defineMaterial({
        density: 1.9, temperature: 40, conductivity: 0.6, viscosity: 3, health: 15, surfaceTension: 0.055, bloom: 0.3,
        colorShift: { frequency: 0.1, amplitude: 20 }
    }),
    poison: defineMaterial({
        density: 1.1, conductivity: 0.4, viscosity: 2, health: 8, surfaceTension: 0.045, bloom: 0.2,
        colorShift: { frequency: 0.08, amplitude: 15 }
    }),
    nitro: defineMaterial({
        density: 2.6, conductivity: 0.05, viscosity: 100, health: 12, fuel: 150, surfaceTension: 0.04, bloom: 0.1,
        burn: 0.5, burnTime: 10, burnInto: 'fire', fireColor: 'rgb(255, 255, 100)'
    }),
    wax: defineMaterial({
        density: 1.4, conductivity: 0.1, viscosity: 1000, health: 8, fuel: 40, surfaceTension: 0.035,
        tempHigh: 60, stateHigh: 'oil',
        burn: 0.02, burnTime: 100, burnInto: 'gas'
    }),
    fungi: defineMaterial({
        density: 1.0, conductivity: 0.3, viscosity: 500, health: 3, fuel: 25, surfaceTension: 0.03,
        burn: 0.08, burnTime: 80, burnInto: 'gas'
    }),
    pink_juice: defineMaterial({
        density: 1.6, conductivity: 0.5, viscosity: 1.8, health: 7, surfaceTension: 0.06, bloom: 0.2,
        colorShift: { frequency: 0.06, amplitude: 12 }
    }),
    mud: defineMaterial({
        density: 2.7, conductivity: 0.4, viscosity: 200, health: 18, surfaceTension: 0.04
    }),
    lead: defineMaterial({
        density: 8, conductivity: 0.7, magnetism: 0.1, health: 45
    }),
    void: defineMaterial({
        density: 10, temperature: -273, conductivity: 1, viscosity: 0, health: 1000, pressure: 0
    })
};

export interface MaterialCustomization {
    name?: string;
    color?: string;
    acidReactive?: boolean;
}

type ReactionOverrideMap = Partial<Record<MaterialType, Partial<Record<MaterialType, ReactionDef | null>>>>;

const materialCustomizations: Partial<Record<MaterialType, MaterialCustomization>> = {};
const reactionOverrides: ReactionOverrideMap = {};

const titleCase = (value: string) =>
    value
        .split('_')
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');

export const getMaterialDisplayName = (material: MaterialType): string => {
    const customName = materialCustomizations[material]?.name;
    if (customName) {
        return customName;
    }

    return MATERIAL_REGISTRY[material]?.displayName ?? titleCase(material);
};

export const getMaterialDisplayColor = (material: MaterialType): string | undefined => {
    const customColor = materialCustomizations[material]?.color;
    if (customColor) {
        return customColor;
    }

    return MATERIAL_REGISTRY[material]?.displayColor;
};

export const isAcidReactiveMaterial = (material: MaterialType): boolean => {
    const custom = materialCustomizations[material]?.acidReactive;
    if (typeof custom === 'boolean') {
        return custom;
    }

    return Boolean(MATERIAL_REGISTRY[material]?.acidReactive);
};

export const setMaterialCustomization = (
    material: MaterialType,
    customization: MaterialCustomization
) => {
    materialCustomizations[material] = {
        ...materialCustomizations[material],
        ...customization,
    };
};

export const setMaterialCustomizations = (
    customizations: Partial<Record<MaterialType, MaterialCustomization>>
) => {
    for (const material of Object.keys(customizations) as MaterialType[]) {
        const next = customizations[material];
        if (!next) {
            continue;
        }

        setMaterialCustomization(material, next);
    }
};

export const clearMaterialCustomizations = () => {
    for (const key of Object.keys(materialCustomizations) as MaterialType[]) {
        delete materialCustomizations[key];
    }
};

export const setReactionOverride = (
    source: MaterialType,
    target: MaterialType,
    reaction: ReactionDef | null
) => {
    if (!reactionOverrides[source]) {
        reactionOverrides[source] = {};
    }

    reactionOverrides[source][target] = reaction;
};

export const clearReactionOverrides = () => {
    for (const source of Object.keys(reactionOverrides) as MaterialType[]) {
        delete reactionOverrides[source];
    }
};

export const getReactionDef = (
    source: MaterialType,
    target: MaterialType
): ReactionDef | undefined => {
    const override = reactionOverrides[source]?.[target];
    if (override === null) {
        return undefined;
    }
    if (override) {
        return override;
    }

    return MATERIAL_REGISTRY[source]?.reactions?.[target];
};
