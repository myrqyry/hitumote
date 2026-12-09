import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { MAX_TRAIL_POINTS } from '../components/hooks/useParticleRenderer';
import AdvancedSection from '../components/settings/sections/AdvancedSection';
import PhysicsSection from '../components/settings/sections/PhysicsSection';
import { createDefaultSettings, validateSettings } from '../utils/settingsSchema';
import { MAX_MATERIAL_MOTION_LIFETIME_MS } from '../utils/materialMotion';

describe('Hitumote balanced first-run defaults', () => {
  afterEach(() => vi.restoreAllMocks());

  it('fits the OBS browser viewport without losing native pixel detail or the established aesthetic', () => {
    const defaults = createDefaultSettings();
    expect(defaults).toEqual(DEFAULT_SETTINGS);
    expect([defaults.canvasWidth, defaults.canvasHeight]).toEqual([0, 0]);
    expect(defaults.emoteHeight).toBe(24);
    expect(defaults.r3fPreferWebGPU).toBe(true);
    expect(defaults.particleShape).toBe('square');
    expect(defaults.theme).toBe('rosy42');
    expect(defaults.ditheringMethod).toBe('floyd-steinberg');
    expect(defaults.safeEmoteMode).toBe(false); // animated cosmetics remain available
    expect(defaults.duplicateChargeEnabled).toBe(false);
  });

  it('budgets the worst-case tail length inside the R3F trail renderer capacity', () => {
    expect(DEFAULT_SETTINGS.maxParticles).toBe(16000);
    expect(DEFAULT_SETTINGS.trailLength).toBe(3);
    expect(DEFAULT_SETTINGS.maxParticles * DEFAULT_SETTINGS.trailLength).toBeLessThanOrEqual(MAX_TRAIL_POINTS);
    expect(DEFAULT_SETTINGS.maxDuplicateEmotes).toBe(1);
    expect(DEFAULT_SETTINGS.maxTotalDuplicateEmotes).toBe(5);
  });

  it('gives emotes time to assemble and be recognized without a hidden long breakup timer', () => {
    expect(DEFAULT_SETTINGS.assemblyStyle).toBe('fall');
    expect(DEFAULT_SETTINGS.assemblyDuration).toBe(900);
    expect(DEFAULT_SETTINGS.sustainDuration).toBe(2000);
    expect('destructDuration' in DEFAULT_SETTINGS).toBe(false);
    expect(MAX_MATERIAL_MOTION_LIFETIME_MS).toBeLessThanOrEqual(6000);
    expect(DEFAULT_SETTINGS.pileDuration).toBe(2000);
    expect(DEFAULT_SETTINGS.fadeDuration).toBe(1000);
  });

  it('keeps saved personal choices valid and independent of the first-run profile', () => {
    const custom = {
      ...DEFAULT_SETTINGS,
      assemblyStyle: 'converge' as const,
      canvasWidth: 1280, canvasHeight: 720,
      maxParticles: 20000, trailLength: 5,
      pileDuration: 3000, fadeDuration: 1500,
    };
    expect(validateSettings(custom)).toEqual(custom);
  });

  it('makes the existing fractional physics defaults representable by range sliders', () => {
    const physics = document.createElement('div');
    physics.innerHTML = renderToStaticMarkup(<PhysicsSection localSettings={DEFAULT_SETTINGS} onChange={vi.fn()} />);
    const gravity = physics.querySelector<HTMLInputElement>('input[type="range"]')!;
    expect(gravity.valueAsNumber).toBe(DEFAULT_SETTINGS.physicsGravity);
    expect(gravity.step).toBe('0.05');
    const advanced = document.createElement('div');
    advanced.innerHTML = renderToStaticMarkup(<AdvancedSection localSettings={DEFAULT_SETTINGS} onChange={vi.fn()} />);
    const sliders = advanced.querySelectorAll<HTMLInputElement>('input[type="range"]');
    expect(sliders[1].valueAsNumber).toBe(DEFAULT_SETTINGS.collisionRepulsion);
    expect(sliders[1].step).toBe('0.05');
  });
});