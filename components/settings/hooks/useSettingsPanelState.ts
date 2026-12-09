import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppSettings, MaterialType, ReactionEffectType } from '../../../types';
import { DEFAULT_SETTINGS } from '../../../constants';
import { enforceCoreSettings } from '../../../utils/enforcedSettings';
import { MATERIAL_REGISTRY, MaterialCustomization, ReactionDef } from '../../../utils/materialRegistry';
import {
  MaterialCustomizationState,
  applyMaterialCustomizationState,
  clearMaterialCustomizationState,
  loadMaterialCustomizationState,
  parseMaterialCustomizationState,
  saveMaterialCustomizationState,
  serializeMaterialCustomizationState,
} from '../../../utils/materialCustomization';
import type { SettingsValue } from '../sections/types';
import type { ReactionResultSelect } from '../SettingsControls';
import type { ToastType } from '../../Toast';

export const MATERIAL_OPTIONS = Object.keys(MATERIAL_REGISTRY) as MaterialType[];
const MANUAL_CONNECTION_KEYS = new Set<keyof AppSettings>([
  'twitchChannel',
  'kickChannel',
  'enableTwitch',
  'enableKick',
]);

export const EFFECT_OPTIONS: Array<{ value: ReactionEffectType; label: string }> = [
  { value: 'steam_puff', label: 'Steam Puff' },
  { value: 'spark_burst', label: 'Spark Burst' },
  { value: 'acid_bubble', label: 'Acid Bubble' },
  { value: 'magic_sparkle', label: 'Magic Sparkle' },
  { value: 'glow_pulse', label: 'Glow Pulse' },
  { value: 'smoke_plume', label: 'Smoke Plume' },
  { value: 'splash', label: 'Splash' },
  { value: 'embers', label: 'Embers' },
  { value: 'acid_fizz', label: 'Acid Fizz' },
  { value: 'explosion_flash', label: 'Explosion Flash' },
  { value: 'dust_scatter', label: 'Dust Scatter' },
  { value: 'frost_crackle', label: 'Frost Crackle' },
  { value: 'vapor_jet', label: 'Vapor Jet' },
  { value: 'shock_ring', label: 'Shock Ring' },
];

const reactionSelectToDef = (value: ReactionResultSelect): MaterialType | null | undefined => {
  if (value === 'unchanged') return undefined;
  if (value === 'remove') return null;
  return value;
};

const reactionDefToSelect = (value: MaterialType | null | undefined): ReactionResultSelect => {
  if (value === undefined) return 'unchanged';
  if (value === null) return 'remove';
  return value;
};

interface UseSettingsPanelStateArgs {
  settings: AppSettings;
  isOpen: boolean;
  onSave: (s: AppSettings) => void;
}

