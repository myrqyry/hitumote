import { describe, expect, it } from 'vitest';
import {
  applyMaterialCustomizationState,
  parseMaterialCustomizationState,
  loadMaterialCustomizationState,
  MATERIAL_CUSTOMIZATION_STORAGE_KEY,
} from '../utils/materialCustomization';
import { getMaterialDisplayName, getReactionDef, clearMaterialCustomizations, clearReactionOverrides } from '../utils/materialRegistry';

describe('retired material customization safety', () => {
  it('ignores retired material references when loading legacy settings, leaving persisted JSON untouched', () => {
    const legacy = JSON.stringify({ version: 1,
      materials: { flesh: { name: 'Old Flesh' }, wood: { name: 'Wooden' } },
      reactions: [
        { source: 'blood', target: 'wood', reaction: null },
        { source: 'wood', target: 'flesh', reaction: null },
        { source: 'water', target: 'lava', reaction: { elem1: 'flesh' } },
      ],
    });
    const parsed = parseMaterialCustomizationState(legacy);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(Object.keys(parsed.state.materials)).toEqual(['wood']);
    expect(parsed.state.reactions).toEqual([]);
    applyMaterialCustomizationState(parsed.state);
    expect(getMaterialDisplayName('wood')).toBe('Wooden');
    expect(getReactionDef('water', 'lava')?.elem1).toBe('rock');
    expect(JSON.parse(legacy).materials.flesh.name).toBe('Old Flesh');
    localStorage.setItem(MATERIAL_CUSTOMIZATION_STORAGE_KEY, legacy);
    expect(Object.keys(loadMaterialCustomizationState().materials)).toEqual(['wood']);
    expect(loadMaterialCustomizationState().reactions).toEqual([]);
    expect(localStorage.getItem(MATERIAL_CUSTOMIZATION_STORAGE_KEY)).toBe(legacy);
    localStorage.removeItem(MATERIAL_CUSTOMIZATION_STORAGE_KEY);
    clearMaterialCustomizations();
    clearReactionOverrides();
  });
});
