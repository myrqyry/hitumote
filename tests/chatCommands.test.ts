import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import {
  createEmoteRefreshInterval,
  TEXT_COMMAND_STYLES,
  evaluateEventTriggers,
  parseTextCommand,
} from '../services/chat/commands';
import { CACHE_DURATION_MS } from '../services/emoteService';
import { createLogger } from '../utils/logger';
import type { AppSettings, EmoteSet, EventTrigger, NormalizedChatMessage } from '../types';

const fetchChannelEmotesMock = vi.hoisted(() => vi.fn(async () => ({})));

vi.mock('../services/emoteService', () => ({
  fetchChannelEmotes: fetchChannelEmotesMock,
  CACHE_DURATION_MS: 300000,
}));

describe('parseTextCommand', () => {
  it('exposes the accepted text command style tokens', () => {
    expect(TEXT_COMMAND_STYLES).toEqual(['magnetic', 'volatile']);
  });

  it('keeps all words when no style prefix is provided', () => {
    expect(parseTextCommand('!text hello world')).toEqual({
      text: 'hello world',
      style: 'magnetic',
    });
  });

  it('uses a recognized style prefix without including it in the text', () => {
    expect(parseTextCommand('!text volatile hello')).toEqual({
      text: 'hello',
      style: 'volatile',
    });
  });
});

describe('evaluateEventTriggers', () => {
  const cheerTrigger: EventTrigger = {
    id: 'cheer-trigger',
    enabled: true,
    type: 'cheer',
    minBits: 10,
    action: { type: 'explosion' },
  };

  const settings: AppSettings = {
    ...DEFAULT_SETTINGS,
    eventTriggers: [cheerTrigger],
  };

  const baseMessage: NormalizedChatMessage = {
    platform: 'twitch',
    channel: 'channel',
    text: 'hello',
    user: {
      login: 'viewer',
      displayName: 'viewer',
      badges: {},
    },
    emoteRanges: {},
    bits: 10,
    rawTags: {},
  };

  it('fires cheer triggers for Twitch messages with enough bits', () => {
    const onTriggerDetected = vi.fn();

    evaluateEventTriggers(baseMessage, settings, onTriggerDetected);

    expect(onTriggerDetected).toHaveBeenCalledWith(cheerTrigger);
  });

  it('does not fire cheer triggers for Kick messages', () => {
    const onTriggerDetected = vi.fn();

    evaluateEventTriggers(
      { ...baseMessage, platform: 'kick' },
      settings,
      onTriggerDetected
    );

    expect(onTriggerDetected).not.toHaveBeenCalled();
  });
});

describe('createEmoteRefreshInterval', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fetchChannelEmotesMock.mockClear();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  const nonEmptySet: EmoteSet = {
    'PogChamp': {
      code: 'PogChamp',
      id: 'emote-1',
      url: 'https://example.com/pogchamp.png',
      zeroWidth: false,
      provider: '7tv',
    },
  };

  it('calls onRefresh when the refresh returns a non-empty set', async () => {
    fetchChannelEmotesMock.mockResolvedValueOnce(nonEmptySet);
    const onRefresh = vi.fn();

    const stop = createEmoteRefreshInterval('channel', onRefresh, createLogger('test'));

    await vi.advanceTimersByTimeAsync(CACHE_DURATION_MS * 0.9);

    expect(fetchChannelEmotesMock).toHaveBeenCalledWith('channel', true);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(onRefresh).toHaveBeenCalledWith(nonEmptySet);

    stop();
  });

  it('keeps the last-known-good set when the refresh returns an empty set', async () => {
    fetchChannelEmotesMock.mockResolvedValueOnce({});
    const onRefresh = vi.fn();

    const stop = createEmoteRefreshInterval('channel', onRefresh, createLogger('test'));

    await vi.advanceTimersByTimeAsync(CACHE_DURATION_MS * 0.9);

    expect(fetchChannelEmotesMock).toHaveBeenCalledWith('channel', true);
    expect(onRefresh).not.toHaveBeenCalled();

    stop();
  });

  it('does not publish an in-flight refresh after cleanup', async () => {
    let resolveFetch!: (value: EmoteSet) => void;
    fetchChannelEmotesMock.mockImplementationOnce(() => new Promise<EmoteSet>(resolve => {
      resolveFetch = resolve;
    }));
    const onRefresh = vi.fn();
    const stop = createEmoteRefreshInterval('channel', onRefresh, createLogger('test'));

    await vi.advanceTimersByTimeAsync(CACHE_DURATION_MS * 0.9);
    expect(fetchChannelEmotesMock).toHaveBeenCalledTimes(1);
    stop();
    resolveFetch(nonEmptySet);
    await Promise.resolve();

    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('does not overlap refresh requests while a previous fetch is pending', async () => {
    let resolveFetch!: (value: EmoteSet) => void;
    fetchChannelEmotesMock.mockImplementationOnce(() => new Promise<EmoteSet>(resolve => {
      resolveFetch = resolve;
    }));
    const stop = createEmoteRefreshInterval('channel', vi.fn(), createLogger('test'));

    await vi.advanceTimersByTimeAsync(CACHE_DURATION_MS * 0.9 * 2);
    expect(fetchChannelEmotesMock).toHaveBeenCalledTimes(1);
    resolveFetch(nonEmptySet);
    await Promise.resolve();
    stop();
  });

  it('returns a cleanup function that clears the interval timer', () => {
    const clearSpy = vi.spyOn(window, 'clearInterval');

    const stop = createEmoteRefreshInterval('channel', vi.fn(), createLogger('test'));
    stop();

    expect(clearSpy).toHaveBeenCalled();

    clearSpy.mockRestore();
  });
});
