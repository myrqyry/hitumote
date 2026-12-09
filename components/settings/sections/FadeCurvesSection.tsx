import React from 'react';
import { CurvePresetSelector, SectionHeader } from '../SettingsControls';
import { SettingsSectionProps } from './types';

const FadeCurvesSection: React.FC<SettingsSectionProps> = ({ localSettings, onChange }) => {
  return (
    <section className="settings-card space-y-3">
      <SectionHeader>Remain Curves</SectionHeader>
      <p className="settings-hint">
        Adjust opacity and velocity as material pixels finish. Their square size stays fixed until removal.
      </p>
      <div className="space-y-2">
        <CurvePresetSelector
          label="Remain Opacity"
          value={localSettings.fadeOpacityCurve}
          onChange={(curve) => onChange('fadeOpacityCurve', curve)}
        />
        <CurvePresetSelector
          label="Remain Velocity"
          value={localSettings.velocityCurve}
          onChange={(curve) => onChange('velocityCurve', curve)}
        />
      </div>
    </section>
  );
};

export default FadeCurvesSection;