export function useSettingsPanelState({ settings, isOpen, onSave }: UseSettingsPanelStateArgs) {
  const [localSettings, setLocalSettings] = useState<AppSettings>(() => enforceCoreSettings(settings));
  const [showToast, setShowToast] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [toastType, setToastType] = useState<ToastType>('success');
  const [isSaving, setIsSaving] = useState(false);

  const [customizationState, setCustomizationState] = useState<MaterialCustomizationState>(() => loadMaterialCustomizationState());
  const [isSettingsDirty, setIsSettingsDirty] = useState(false);
  const [isCustomizationDirty, setIsCustomizationDirty] = useState(false);

  // Restart-required settings tracking
  const [needsRestart, setNeedsRestart] = useState(false);
  
  const [selectedMaterial, setSelectedMaterial] = useState<MaterialType>('water');
  const [reactionSource, setReactionSource] = useState<MaterialType>('water');
  const [reactionTarget, setReactionTarget] = useState<MaterialType>('lava');
  const initialReaction = customizationState.reactions.find(entry => entry.source === reactionSource && entry.target === reactionTarget)?.reaction;
  const [reactionElem1, setReactionElem1] = useState<ReactionResultSelect>(() => reactionDefToSelect(initialReaction?.elem1));
  const [reactionElem2, setReactionElem2] = useState<ReactionResultSelect>(() => reactionDefToSelect(initialReaction?.elem2));
  const [reactionEffect1, setReactionEffect1] = useState<'' | ReactionEffectType>(() => initialReaction?.effect1 ?? '');
  const [reactionEffect2, setReactionEffect2] = useState<'' | ReactionEffectType>(() => initialReaction?.effect2 ?? '');

  const [previousSettings, setPreviousSettings] = useState(settings);
  const [previousOpen, setPreviousOpen] = useState(isOpen);
  if (settings !== previousSettings || isOpen !== previousOpen) {
    setPreviousSettings(settings);
    setPreviousOpen(isOpen);
    if (isOpen) {
      setLocalSettings(enforceCoreSettings(settings));
      setIsSettingsDirty(false);
      setNeedsRestart(false);
    }
  }

  // Debounced save for rapid slider movements
  const saveTimeoutRef = useRef<number | null>(null);
  const pendingSaveRef = useRef<AppSettings | null>(null);
  const saveSettings = useCallback((next: AppSettings) => {
    if (saveTimeoutRef.current) window.clearTimeout(saveTimeoutRef.current);
    pendingSaveRef.current = next;

    setIsSaving(true);
    saveTimeoutRef.current = window.setTimeout(() => {
      if (pendingSaveRef.current) {
        onSave(pendingSaveRef.current);
        pendingSaveRef.current = null;
      }
      setIsSaving(false);
      saveTimeoutRef.current = null;
    }, 400);
  }, [onSave]);

  // Flush any pending debounced save on unmount so settings aren't lost
  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) {
        window.clearTimeout(saveTimeoutRef.current);
        if (pendingSaveRef.current) {
          onSave(pendingSaveRef.current);
          pendingSaveRef.current = null;
        }
      }
    };
  }, [onSave]);

  const handleChange = useCallback((key: keyof AppSettings, value: SettingsValue) => {
    const nextSettings = { ...localSettings, [key]: value } as AppSettings;
    setLocalSettings(nextSettings);
    setIsSettingsDirty(true);

    const requiresRestart = key === 'maxParticles' || key === 'canvasWidth' || key === 'canvasHeight' || key === 'r3fPreferWebGPU';
    
    if (requiresRestart) {
      setNeedsRestart(true);
    } else if (!MANUAL_CONNECTION_KEYS.has(key)) {
      saveSettings(nextSettings);
    }
  }, [localSettings, saveSettings]);

  const handleToggle = useCallback((key: keyof AppSettings) => {
    const nextSettings = { ...localSettings, [key]: !localSettings[key] } as AppSettings;
    setLocalSettings(nextSettings);
    setIsSettingsDirty(true);

    if (key === 'r3fPreferWebGPU') {
      setNeedsRestart(true);
    } else if (!MANUAL_CONNECTION_KEYS.has(key)) {
      saveSettings(nextSettings);
    }
  }, [localSettings, saveSettings]);

  const selectedMaterialCustomization: MaterialCustomization = useMemo(
    () => customizationState.materials[selectedMaterial] ?? {},
    [customizationState.materials, selectedMaterial]
  );

  const setSelectedMaterialCustomization = useCallback((patch: MaterialCustomization) => {
    setCustomizationState((prev) => ({
      ...prev,
      materials: {
        ...prev.materials,
        [selectedMaterial]: {
          ...prev.materials[selectedMaterial],
          ...patch,
        },
      },
    }));
    setIsCustomizationDirty(true);
  }, [selectedMaterial]);

  const currentReaction = customizationState.reactions.find(entry => entry.source === reactionSource && entry.target === reactionTarget)?.reaction;
  const [previousReaction, setPreviousReaction] = useState<{ source: MaterialType; target: MaterialType; reaction: ReactionDef | null | undefined }>(() => ({ source: reactionSource, target: reactionTarget, reaction: currentReaction }));
  // Initialize stored overrides and reset the draft only on selection or
  // stored reaction changes, not every unrelated render.
  if (previousReaction.source !== reactionSource || previousReaction.target !== reactionTarget || previousReaction.reaction !== currentReaction) {
    setPreviousReaction({ source: reactionSource, target: reactionTarget, reaction: currentReaction });
    setReactionElem1(reactionDefToSelect(currentReaction?.elem1));
    setReactionElem2(reactionDefToSelect(currentReaction?.elem2));
    setReactionEffect1(currentReaction?.effect1 ?? '');
    setReactionEffect2(currentReaction?.effect2 ?? '');
  }

  const saveReactionOverride = useCallback(() => {
    const reaction: ReactionDef = {};
    const elem1 = reactionSelectToDef(reactionElem1);
    const elem2 = reactionSelectToDef(reactionElem2);
    if (elem1 !== undefined) reaction.elem1 = elem1;
    if (elem2 !== undefined) reaction.elem2 = elem2;
    if (reactionEffect1) reaction.effect1 = reactionEffect1;
    if (reactionEffect2) reaction.effect2 = reactionEffect2;

    setCustomizationState((prev) => {
      const nextReactions = prev.reactions.filter((entry) => !(entry.source === reactionSource && entry.target === reactionTarget));
      nextReactions.push({ source: reactionSource, target: reactionTarget, reaction });
      return { ...prev, reactions: nextReactions };
    });
    setIsCustomizationDirty(true);

    setToastMessage('Reaction override staged. Apply Overrides to activate.');
    setToastType('success');
    setShowToast(true);
  }, [reactionElem1, reactionElem2, reactionEffect1, reactionEffect2, reactionSource, reactionTarget]);

  const clearReactionOverride = useCallback(() => {
    setCustomizationState((prev) => ({
      ...prev,
      reactions: prev.reactions.filter((entry) => !(entry.source === reactionSource && entry.target === reactionTarget)),
    }));
    setIsCustomizationDirty(true);
    setReactionElem1('unchanged');
    setReactionElem2('unchanged');
    setReactionEffect1('');
    setReactionEffect2('');
    setToastMessage('Reaction removal staged. Apply Overrides to activate.');
    setToastType('info');
    setShowToast(true);
  }, [reactionSource, reactionTarget]);

  const handleExportCustomizations = useCallback(() => {
    const json = serializeMaterialCustomizationState(customizationState);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hitumote-material-customizations.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    setToastMessage('Customization profile exported.');
    setToastType('success');
    setShowToast(true);
  }, [customizationState]);

  const handleImportCustomizations = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    let raw: string;
    try {
      raw = await file.text();
    } catch {
      setToastMessage('Could not read customization file.');
      setToastType('error');
      setShowToast(true);
      return;
    }
    const parsed = parseMaterialCustomizationState(raw);
    if (parsed.ok === false) {
      setToastMessage(parsed.error);
      setToastType('error');
      setShowToast(true);
      return;
    }

    setCustomizationState(parsed.state);
    try {
      saveMaterialCustomizationState(parsed.state);
      applyMaterialCustomizationState(parsed.state);
      setIsCustomizationDirty(false);
      setToastMessage('Customization profile imported.');
      setToastType('success');
    } catch {
      setIsCustomizationDirty(true);
      setToastMessage('Could not save imported profile. Your draft is retained.');
      setToastType('error');
    }
    setShowToast(true);
  }, []);

  const handleApplyCustomizations = useCallback(() => {
    try {
      saveMaterialCustomizationState(customizationState);
      applyMaterialCustomizationState(customizationState);
      setIsCustomizationDirty(false);
      setToastMessage('Material and reaction overrides applied.');
      setToastType('success');
    } catch {
      setToastMessage('Could not save overrides. Your draft is retained.');
      setToastType('error');
    }
    setShowToast(true);
  }, [customizationState]);

  const handleSave = useCallback(() => {
    const hasChanges = isSettingsDirty || isCustomizationDirty;
    const nextSettings = enforceCoreSettings(localSettings);
    try {
      if (isCustomizationDirty) {
        saveMaterialCustomizationState(customizationState);
        applyMaterialCustomizationState(customizationState);
      }
      if (saveTimeoutRef.current !== null) window.clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
      pendingSaveRef.current = null;
      setIsSaving(false);
      onSave(nextSettings);
      setLocalSettings(nextSettings);
      setIsSettingsDirty(false);
      setIsCustomizationDirty(false);
      setToastMessage(hasChanges ? 'Settings applied!' : 'No changes to apply.');
      setToastType(hasChanges ? 'success' : 'info');
    } catch {
      setToastMessage('Could not save settings. Your draft is retained.');
      setToastType('error');
    }
    setShowToast(true);
  }, [customizationState, isCustomizationDirty, isSettingsDirty, localSettings, onSave]);

  const handleResetToDefaults = useCallback(() => {
    try {
      clearMaterialCustomizationState();
      if (saveTimeoutRef.current !== null) window.clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
      pendingSaveRef.current = null;
      setIsSaving(false);
      setLocalSettings(DEFAULT_SETTINGS);
      setIsSettingsDirty(false);
      onSave(DEFAULT_SETTINGS);
      setCustomizationState(loadMaterialCustomizationState());
      setIsCustomizationDirty(false);
      setToastMessage('Reset to defaults');
      setToastType('success');
    } catch {
      setToastMessage('Could not reset settings. Your draft is retained.');
      setToastType('error');
    }
    setShowToast(true);
  }, [onSave]);

  const hasAnyChanges = isSettingsDirty || isCustomizationDirty;

  return {
    localSettings,
    showToast,
    toastMessage,
    toastType,
    setShowToast,
    isSaving,
    needsRestart,
    selectedMaterial,
    reactionSource,
    reactionTarget,
    reactionElem1,
    reactionElem2,
    reactionEffect1,
    reactionEffect2,
    selectedMaterialCustomization,
    materialCustomizations: customizationState.materials,
    hasAnyChanges,
    isCustomizationDirty,
    handleApplyCustomizations,
    handleChange,
    handleToggle,
    setSelectedMaterial,
    setReactionSource,
    setReactionTarget,
    setReactionElem1,
    setReactionElem2,
    setReactionEffect1,
    setReactionEffect2,
    setSelectedMaterialCustomization,
    saveReactionOverride,
    clearReactionOverride,
    handleExportCustomizations,
    handleImportCustomizations,
    handleSave,
    handleResetToDefaults,
  };
}
