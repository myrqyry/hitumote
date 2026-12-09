import { DEFAULT_SETTINGS } from '../constants';
import type { AppSettings } from '../types';
import { createLogger } from './logger';
import { validateSettings } from './settingsSchema';

const log = createLogger('SettingsPersistence');

export const SETTINGS_KEY = 'noita_overlay_settings';

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    log.warn('Failed to save settings to localStorage');
  }
}

function sanitizeChannelParam(input: string): string {
  return input.replace(/[^a-zA-Z0-9_-]/g, '').trim();
}

function getUrlSearchParams(): URLSearchParams | null {
  if (typeof window === 'undefined') return null;
  try {
    return new URLSearchParams(window.location.search);
  } catch {
    return null;
  }
}

function getUrlChannelOverride(paramName: 'channel' | 'channels'): string | null {
  const params = getUrlSearchParams();
  if (!params) return null;

  const value = params.get(paramName);
  if (!value?.trim()) return null;

  for (const raw of value.split(',')) {
    const sanitized = sanitizeChannelParam(raw);
    if (sanitized) return sanitized;
  }

  return null;
}

export function loadSettings(): AppSettings {
  const urlChannel = getUrlChannelOverride('channel') ?? getUrlChannelOverride('channels');

  const withUrlOverride = (settings: AppSettings): AppSettings =>
    urlChannel
      ? { ...settings, twitchChannel: urlChannel.trim() || DEFAULT_SETTINGS.twitchChannel }
      : settings;

  try {
    const saved = localStorage.getItem(SETTINGS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      const validated = validateSettings(parsed);
      // validateSettings always returns a valid AppSettings (falls back to defaults on error)
      if (validated.settingsVersion !== DEFAULT_SETTINGS.settingsVersion) {
        log.warn('Settings version mismatch, merging with defaults.');
        const priorVersion = validated.settingsVersion;
        const merged = {
          ...DEFAULT_SETTINGS,
          ...validated,
          // v18 graduates WebGPU from experimental opt-in to the default renderer.
          // Apply that migration once; a user can switch it back off afterward
          // and current-version settings will preserve the explicit choice.
          r3fPreferWebGPU: priorVersion < 18 ? true : validated.r3fPreferWebGPU,
          settingsVersion: DEFAULT_SETTINGS.settingsVersion,
        };
        saveSettings(merged);
        return withUrlOverride(merged);
      }
      return withUrlOverride(validated);
    }
  } catch (error) {
    log.warn('Failed to parse saved settings, resetting to defaults.', error);
    localStorage.removeItem(SETTINGS_KEY);
  }

  if (!urlChannel) return DEFAULT_SETTINGS;

  return {
    ...DEFAULT_SETTINGS,
    twitchChannel: urlChannel.trim() || DEFAULT_SETTINGS.twitchChannel,
  };
}
