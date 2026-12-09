import React from 'react';
import { Shield, Sparkles, Users } from 'lucide-react';
import { SectionHeader, Slider, ToggleSwitch, SegmentControl } from '../SettingsControls';
import { SettingsSectionProps } from './types';
import { DEFAULT_SETTINGS } from '../../../constants';

const PALLETES = [8, 16, 32, 42] as const;

const AccessSection: React.FC<SettingsSectionProps> = ({ localSettings, onChange }) => {
  const thresholds = (DEFAULT_SETTINGS.bitsBoostThresholds ?? []).map(
    fallback => localSettings.bitsBoostThresholds?.find(entry => entry?.level === fallback.level) ?? fallback
  );
  const updateThreshold = (level: 1 | 2 | 3 | 4 | 5, bits: number) => {
    onChange('bitsBoostThresholds', thresholds.map(entry => entry.level === level ? { ...entry, bits } : entry));
  };

  return (
    <section className="space-y-4">
      <div className="settings-card space-y-3">
        <SectionHeader>Access Mode</SectionHeader>
        <ToggleSwitch
          label="Enable Tiered Access"
          checked={Boolean(localSettings.matterAccessEnabled)}
          onChange={() => onChange('matterAccessEnabled', !localSettings.matterAccessEnabled)}
          hint="Give strangers smaller palettes and unlock richer matter for regulars/supporters."
        />

        <div className="grid gap-3 lg:grid-cols-2">
          <div>
            <label className="settings-input-label mb-2 flex items-center gap-2"><Users size={14} /> Stranger</label>
            <SegmentControl
              options={PALLETES.map((value) => ({ value, label: String(value) }))}
              value={localSettings.strangerPaletteSize ?? 8}
              onChange={(v) => onChange('strangerPaletteSize', v)}
            />
          </div>
          <div>
            <label className="settings-input-label mb-2 flex items-center gap-2"><Users size={14} /> Chatter</label>
            <SegmentControl
              options={PALLETES.map((value) => ({ value, label: String(value) }))}
              value={localSettings.chatterPaletteSize ?? 16}
              onChange={(v) => onChange('chatterPaletteSize', v)}
            />
          </div>
          <div>
            <label className="settings-input-label mb-2 flex items-center gap-2"><Sparkles size={14} /> Regular</label>
            <SegmentControl
              options={PALLETES.map((value) => ({ value, label: String(value) }))}
              value={localSettings.regularPaletteSize ?? 32}
              onChange={(v) => onChange('regularPaletteSize', v)}
            />
          </div>
          <div>
            <label className="settings-input-label mb-2 flex items-center gap-2"><Shield size={14} /> Supporter</label>
            <SegmentControl
              options={PALLETES.map((value) => ({ value, label: String(value) }))}
              value={localSettings.supporterPaletteSize ?? 42}
              onChange={(v) => onChange('supporterPaletteSize', v)}
            />
          </div>
          <div>
            <label className="settings-input-label mb-2 flex items-center gap-2"><Sparkles size={14} /> Event</label>
            <SegmentControl
              options={PALLETES.map((value) => ({ value, label: String(value) }))}
              value={localSettings.eventPaletteSize ?? 42}
              onChange={(v) => onChange('eventPaletteSize', v)}
            />
          </div>
        </div>
      </div>

      <div className="settings-card space-y-3">
        <SectionHeader>Bits Boosts</SectionHeader>
        <ToggleSwitch
          label="Enable Bits Boosts"
          checked={Boolean(localSettings.bitsBoostEnabled)}
          onChange={() => onChange('bitsBoostEnabled', !localSettings.bitsBoostEnabled)}
          hint="Paid cheers can raise palette size and particle intensity."
        />
        <Slider label="1 bit level" value={thresholds[0]?.bits ?? 1} min={1} max={10} step={1} onChange={(v) => updateThreshold(1, v)} />
        <Slider label="50 bit level" value={thresholds[1]?.bits ?? 50} min={10} max={250} step={10} onChange={(v) => updateThreshold(2, v)} />
        <Slider label="100 bit level" value={thresholds[2]?.bits ?? 100} min={50} max={500} step={25} onChange={(v) => updateThreshold(3, v)} />
        <Slider label="500 bit level" value={thresholds[3]?.bits ?? 500} min={100} max={2500} step={50} onChange={(v) => updateThreshold(4, v)} />
        <Slider label="1000 bit level" value={thresholds[4]?.bits ?? 1000} min={250} max={5000} step={100} onChange={(v) => updateThreshold(5, v)} />
        <p className="settings-hint">Higher tiers map to full palettes and stronger reaction intensity. Event-level boosts use the event palette.</p>
      </div>

      <div className="settings-card space-y-3">
        <SectionHeader>Full Matter Access</SectionHeader>
        <ToggleSwitch
          label="Subscriber Full Matter"
          hint="Subscribers get the full material palette regardless of tier"
          checked={Boolean(localSettings.subscriberFullMatterEnabled)}
          onChange={() => onChange('subscriberFullMatterEnabled', !localSettings.subscriberFullMatterEnabled)}
          ariaLabel="Toggle subscriber full matter"
        />
        <ToggleSwitch
          label="VIP Full Matter"
          hint="VIPs get the full material palette regardless of tier"
          checked={Boolean(localSettings.vipFullMatterEnabled)}
          onChange={() => onChange('vipFullMatterEnabled', !localSettings.vipFullMatterEnabled)}
          ariaLabel="Toggle VIP full matter"
        />
        <ToggleSwitch
          label="Mod Full Matter"
          hint="Moderators get the full material palette regardless of tier"
          checked={Boolean(localSettings.modFullMatterEnabled)}
          onChange={() => onChange('modFullMatterEnabled', !localSettings.modFullMatterEnabled)}
          ariaLabel="Toggle mod full matter"
        />
      </div>
    </section>
  );
};

export default AccessSection;
