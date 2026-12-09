import { create } from 'zustand';
import { AppSettings } from '../types';
import { loadSettings, saveSettings } from '../utils/settingsPersistence';

interface SettingsState {
  settings: AppSettings;
  setSettings: (newSettings: AppSettings) => void;
  reinitialize: () => void;
}

const SAVE_DEBOUNCE_MS = import.meta.env.VITEST ? 0 : 400;
let saveTimeoutId: ReturnType<typeof setTimeout> | null = null;
let pendingSettings: AppSettings | null = null;

function cancelPendingSave(): void {
  if (saveTimeoutId !== null) {
    clearTimeout(saveTimeoutId);
    saveTimeoutId = null;
  }
}

function flushPendingSave(): void {
  cancelPendingSave();
  if (pendingSettings !== null) {
    const settings = pendingSettings;
    pendingSettings = null;
    saveSettings(settings);
  }
}

export const useSettingsStore = create<SettingsState>()((set) => ({
  settings: loadSettings(),
  setSettings: (newSettings) => {
    cancelPendingSave();
    pendingSettings = newSettings;
    saveTimeoutId = setTimeout(flushPendingSave, SAVE_DEBOUNCE_MS);
    set({ settings: newSettings });
  },
  reinitialize: () => {
    flushPendingSave();
    set({ settings: loadSettings() });
  },
}));

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushPendingSave);
  window.addEventListener('beforeunload', flushPendingSave);
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    flushPendingSave();
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', flushPendingSave);
      window.removeEventListener('beforeunload', flushPendingSave);
    }
  });
}
