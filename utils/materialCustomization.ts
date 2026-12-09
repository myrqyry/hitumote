import { MaterialType } from '../types';
import {
  MATERIAL_REGISTRY,
  MaterialCustomization,
  ReactionDef,
  clearMaterialCustomizations,
  clearReactionOverrides,
  setMaterialCustomizations,
  setReactionOverride,
} from './materialRegistry';

export interface SerializedReactionOverride {
  source: MaterialType;
  target: MaterialType;
  reaction: ReactionDef | null;
}

export interface MaterialCustomizationState {
  version: number;
  materials: Partial<Record<MaterialType, MaterialCustomization>>;
  reactions: SerializedReactionOverride[];
}

export const MATERIAL_CUSTOMIZATION_STORAGE_KEY = 'noita_material_customizations';
const MATERIAL_CUSTOMIZATION_VERSION = 1;

const EMPTY_STATE: MaterialCustomizationState = {
  version: MATERIAL_CUSTOMIZATION_VERSION,
  materials: {},
  reactions: [],
};

const MATERIAL_SET = new Set(Object.keys(MATERIAL_REGISTRY));
const EFFECT_SET = new Set([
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
]);

const isMaterial = (value: unknown): value is MaterialType => typeof value === 'string' && MATERIAL_SET.has(value);

const isReactionDef = (value: unknown): value is ReactionDef => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }

  const candidate = value as Partial<ReactionDef>;

  const validElem = (elem: unknown) => elem === undefined || elem === null || isMaterial(elem);
  const validEffect = (effect: unknown) => effect === undefined || (typeof effect === 'string' && EFFECT_SET.has(effect));

  if (!validElem(candidate.elem1) || !validElem(candidate.elem2)) {
    return false;
  }
  if (!validEffect(candidate.effect1) || !validEffect(candidate.effect2)) {
    return false;
  }

  if (candidate.chance !== undefined &&
      (!Number.isFinite(candidate.chance) || candidate.chance < 0 || candidate.chance > 1)) {
    return false;
  }

  if ([candidate.tempMin, candidate.tempMax].some(v => v !== undefined && !Number.isFinite(v))) {
    return false;
  }
  if (candidate.tempMin !== undefined && candidate.tempMax !== undefined && candidate.tempMin > candidate.tempMax) {
    return false;
  }
  if ([candidate.effect1Color, candidate.effect2Color].some(v => v !== undefined && typeof v !== 'string')) {
    return false;
  }

  return true;
};

const serializedReactionKeys = [
  'elem1', 'elem2', 'chance', 'tempMin', 'tempMax', 'effect1', 'effect1Color', 'effect2', 'effect2Color',
] as const;

const sanitizeReactionDef = (reaction: ReactionDef): ReactionDef =>
  Object.fromEntries(serializedReactionKeys
    .filter(key => reaction[key] !== undefined)
    .map(key => [key, reaction[key]]));

export const loadMaterialCustomizationState = (): MaterialCustomizationState => {
  try {
    const raw = localStorage.getItem(MATERIAL_CUSTOMIZATION_STORAGE_KEY);
    if (!raw) {
      return { ...EMPTY_STATE };
    }

    // Preserve stored user data, but never apply retired or invalid material IDs.
    const parsed = parseMaterialCustomizationState(raw);
    return parsed.ok ? parsed.state : { ...EMPTY_STATE };
  } catch {
    return { ...EMPTY_STATE };
  }
};

export const saveMaterialCustomizationState = (state: MaterialCustomizationState) => {
  localStorage.setItem(MATERIAL_CUSTOMIZATION_STORAGE_KEY, JSON.stringify(state));
};

export const applyMaterialCustomizationState = (state: MaterialCustomizationState) => {
  clearMaterialCustomizations();
  clearReactionOverrides();

  setMaterialCustomizations(state.materials);
  for (const override of state.reactions) {
    setReactionOverride(override.source, override.target, override.reaction);
  }
};

export const clearMaterialCustomizationState = () => {
  localStorage.removeItem(MATERIAL_CUSTOMIZATION_STORAGE_KEY);
  clearMaterialCustomizations();
  clearReactionOverrides();
};

export const serializeMaterialCustomizationState = (state: MaterialCustomizationState) =>
  JSON.stringify(state, null, 2);

export const parseMaterialCustomizationState = (
  raw: string
): { ok: true; state: MaterialCustomizationState } | { ok: false; error: string } => {
  try {
    const parsed = JSON.parse(raw) as Partial<MaterialCustomizationState>;

    const materials: Partial<Record<MaterialType, MaterialCustomization>> = {};
    if (parsed.materials && typeof parsed.materials === 'object') {
      for (const [key, value] of Object.entries(parsed.materials)) {
        if (!isMaterial(key) || !value || typeof value !== 'object') {
          continue;
        }
        const customization = value as MaterialCustomization;
        materials[key] = {
          name: typeof customization.name === 'string' ? customization.name : undefined,
          color: typeof customization.color === 'string' ? customization.color : undefined,
          acidReactive: typeof customization.acidReactive === 'boolean' ? customization.acidReactive : undefined,
        };
      }
    }

    const reactions: SerializedReactionOverride[] = [];
    if (Array.isArray(parsed.reactions)) {
      for (const entry of parsed.reactions) {
        if (!entry || typeof entry !== 'object') {
          continue;
        }

        const candidate = entry as Partial<SerializedReactionOverride>;
        if (!isMaterial(candidate.source) || !isMaterial(candidate.target)) {
          continue;
        }
        if (candidate.reaction !== null && !isReactionDef(candidate.reaction)) {
          continue;
        }

        reactions.push({
          source: candidate.source,
          target: candidate.target,
          reaction: candidate.reaction === null ? null : sanitizeReactionDef(candidate.reaction),
        });
      }
    }

    return {
      ok: true,
      state: {
        version: MATERIAL_CUSTOMIZATION_VERSION,
        materials,
        reactions,
      },
    };
  } catch {
    return {
      ok: false,
      error: 'Invalid customization JSON file.',
    };
  }
};
