import React from 'react';
import { MaterialType, CurveData } from '../../types';
import { CURVE_PRESETS, CurvePresetName } from '../../utils/curveEvaluator';
import ToggleSwitch from '../ToggleSwitch';
export { ToggleSwitch };

const PRESET_OPTIONS: Array<{ value: CurvePresetName | 'custom' | 'none'; label: string }> = [
  { value: 'none', label: 'Linear' },
  { value: 'linear_fade', label: 'Linear Fade' },
  { value: 'ease_out_fade', label: 'Ease Out' },
  { value: 'ease_in_fade', label: 'Ease In' },
  { value: 'pulse', label: 'Pulse' },
  { value: 'velocity_ease_out', label: 'Velocity Ease' },
];

function matchPreset(curve: CurveData | null): CurvePresetName | 'custom' | 'none' {
  if (!curve || curve.points.length === 0) return 'none';
  const sameHandle = (a?: [number, number], b?: [number, number]) =>
    (a?.[0] ?? 0) === (b?.[0] ?? 0) && (a?.[1] ?? 0) === (b?.[1] ?? 0);
  for (const [name, preset] of Object.entries(CURVE_PRESETS)) {
    if (name === 'bounce_size') continue;
    const a = preset.points, b = curve.points;
    if (a.length === b.length && a.every((p, i) => p.pos[0] === b[i].pos[0] && p.pos[1] === b[i].pos[1] &&
      sameHandle(p.handleIn, b[i].handleIn) && sameHandle(p.handleOut, b[i].handleOut))) {
      return name as CurvePresetName;
    }
  }
  return 'custom';
}

export function CurvePresetSelector({ label, value, onChange }: {
  label: string;
  value: CurveData | null;
  onChange: (curve: CurveData | null) => void;
}) {
  const currentPreset = matchPreset(value);

  return (
    <label className="block">
      <span className="mb-1 block text-xs text-white/40">{label}</span>
      <select
        value={currentPreset}
        onChange={(e) => {
          const v = e.target.value;
          if (v === 'none') onChange(null);
          else if (v !== 'custom') onChange(CURVE_PRESETS[v as CurvePresetName]);
        }}
        className="settings-select py-1 text-xs"
      >
        {currentPreset === 'custom' && <option value="custom">Custom (saved curve)</option>}
        {PRESET_OPTIONS.map(opt => (
          <option key={opt.value} value={opt.value}>{opt.label}</option>
        ))}
      </select>
    </label>
  );
}

export function SectionHeader({ children }: { children: React.ReactNode }) {
  return <h3 className="settings-section-title">{children}</h3>;
}

interface SettingsInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
}

export function SettingsInput({ label, ...props }: SettingsInputProps) {
  const input = (
    <input
      {...props}
      placeholder={props.placeholder ?? ' '}
      className={`settings-input ${props.className ?? ''}`}
    />
  );
  if (!label) {
    return input;
  }
  return (
    <div className="settings-text-field">
      {input}
      <span className="settings-text-field__label" aria-hidden="true">{label}</span>
    </div>
  );
}

export function SettingsSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={`settings-select ${props.className ?? ''}`}
    />
  );
}

export function Slider({ label, value, display, min, max, step, onChange, hint, warn }: {
  label: string;
  value: number;
  display?: string;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  hint?: string;
  warn?: boolean;
}) {
  return (
    <div className="settings-field">
      <label className="settings-slider-label">
        <span className="settings-slider-name">{label}</span>
        <span className={warn ? 'settings-slider-value settings-slider-value-warn' : 'settings-slider-value'}>{display ?? value}</span>
      </label>
      <input
        type="range" min={min} max={max} step={step}
        value={value}
        onChange={(e) => onChange(step >= 1 ? parseInt(e.target.value) : parseFloat(e.target.value))}
        className="settings-slider"
      />
      {hint && <p className="settings-hint">{hint}</p>}
    </div>
  );
}

export function SegmentControl<T>({ options, value, onChange, formatValue }: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (v: T) => void;
  formatValue?: (v: T) => string;
}) {
  return (
    <div className="settings-segment-control">
      {options.map(opt => (
        <button
          key={String(opt.value)}
          onClick={() => onChange(opt.value)}
          className={`settings-segment-option ${
            value === opt.value ? 'settings-segment-option-active' : 'settings-segment-option-idle'
          }`}
        >
          {formatValue ? formatValue(opt.value) : opt.label}
        </button>
      ))}
    </div>
  );
}

export type ReactionResultSelect = 'unchanged' | 'remove' | MaterialType;
