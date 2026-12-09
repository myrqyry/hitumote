import { describe, expect, it } from 'vitest';
import { normalizeTwitchMessage } from '../services/chat/twitchMessageAdapter';
import type { TwitchTags } from '../types';

describe('normalizeTwitchMessage', () => {
  it('maps twitch payload to normalized shape', () => {
    const tags: TwitchTags = {
      username: 'myrqyry',
      'display-name': 'MyrQyry',
      color: '#00FF00',
      bits: '250',
      emotes: { '25': ['0-4'] },
      badges: { subscriber: '12' },
    };

    const normalized = normalizeTwitchMessage('#noita', tags, 'Kappa');

    expect(normalized.platform).toBe('twitch');
    expect(normalized.channel).toBe('noita');
    expect(normalized.text).toBe('Kappa');
    expect(normalized.user.login).toBe('myrqyry');
    expect(normalized.user.displayName).toBe('MyrQyry');
    expect(normalized.user.badges).toEqual({ subscriber: '12' });
    expect(normalized.bits).toBe(250);
    expect(normalized.emoteRanges).toEqual({ '25': ['0-4'] });
    expect(normalized.rawTags.bits).toBe('250');
  });

  it('falls back safely when optional tags are missing', () => {
    const tags: TwitchTags = {};
    const normalized = normalizeTwitchMessage('plainchannel', tags, 'hello');

    expect(normalized.channel).toBe('plainchannel');
    expect(normalized.user.login).toBe('unknown');
    expect(normalized.user.displayName).toBe('unknown');
    expect(normalized.user.badges).toEqual({});
    expect(normalized.bits).toBe(0);
    expect(normalized.emoteRanges).toEqual({});
    expect(normalized.rawTags.bits).toBe('0');
  });
});
