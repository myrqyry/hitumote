import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettingsPanelState } from '../components/settings/hooks/useSettingsPanelState';
import { DEFAULT_SETTINGS } from '../constants';
import { clearMaterialCustomizations, clearReactionOverrides, getMaterialDisplayName } from '../utils/materialRegistry';
import { MATERIAL_CUSTOMIZATION_STORAGE_KEY, applyMaterialCustomizationState, saveMaterialCustomizationState } from '../utils/materialCustomization';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('customization storage failure handling', () => {
  let root: Root;
  let container: HTMLDivElement;
  let state: ReturnType<typeof useSettingsPanelState>;
  const onSave = vi.fn();
  const original = { version: 1, materials: { water: { name: 'Original' } }, reactions: [] };

  function Harness() {
    state = useSettingsPanelState({ settings: DEFAULT_SETTINGS, isOpen: true, onSave });
    return null;
  }

  beforeEach(() => {
    localStorage.clear();
    onSave.mockClear();
    saveMaterialCustomizationState(original);
    applyMaterialCustomizationState(original);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(<Harness />));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    act(() => root.unmount());
    container.remove();
    localStorage.clear();
    clearMaterialCustomizations();
    clearReactionOverrides();
  });

  it('retains a dirty draft and active profile when saving fails', () => {
    act(() => state.setSelectedMaterialCustomization({ name: 'Draft' }));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    act(() => state.handleSave());
    expect(state.toastType).toBe('error');
    expect(state.isCustomizationDirty).toBe(true);
    expect(state.selectedMaterialCustomization.name).toBe('Draft');
    expect(getMaterialDisplayName('water')).toBe('Original');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('does not activate an imported profile when saving fails and keeps it for retry', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    const target = { value: 'file', files: [{ text: async () => JSON.stringify({ ...original, materials: { water: { name: 'Imported' } } }) }] };
    await act(async () => state.handleImportCustomizations({ target } as unknown as React.ChangeEvent<HTMLInputElement>));
    expect(state.toastType).toBe('error');
    expect(state.isCustomizationDirty).toBe(true);
    expect(state.selectedMaterialCustomization.name).toBe('Imported');
    expect(getMaterialDisplayName('water')).toBe('Original');
    vi.restoreAllMocks();
    act(() => state.handleApplyCustomizations());
    expect(getMaterialDisplayName('water')).toBe('Imported');
    expect(JSON.parse(localStorage.getItem(MATERIAL_CUSTOMIZATION_STORAGE_KEY)!).materials.water.name).toBe('Imported');
  });

  it('does not reset settings or active customization when removing storage fails', () => {
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError'); });
    act(() => state.handleResetToDefaults());
    expect(state.toastType).toBe('error');
    expect(onSave).not.toHaveBeenCalled();
    expect(getMaterialDisplayName('water')).toBe('Original');
    expect(state.selectedMaterialCustomization.name).toBe('Original');
  });
});
