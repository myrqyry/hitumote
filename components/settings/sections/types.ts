import { AppSettings, CurveData, CustomEmote, EventTrigger } from '../../../types';

export type SettingsValue = number | string | boolean | CurveData | CustomEmote[] | EventTrigger[] | Array<{ bits: number; level: 1 | 2 | 3 | 4 | 5 }> | null;

export interface SettingsSectionProps {
  localSettings: AppSettings;
  onChange: (key: keyof AppSettings, value: SettingsValue) => void;
  onToggle?: (key: keyof AppSettings) => void;
}
