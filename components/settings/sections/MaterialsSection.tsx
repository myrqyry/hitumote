import React from 'react';
import { MaterialType, ReactionEffectType } from '../../../types';
import { MaterialCustomization, MATERIAL_REGISTRY, getMaterialDisplayName } from '../../../utils/materialRegistry';
import { SectionHeader, ToggleSwitch, SettingsInput, type ReactionResultSelect } from '../SettingsControls';

interface EffectOption {
  value: ReactionEffectType;
  label: string;
}

interface MaterialsSectionProps {
  materialOptions: MaterialType[];
  effectOptions: EffectOption[];
  selectedMaterial: MaterialType;
  selectedMaterialCustomization: MaterialCustomization;
  materialCustomizations?: Partial<Record<MaterialType, MaterialCustomization>>;
  reactionSource: MaterialType;
  reactionTarget: MaterialType;
  reactionElem1: ReactionResultSelect;
  reactionElem2: ReactionResultSelect;
  reactionEffect1: '' | ReactionEffectType;
  reactionEffect2: '' | ReactionEffectType;
  customizationFileInputRef: React.RefObject<HTMLInputElement | null>;
  onSelectedMaterialChange: (material: MaterialType) => void;
  onSelectedMaterialCustomizationChange: (patch: MaterialCustomization) => void;
  onExport: () => void;
  onImportClick: () => void;
  onImport: (event: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  onReactionSourceChange: (material: MaterialType) => void;
  onReactionTargetChange: (material: MaterialType) => void;
  onReactionElem1Change: (value: ReactionResultSelect) => void;
  onReactionElem2Change: (value: ReactionResultSelect) => void;
  onReactionEffect1Change: (value: '' | ReactionEffectType) => void;
  onReactionEffect2Change: (value: '' | ReactionEffectType) => void;
  onSaveReactionOverride: () => void;
  onClearReactionOverride: () => void;
  hasPendingOverrides: boolean;
  onApplyOverrides: () => void;
}

const MaterialsSection: React.FC<MaterialsSectionProps> = ({
  materialOptions,
  effectOptions,
  selectedMaterial,
  selectedMaterialCustomization,
  materialCustomizations,
  reactionSource,
  reactionTarget,
  reactionElem1,
  reactionElem2,
  reactionEffect1,
  reactionEffect2,
  customizationFileInputRef,
  onSelectedMaterialChange,
  onSelectedMaterialCustomizationChange,
  onExport,
  onImportClick,
  onImport,
  onReactionSourceChange,
  onReactionTargetChange,
  onReactionElem1Change,
  onReactionElem2Change,
  onReactionEffect1Change,
  onReactionEffect2Change,
  onSaveReactionOverride,
  onClearReactionOverride,
  hasPendingOverrides,
  onApplyOverrides,
}) => {
  const acidReactive = selectedMaterialCustomization.acidReactive ?? Boolean(MATERIAL_REGISTRY[selectedMaterial]?.acidReactive);
  const materialLabel = (material: MaterialType) => {
    const draft = material === selectedMaterial ? selectedMaterialCustomization : materialCustomizations?.[material];
    if (draft?.name !== undefined) {
      return draft.name.trim() || MATERIAL_REGISTRY[material]?.displayName || material.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
    }
    return getMaterialDisplayName(material);
  };
  return (
    <section className="space-y-4">
      <div className="settings-card space-y-2">
        <SectionHeader>Material Overrides</SectionHeader>
        <label htmlFor="material-select" className="settings-input-label">Material</label>
          <select
            id="material-select"
            name="material"
            value={selectedMaterial}
            onChange={(e) => onSelectedMaterialChange(e.target.value as MaterialType)}
            className="settings-select"
          >
            {materialOptions.map((material) => (
              <option key={material} value={material}>{materialLabel(material)}</option>
            ))}
          </select>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <SettingsInput
                id="material-display-name"
                name="materialDisplayName"
                aria-label="Display name"
                type="text"
                value={selectedMaterialCustomization.name ?? ''}
                onChange={(e) => onSelectedMaterialCustomizationChange({ name: e.target.value })}
                label="Display Name"
                autoComplete="off"
              />
              <p className="mt-1 text-[11px] text-white/35">Example: `Blue Goo`</p>
            </div>
            <div>
              <SettingsInput
                id="material-override-color"
                name="materialOverrideColor"
                aria-label="Override color"
                type="text"
                value={selectedMaterialCustomization.color ?? ''}
                onChange={(e) => onSelectedMaterialCustomizationChange({ color: e.target.value })}
                label="Override Color"
                autoComplete="off"
              />
              <p className="mt-1 text-[11px] text-white/35">Example: `#7dd3fc` or `rgb(125, 211, 252)`</p>
            </div>
          </div>

          <ToggleSwitch
            label="Acid Reactive"
            hint="Whether acid can dissolve this material"
            checked={acidReactive}
            onChange={() => onSelectedMaterialCustomizationChange({ acidReactive: !acidReactive })}
            ariaLabel="Toggle acid reactivity"
          />
      </div>

      <div className="settings-card space-y-2">
        <label htmlFor="reaction-override-file" className="settings-input-label">Reaction Override</label>
          <input
            id="reaction-override-file"
            name="reactionOverrideFile"
            ref={customizationFileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => {
              void onImport(event);
            }}
          />
          <div className="flex gap-2">
            <button type="button" onClick={onExport} className="settings-chip-btn settings-chip-btn-connect">
              Export JSON
            </button>
            <button type="button" onClick={onImportClick} className="settings-chip-btn settings-chip-btn-reconnecting">
              Import JSON
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="reaction-source-select" className="settings-hint">Source</label>
              <select id="reaction-source-select" name="reactionSource" value={reactionSource} onChange={(e) => onReactionSourceChange(e.target.value as MaterialType)} className="settings-select">
                {materialOptions.map((material) => (
                  <option key={material} value={material}>{materialLabel(material)}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="reaction-target-select" className="settings-hint">Target</label>
              <select id="reaction-target-select" name="reactionTarget" value={reactionTarget} onChange={(e) => onReactionTargetChange(e.target.value as MaterialType)} className="settings-select">
                {materialOptions.map((material) => (
                  <option key={material} value={material}>{materialLabel(material)}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="reaction-source-result" className="settings-hint">Source Result</label>
              <select id="reaction-source-result" name="reactionSourceResult" value={reactionElem1} onChange={(e) => onReactionElem1Change(e.target.value as ReactionResultSelect)} className="settings-select">
                <option value="unchanged">Unchanged</option>
                <option value="remove">Remove</option>
                {materialOptions.map((material) => (
                  <option key={material} value={material}>{materialLabel(material)}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="reaction-target-result" className="settings-hint">Target Result</label>
              <select id="reaction-target-result" name="reactionTargetResult" value={reactionElem2} onChange={(e) => onReactionElem2Change(e.target.value as ReactionResultSelect)} className="settings-select">
                <option value="unchanged">Unchanged</option>
                <option value="remove">Remove</option>
                {materialOptions.map((material) => (
                  <option key={material} value={material}>{materialLabel(material)}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="reaction-effect-1" className="settings-hint">Effect 1</label>
              <select id="reaction-effect-1" name="reactionEffect1" value={reactionEffect1} onChange={(e) => onReactionEffect1Change(e.target.value as '' | ReactionEffectType)} className="settings-select">
                <option value="">None</option>
                {effectOptions.map((effect) => (
                  <option key={effect.value} value={effect.value}>{effect.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="reaction-effect-2" className="settings-hint">Effect 2</label>
              <select id="reaction-effect-2" name="reactionEffect2" value={reactionEffect2} onChange={(e) => onReactionEffect2Change(e.target.value as '' | ReactionEffectType)} className="settings-select">
                <option value="">None</option>
                {effectOptions.map((effect) => (
                  <option key={effect.value} value={effect.value}>{effect.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex gap-2">
            <button type="button" onClick={onSaveReactionOverride} className="settings-chip-btn settings-chip-btn-connect">
              Save Override
            </button>
            <button type="button" onClick={onClearReactionOverride} className="settings-chip-btn settings-chip-btn-disconnect">
              Clear Override
            </button>
          </div>
          <button type="button" className="btn-filled" disabled={!hasPendingOverrides} onClick={onApplyOverrides}>
            Apply Overrides
          </button>
          <p className="settings-hint" role="status">{hasPendingOverrides
            ? 'Unapplied overrides. Apply to save and activate without restarting the engine.'
            : 'All staged overrides are applied.'}</p>
      </div>
    </section>
  );
};

export default MaterialsSection;
