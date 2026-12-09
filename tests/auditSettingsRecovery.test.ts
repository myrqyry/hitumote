import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { enforceCoreSettings } from '../utils/enforcedSettings';
import { parseMaterialCustomizationState } from '../utils/materialCustomization';
import { useSettingsStore } from '../stores/settingsStore';
import { SETTINGS_KEY } from '../utils/settingsPersistence';

afterEach(() => {
  vi.useRealTimers();
  localStorage.removeItem(SETTINGS_KEY);
});

describe('audit settings recovery', () => {
  it('retains unrelated settings when a custom emote is invalid', () => {
    const settings = enforceCoreSettings({
      ...DEFAULT_SETTINGS,
      twitchChannel: 'retained-channel',
      emoteHeight: 48,
      customEmotes: [{ code: 'bad', url: 'x'.repeat(20001) }],
    });
    expect(settings.twitchChannel).toBe('retained-channel');
    expect(settings.emoteHeight).toBe(48);
    expect(settings.customEmotes).toEqual([]);
  });

  it('discards imported executable fields and invalid reaction data while retaining valid overrides', () => {
    const parsed = parseMaterialCustomizationState(JSON.stringify({
      reactions: [
        { source: 'water', target: 'lava', reaction: { elem1: 'rock', func: 'not a function' } },
        { source: 'wood', target: 'water', reaction: { chance: 2 } },
        { source: 'sand', target: 'water', reaction: { tempMin: 'bad' } },
      ],
    }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.state.reactions).toEqual([
      { source: 'water', target: 'lava', reaction: { elem1: 'rock' } },
    ]);
  });

  it.each(['pagehide', 'beforeunload'])('flushes the latest pending settings on %s', (event) => {
    vi.useFakeTimers();
    useSettingsStore.getState().setSettings({ ...DEFAULT_SETTINGS, twitchChannel: 'first' });
    useSettingsStore.getState().setSettings({ ...DEFAULT_SETTINGS, twitchChannel: 'latest' });
    window.dispatchEvent(new Event(event));
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}').twitchChannel).toBe('latest');
    localStorage.removeItem(SETTINGS_KEY);
    vi.runAllTimers();
    expect(localStorage.getItem(SETTINGS_KEY)).toBeNull();
  });
});
