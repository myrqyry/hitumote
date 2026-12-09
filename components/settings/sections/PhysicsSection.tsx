import React from 'react';
import { SectionHeader, Slider } from '../SettingsControls';
import { SettingsSectionProps } from './types';

const PhysicsSection: React.FC<SettingsSectionProps> = ({ localSettings, onChange }) => {
  return (
    <section className="space-y-4">
      <div className="settings-card space-y-3">
        <SectionHeader>Forces</SectionHeader>

        <div className="space-y-3">
          <Slider
            label="Gravity"
            value={localSettings.physicsGravity}
            display={`${localSettings.physicsGravity}`}
            min={0}
            max={2}
            step={0.05}
            onChange={(v) => onChange('physicsGravity', v)}
          />

          <Slider
            label="Air Drag"
            value={localSettings.physicsDrag}
            display={`${localSettings.physicsDrag}`}
            min={0}
            max={1}
            step={0.01}
            onChange={(v) => onChange('physicsDrag', v)}
            hint="How much free-moving particles slow down every frame"
          />

          <Slider
            label="Animation Speed"
            value={localSettings.animationSpeed}
            display={`${localSettings.animationSpeed.toFixed(1)}x`}
            min={0.1}
            max={10}
            step={0.1}
            onChange={(v) => onChange('animationSpeed', v)}
            hint="Multiplier for animated playback and initial particle velocity"
          />
        </div>
      </div>
    </section>
  );
};

export default PhysicsSection;
