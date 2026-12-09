import { describe, it, expect } from 'vitest';
import {
    MATERIAL_REGISTRY,
    clearMaterialCustomizations,
    clearReactionOverrides,
    getMaterialDisplayColor,
    getMaterialDisplayName,
    getReactionDef,
    setMaterialCustomization,
    setReactionOverride,
} from '../utils/materialRegistry';
import { MaterialType } from '../types';

describe('Material Registry', () => {
    it('does not register retired biological materials', () => {
        expect(Object.keys(MATERIAL_REGISTRY)).not.toContain('flesh');
        expect(Object.keys(MATERIAL_REGISTRY)).not.toContain('blood');
        for (const [name, def] of Object.entries(MATERIAL_REGISTRY)) {
            expect(def.burnInto, name).not.toBe('flesh');
            expect(def.burnInto, name).not.toBe('blood');
            expect(Object.keys(def.reactions ?? {}), name).not.toContain('flesh');
            expect(Object.keys(def.reactions ?? {}), name).not.toContain('blood');
        }
    });

    it('should have all defined materials', () => {
        const expectedMaterials: MaterialType[] = [
            'sand', 'water', 'lava', 'acid', 'fire', 'gas', 'gold', 'slime', 'wood',
            'snow', 'ice', 'oil', 'toxic', 'nitro', 'alcohol', 'poison', 'magic_blue', 'magic_red',
            'magic_green', 'rock', 'coal', 'dirt', 'mud', 'grass', 'pink_juice', 'copper', 'silver',
            'lead', 'iron', 'glass', 'diamond', 'void', 'honey', 'wax', 'fungi', 'bone',
            'holy', 'cursed', 'molten_iron', 'molten_gold'
        ];

        for (const mat of expectedMaterials) {
            expect(MATERIAL_REGISTRY[mat]).toBeDefined();
            expect(MATERIAL_REGISTRY[mat].density).toBeDefined();
            // Temperature should fall back to 20 via defineMaterial if not specified
            expect(MATERIAL_REGISTRY[mat].temperature).toBeDefined();
        }
    });

    it('should correctly define phase transitions', () => {
        expect(MATERIAL_REGISTRY['water'].stateHigh).toBe('gas');
        expect(MATERIAL_REGISTRY['water'].stateLow).toBe('ice');
        
        expect(MATERIAL_REGISTRY['iron'].stateHigh).toBe('molten_iron');
        expect(MATERIAL_REGISTRY['molten_iron'].stateLow).toBe('iron');
        
        expect(MATERIAL_REGISTRY['gold'].stateHigh).toBe('molten_gold');
        expect(MATERIAL_REGISTRY['molten_gold'].stateLow).toBe('gold');
    });

    it('should correctly define render presets', () => {
        expect(MATERIAL_REGISTRY['molten_iron'].renderPreset).toBe('molten');
        expect(MATERIAL_REGISTRY['iron'].renderPreset).toBe('heatGlow');
        expect(MATERIAL_REGISTRY['water'].renderPreset).toBe('none');
    });

    it('should expose declarative reaction lookup', () => {
        const reaction = getReactionDef('water', 'lava');
        expect(reaction).toBeDefined();
        expect(reaction?.elem1).toBe('rock');
        expect(reaction?.elem2).toBe('rock');
    });

    it('should mark acid-reactive targets explicitly', () => {
        expect(MATERIAL_REGISTRY['wood'].acidReactive).toBe(true);
        expect(MATERIAL_REGISTRY['iron'].acidReactive).toBe(true);
        expect(MATERIAL_REGISTRY['rock'].acidReactive).toBe(false);
    });

    it('should support material name and color customization', () => {
        clearMaterialCustomizations();
        setMaterialCustomization('water', { name: 'Potion Water', color: '#00ffff' });

        expect(getMaterialDisplayName('water')).toBe('Potion Water');
        expect(getMaterialDisplayColor('water')).toBe('#00ffff');

        clearMaterialCustomizations();
    });

    it('should support reaction override customization', () => {
        clearReactionOverrides();
        setReactionOverride('water', 'lava', {
            elem1: 'gas',
            elem2: 'rock',
            effect1: 'steam_puff',
        });

        const reaction = getReactionDef('water', 'lava');
        expect(reaction).toBeDefined();
        expect(reaction?.elem1).toBe('gas');
        expect(reaction?.elem2).toBe('rock');

        clearReactionOverrides();
    });
});
