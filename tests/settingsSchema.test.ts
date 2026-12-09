import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { validateSettings } from '../utils/settingsSchema';

describe('validateSettings', () => {
  it('falls back to defaults for invalid input', () => {
    const invalidSettings = {
      ...DEFAULT_SETTINGS,
      textVolatileMaterial: 'not-a-material' as never,
    };
    const result = validateSettings(invalidSettings);

    // When validation fails, defaults are returned
    expect(result.textVolatileMaterial).toBe(DEFAULT_SETTINGS.textVolatileMaterial);
    expect(result.emoteHeight).toBe(DEFAULT_SETTINGS.emoteHeight);
  });

  it('recovers only invalid fields without resetting unrelated preferences', () => {
    const result = validateSettings({
      ...DEFAULT_SETTINGS, twitchChannel: 'custom-channel', emoteHeight: 48,
      customEmotes: [{ code: 'oversized', url: 'x'.repeat(20001) }],
      screenPixelScale: -1,
    });
    expect(result.twitchChannel).toBe('custom-channel');
    expect(result.emoteHeight).toBe(48);
    expect(result.screenPixelScale).toBe(DEFAULT_SETTINGS.screenPixelScale);
    expect(result.customEmotes).toEqual([]);
  });

  it('round-trips breakout actions and preserves valid list entries beside invalid ones', () => {
    const breakout = { id: 'game', enabled: true, type: 'command', action: { type: 'breakout' } };
    const text = { id: 'text', enabled: true, type: 'cheer', action: { type: 'text', text: 'HYPE' } };
    const emote = { code: 'hi', url: 'https://example.test/hi.png' };
    const result = validateSettings({
      ...DEFAULT_SETTINGS,
      eventTriggers: [breakout, { id: 'bad', action: { type: 'unknown' } }, text],
      customEmotes: [emote, { code: '', url: '' }],
      bitsBoostThresholds: [{ bits: 50, level: 2 }, { bits: -1, level: 7 }],
    });
    expect(result.eventTriggers).toEqual([breakout, text]);
    expect(result.customEmotes).toEqual([emote]);
    expect(result.bitsBoostThresholds).toEqual([{ bits: 50, level: 2 }]);
  });

  it('returns valid settings when input is correct', () => {
    const customSettings = {
      ...DEFAULT_SETTINGS,
      twitchChannel: 'custom-channel',
      emoteHeight: 48,
    };
    const result = validateSettings(customSettings);

    expect(result.twitchChannel).toBe('custom-channel');
    expect(result.emoteHeight).toBe(48);
  });

  it('uses schema defaults for empty input', () => {
    const result = validateSettings({});

    expect(result.emoteHeight).toBe(24);
    expect(result.screenPixelScale).toBe(4);
    expect(result.theme).toBe('rosy42');
    expect(result.bloomIntensity).toBe(0.3);
  });

  it('validates ambient emission control independently of bloom and reaction intensity', () => {
    expect(validateSettings({}).ambientEmissionLevel).toBe('low');
    expect(validateSettings({ ...DEFAULT_SETTINGS, ambientEmissionLevel: 'off' }).ambientEmissionLevel).toBe('off');
    expect(validateSettings({ ...DEFAULT_SETTINGS, ambientEmissionLevel: 'high' }).ambientEmissionLevel).toBe('high');
  });

  it('accepts a user-selected screen pixel scale', () => {
    const result = validateSettings({
      ...DEFAULT_SETTINGS,
      screenPixelScale: 2,
    });

    expect(result.screenPixelScale).toBe(2);
  });

  it('drops obsolete hidden settings instead of carrying dead behavior forward', () => {
    const result = validateSettings({
      ...DEFAULT_SETTINGS,
      destructDuration: 60_000,
      animationSamplingScale: 8,
      holidayHatsEnabled: true,
    });

    expect('destructDuration' in result).toBe(false);
    expect('animationSamplingScale' in result).toBe(false);
    expect('holidayHatsEnabled' in result).toBe(false);
  });
});
