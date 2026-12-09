import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { enforceCoreSettings } from '../utils/enforcedSettings';

describe('enforceCoreSettings', () => {
  it('keeps the accurate material mapper on after its UI toggle is removed', () => {
    const result = enforceCoreSettings({
      ...DEFAULT_SETTINGS,
      advancedMaterialDetection: false,
    });

    expect(result.advancedMaterialDetection).toBe(true);
  });

  it('keeps removed presentation experiments at their canonical values', () => {
    const result = enforceCoreSettings({
      ...DEFAULT_SETTINGS,
      previewMode: true,
      particleShape: 'circle',
    });

    expect(result.previewMode).toBe(false);
    expect(result.particleShape).toBe('square');
  });

  it('falls back to defaults when input fails validation', () => {
    // @ts-expect-error: intentionally invalid input
    const out = enforceCoreSettings({ twitchChannel: 42, enableTwitch: 'yes' });
    expect(out.advancedMaterialDetection).toBe(true);
    expect(typeof out.maxParticles).toBe('number');
  });

  it('returns defaults instead of propagating Array(1) into maxParticles', () => {
    // @ts-expect-error: corrupted localStorage shape
    const out = enforceCoreSettings({ ...DEFAULT_SETTINGS, maxParticles: [15000] });
    expect(typeof out.maxParticles).toBe('number');
    expect(out.maxParticles).toBe(DEFAULT_SETTINGS.maxParticles);
  });
});
