import React, { useRef } from 'react';
import gsap from 'gsap';
import { PALETTE_OPTIONS, THEME_OPTIONS, THEMES } from '../../../constants';
import { AppSettings } from '../../../types';
import { useGsapEffect } from '../../../utils/gsap';
import { SectionHeader, SegmentControl, Slider, SettingsSelect } from '../SettingsControls';
import { SettingsSectionProps } from './types';

const AppearanceSection: React.FC<SettingsSectionProps> = ({ localSettings, onChange }) => {
  const themeButtonsRef = useRef<HTMLDivElement>(null);
  const worstCaseTrailPoints = localSettings.maxParticles * localSettings.trailLength;

  useGsapEffect(() => {
    if (!themeButtonsRef.current) return;

    const buttons = themeButtonsRef.current.querySelectorAll('button');
    gsap.fromTo(
      buttons,
      { autoAlpha: 0, y: 12, scale: 0.95 },
      {
        autoAlpha: 1,
        y: 0,
        scale: 1,
        duration: 0.3,
        stagger: 0.04,
        ease: 'spring(1, 90, 10, 0)',
      }
    );
  }, []);

  return (
    <section className="space-y-4">
      <div className="settings-card space-y-3">
        <SectionHeader>Appearance</SectionHeader>
        <div className="space-y-3">
          <Slider
            label="Trail Length"
            value={localSettings.trailLength}
            display={localSettings.trailLength === 0 ? 'Off' : `${localSettings.trailLength}`}
            min={0}
            max={10}
            step={1}
            onChange={(v) => onChange('trailLength', v)}
            hint={`Cost scales with moving particles × trail length. Current worst case: ${worstCaseTrailPoints.toLocaleString()} trail points; renderer cap: 50,000.`}
          />

          <div>
            <p id="color-palette-label" className="text-sm mb-1 block">Color Palette</p>
            <div ref={themeButtonsRef} className="settings-palette-wrap" role="group" aria-labelledby="color-palette-label">
              {THEME_OPTIONS.map((theme) => (
                <button
                  key={theme.value}
                  onClick={() => onChange('theme', theme.value)}
                  className={`settings-palette-btn ${
                    localSettings.theme === theme.value ? 'settings-palette-btn-active' : 'settings-palette-btn-idle'
                  }`}
                >
                  <span className="block">{theme.label}</span>
                  <span
                    className="mt-1 flex h-1.5 overflow-hidden rounded-full"
                    data-theme-preview={theme.value}
                    aria-hidden="true"
                  >
                    {Object.values(THEMES[theme.value] ?? {}).slice(0, 8).map((color, index) => (
                      <span
                        key={`${theme.value}-preview-${index}`}
                        className="h-full flex-1"
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </span>
                </button>
              ))}
            </div>
            <p className="settings-hint">
              {THEME_OPTIONS.find((t) => t.value === localSettings.theme)?.description}
            </p>
          </div>

          <div>
            <p id="palette-depth-label" className="text-sm mb-1 block">Palette Depth</p>
            <div role="group" aria-labelledby="palette-depth-label">
              <SegmentControl
                options={PALETTE_OPTIONS.map((o) => ({ value: o.value, label: String(o.value) }))}
                value={localSettings.paletteSize}
                onChange={(v) => onChange('paletteSize', v)}
              />
            </div>
            <p className="settings-hint">
              {PALETTE_OPTIONS.find((o) => o.value === localSettings.paletteSize)?.description}
            </p>
          </div>

          <div>
            <label htmlFor="dithering-method-select" className="text-sm mb-1 block">Dithering</label>
            <SettingsSelect
              id="dithering-method-select"
              aria-label="Dithering method"
              name="ditheringMethod"
              value={localSettings.ditheringMethod}
              onChange={(e) => onChange('ditheringMethod', e.target.value as AppSettings['ditheringMethod'])}
            >
              <option value="none">None (sharp edges)</option>
              <option value="floyd-steinberg">Floyd-Steinberg (smooth)</option>
              <option value="atkinson">Atkinson (high contrast)</option>
              <option value="sierra-lite">Sierra Lite (fast)</option>
              <option value="bayer2x2">Bayer 2x2 (coarse)</option>
              <option value="bayer2x2-h">Bayer 2x2 Horizontal</option>
              <option value="bayer2x2-v">Bayer 2x2 Vertical</option>
              <option value="bayer2x2-d">Bayer 2x2 Diagonal</option>
              <option value="bayer4x4">Bayer 4x4 (standard)</option>
              <option value="bayer8x8">Bayer 8x8 (fine)</option>
            </SettingsSelect>
            <p className="settings-hint">
              Controls how the selected palette is distributed across emote edges.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};

export default AppearanceSection;
