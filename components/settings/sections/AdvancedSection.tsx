import React from 'react';
import { SectionHeader, Slider, ToggleSwitch, SettingsSelect, SettingsInput } from '../SettingsControls';
import { SettingsSectionProps } from './types';
import type { MaterialType } from '../../../types';

const AdvancedSection: React.FC<SettingsSectionProps> = ({ localSettings, onChange, onToggle }) => {
  return (
    <section className="space-y-4">
      <div className="settings-card space-y-3">
        <SectionHeader>Performance</SectionHeader>
        <Slider
          label="Max Particles"
          value={localSettings.maxParticles}
          display={`${localSettings.maxParticles}`}
          min={1000}
          max={50000}
          step={1000}
          onChange={(v) => onChange('maxParticles', v)}
          warn={localSettings.maxParticles > 30000}
          hint={localSettings.maxParticles > 30000
            ? 'High counts may impact performance. The pool includes assembled, moving, settled, and fading particles.'
            : 'Total particle pool, including settled and fading particles.'}
        />
        <Slider
          label="Particle Repulsion"
          value={localSettings.collisionRepulsion}
          display={`${localSettings.collisionRepulsion}`}
          min={0}
          max={2}
          step={0.05}
          onChange={(v) => onChange('collisionRepulsion', v)}
          hint="How strongly overlapping moving particles push apart."
        />
        <ToggleSwitch
          label="Prefer WebGPU"
          hint="Use native WebGPU when available. Unsupported or failed WebGPU initialization falls back to WebGL automatically."
          checked={localSettings.r3fPreferWebGPU}
          onChange={() => onChange('r3fPreferWebGPU', !localSettings.r3fPreferWebGPU)}
          ariaLabel="Prefer WebGPU renderer"
        />
        <ToggleSwitch
          label="FPS Monitor"
          hint="Show the optional performance readout."
          checked={localSettings.showFPS}
          onChange={() => onToggle?.('showFPS')}
          ariaLabel="Show FPS Monitor"
        />
      </div>

      <div className="settings-card space-y-3">
        <SectionHeader>Image Processing</SectionHeader>
        <Slider
          label="Alpha Noise Floor"
          value={localSettings.transparencyThreshold}
          display={`${localSettings.transparencyThreshold}`}
          min={0}
          max={255}
          step={1}
          onChange={(v) => onChange('transparencyThreshold', v)}
          hint="Ignore nearly invisible source pixels; partial alpha above this is preserved with ordered particle coverage."
        />
        <ToggleSwitch
          label="Static Compatibility Mode"
          checked={localSettings.safeEmoteMode}
          onChange={() => onChange('safeEmoteMode', !localSettings.safeEmoteMode)}
          hint="Skip animated-image probing and frame decoding if a restrictive OBS/browser host blocks those requests. Leave off normally."
          ariaLabel="Toggle static compatibility mode"
        />
      </div>

      <div className="settings-card space-y-3">
        <SectionHeader>Glow & Reactions</SectionHeader>
        <div>
          <label className="mb-1.5 block text-xs text-white/45" htmlFor="ambient-emission-level">
            Ambient Material FX
          </label>
          <SettingsSelect
            id="ambient-emission-level"
            value={localSettings.ambientEmissionLevel}
            onChange={(e) => onChange('ambientEmissionLevel', e.target.value)}
          >
            <option value="off">Off</option>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </SettingsSelect>
          <p className="settings-hint">Tiny, short-lived accents after breakup: tier 8 none, 16 mist, 32 smoke/embers, 42 magic. Does not spawn extra emote pixels.</p>
        </div>
        <Slider
          label="Bloom Intensity"
          value={localSettings.bloomIntensity}
          display={localSettings.bloomIntensity.toFixed(2)}
          min={0}
          max={1}
          step={0.05}
          onChange={(v) => onChange('bloomIntensity', v)}
          hint="Subtle bloom for high-energy accents (0 = off)."
        />
        <Slider
          label="Effect Intensity"
          value={localSettings.effectIntensity}
          display={`${localSettings.effectIntensity.toFixed(2)}x`}
          min={0.25}
          max={2}
          step={0.25}
          onChange={(v) => onChange('effectIntensity', v)}
          hint="Reaction energy for sparks, bursts, and material events."
        />
        <Slider
          label="Effect Duration"
          value={localSettings.effectLifetime}
          display={`${localSettings.effectLifetime.toFixed(2)}x`}
          min={0.25}
          max={4}
          step={0.25}
          onChange={(v) => onChange('effectLifetime', v)}
          hint="How long reaction accents remain visible."
        />
      </div>

      <div className="settings-card space-y-3">
        <SectionHeader>Canvas</SectionHeader>
        <p className="settings-hint">0 uses the browser source dimensions. Changing canvas size restarts the particle engine.</p>
        <div className="flex gap-2">
          <div className="flex-1">
            <SettingsInput
              id="canvas-width-input"
              name="canvasWidth"
              aria-label="Canvas width"
              type="number"
              value={localSettings.canvasWidth}
              min={0}
              max={7680}
              onChange={(e) => onChange('canvasWidth', Math.min(7680, Math.max(0, parseInt(e.target.value, 10) || 0)))}
              label="Width"
            />
          </div>
          <div className="flex-1">
            <SettingsInput
              id="canvas-height-input"
              name="canvasHeight"
              aria-label="Canvas height"
              type="number"
              value={localSettings.canvasHeight}
              min={0}
              max={4320}
              onChange={(e) => onChange('canvasHeight', Math.min(4320, Math.max(0, parseInt(e.target.value, 10) || 0)))}
              label="Height"
            />
          </div>
        </div>
      </div>

      <div className="settings-card space-y-3">
        <SectionHeader>Text Commands</SectionHeader>
        <ToggleSwitch
          label="Enable Text Commands"
          hint="Allow !text to spawn custom particle messages."
          checked={localSettings.textCommandEnabled}
          onChange={() => onChange('textCommandEnabled', !localSettings.textCommandEnabled)}
          ariaLabel="Toggle text commands"
        />
        {localSettings.textCommandEnabled && (
          <div className="space-y-3">
            <Slider
              label="Text Magnetic Force"
              value={localSettings.textMagneticForce}
              display={`${localSettings.textMagneticForce}`}
              min={0}
              max={2}
              step={0.1}
              onChange={(v) => onChange('textMagneticForce', v)}
              hint="Strength of particle attraction to text."
            />
            <div>
              <label className="mb-1.5 block text-xs text-white/45" htmlFor="volatile-material-select">Volatile Material</label>
              <SettingsSelect
                id="volatile-material-select"
                name="textVolatileMaterial"
                value={localSettings.textVolatileMaterial}
                onChange={(e) => onChange('textVolatileMaterial', e.target.value as MaterialType)}
              >
                {['nitro', 'fire', 'lava', 'acid', 'gas', 'oil', 'alcohol'].map((material) => (
                  <option key={material} value={material}>
                    {material.charAt(0).toUpperCase() + material.slice(1)}
                  </option>
                ))}
              </SettingsSelect>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};

export default AdvancedSection;
