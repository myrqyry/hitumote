import { AppSettings } from '../types';
import { SettingsSchema, validateSettings } from './settingsSchema';

export const RAW_SETTINGS_DEFAULTS: AppSettings = SettingsSchema.parse({});

/**
 * Core settings overrides applied after user input. These ensure OBS overlay
 * behavior regardless of what the user sets.
 */
const CORE_OVERRIDES = {
  advancedMaterialDetection: true,
  previewMode: false,
  particleShape: 'square',
} as const;

export function enforceCoreSettings(settings: AppSettings): AppSettings {
  return {
    ...validateSettings(settings),
    ...CORE_OVERRIDES,
  };
}
