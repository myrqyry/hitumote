import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const fetchDetailed = vi.hoisted(() => vi.fn());
vi.mock('@myrqyry/chatbus', () => ({ fetchChannelEmotesDetailed: fetchDetailed }));
import { CACHE_DURATION_MS, fetchChannelEmotes } from '../services/emoteService';

const emote = { code: 'Test', id: 'test', url: 'https://example.com/test.webp', provider: '7tv', zeroWidth: false };
const payload = { emotes: { Test: emote } };

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  sessionStorage.setItem('avif_supported_v2', '0');
  sessionStorage.setItem('emotes_cache_cleaned', 'true');
  fetchDetailed.mockReset();
  fetchDetailed.mockResolvedValue(payload);
});
afterEach(() => vi.restoreAllMocks());

describe('emote cache failure recovery', () => {
  it('uses the newer memory entry when persistent writes fail', async () => {
    const channel = 'quota-memory';
    localStorage.setItem('emotes_v3_' + channel, JSON.stringify({ emotes: {}, timestamp: Date.now() }));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    const fresh = await fetchChannelEmotes(channel, true);
    expect(fresh.Test).toEqual(emote);
    expect(await fetchChannelEmotes(channel)).toEqual(fresh);
    expect(fetchDetailed).toHaveBeenCalledTimes(1);
  });

  it('prunes old channel cache entries on quota error and retries storage', async () => {
    const channel = 'quota-prune';
    const oldKey = 'emotes_v3_old';
    localStorage.setItem(oldKey, JSON.stringify({ emotes: {}, timestamp: Date.now() - CACHE_DURATION_MS * 2 }));
    localStorage.setItem('unrelated-settings', 'keep');
    const original = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === 'emotes_v3_' + channel && this.getItem(oldKey)) throw new DOMException('full', 'QuotaExceededError');
      original.call(this, key, value);
    });
    await fetchChannelEmotes(channel);
    expect(localStorage.getItem(oldKey)).toBeNull();
    expect(localStorage.getItem('unrelated-settings')).toBe('keep');
    expect(JSON.parse(localStorage.getItem('emotes_v3_' + channel)!).emotes.Test).toEqual(emote);
  });

  it('uses a stale persisted set on a failed first refresh after reload', async () => {
    const channel = 'offline-first';
    localStorage.setItem('emotes_v3_' + channel, JSON.stringify({ emotes: payload.emotes, timestamp: Date.now() - CACHE_DURATION_MS * 2 }));
    fetchDetailed.mockRejectedValue(new Error('offline'));
    expect(await fetchChannelEmotes(channel)).toEqual(payload.emotes);
    expect(fetchDetailed).toHaveBeenCalledTimes(1);
  });

  it('fetches fresh data after a corrupt cache entry', async () => {
    localStorage.setItem('emotes_v3_corrupt', '{');
    expect(await fetchChannelEmotes('corrupt')).toEqual(payload.emotes);
    expect(fetchDetailed).toHaveBeenCalledTimes(1);
  });
});
