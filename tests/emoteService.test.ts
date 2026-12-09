import { describe, expect, it, vi, beforeEach } from 'vitest';
import { buildCustomEmoteSet, extractEmotesFromMessage, fetchChannelEmotes } from '../services/emoteService';
import { EmoteSet, TwitchTags } from '../types';

describe('extractEmotesFromMessage', () => {
  it('parses twitch emotes from tmi ranges in-order', () => {
    const message = 'Kappa hello Kappa';
    const tags: TwitchTags = {
      emotes: {
        '25': ['0-4', '12-16']
      }
    };

    const segments = extractEmotesFromMessage(message, tags, {});

    expect(segments).toHaveLength(3);
    expect(segments[0]).toMatchObject({ text: 'Kappa', isEmote: true });
    expect(segments[1]).toMatchObject({ text: 'hello', isEmote: false });
    expect(segments[2]).toMatchObject({ text: 'Kappa', isEmote: true });
    expect(segments[0].emote?.id).toBe('25');
    expect(segments[2].emote?.id).toBe('25');
  });

  it('parses twitch emotes with leading and repeated whitespace', () => {
    const message = '  Kappa   hello  Kappa  ';
    const tags: TwitchTags = {
      emotes: {
        '25': ['2-6', '17-21']
      }
    };

    const segments = extractEmotesFromMessage(message, tags, {});

    expect(segments).toHaveLength(3);
    expect(segments[0]).toMatchObject({ text: 'Kappa', isEmote: true });
    expect(segments[1]).toMatchObject({ text: 'hello', isEmote: false });
    expect(segments[2]).toMatchObject({ text: 'Kappa', isEmote: true });
  });

  it('supports third-party emotes when twitch tags are missing', () => {
    const thirdParty: EmoteSet = {
      OMEGALUL: {
        code: 'OMEGALUL',
        id: 'foo',
        url: 'https://cdn.7tv.app/emote/foo/1x.avif',
        zeroWidth: false,
        provider: '7tv'
      }
    };

    const segments = extractEmotesFromMessage('hello OMEGALUL', undefined, thirdParty);

    expect(segments).toHaveLength(2);
    expect(segments[1]).toMatchObject({ text: 'OMEGALUL', isEmote: true });
    expect(segments[1].emote?.provider).toBe('7tv');
    // URL format is preserved regardless of extension
    expect(segments[1].emote?.url).toContain('/1x.avif');
  });

  it('ignores malformed twitch ranges without crashing', () => {
    const message = 'Kappa';
    const tags: TwitchTags = {
      emotes: {
        '25': ['oops']
      }
    };

    const segments = extractEmotesFromMessage(message, tags, {});

    expect(segments).toHaveLength(1);
    expect(segments[0]).toMatchObject({ text: 'Kappa', isEmote: false });
  });

  it('parses cheermotes when bits metadata is present', () => {
    const message = 'Cheer100 hello';
    const tags: TwitchTags = {
      bits: '100',
    };

    const segments = extractEmotesFromMessage(message, tags, {});

    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({ text: 'Cheer100', isEmote: true });
    expect(segments[0].emote?.provider).toBe('twitch-cheer');
    expect(segments[0].emote?.url).toContain('/cheer/dark/animated/100/1.gif');
  });

  it('does not parse cheermotes without bits metadata', () => {
    const segments = extractEmotesFromMessage('Cheer100 hello', undefined, {});

    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({ text: 'Cheer100', isEmote: false });
  });
});

describe('fetchChannelEmotes', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('merges 7TV/BTTV/FFZ and keeps deterministic provider priority', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);

      if (url.includes('/1x.avif') && init?.method === 'HEAD') {
        return new Response(null, { status: 200 });
      }

      if (url.includes('api.ivr.fi')) {
        return new Response(JSON.stringify([{ id: '12345' }]), { status: 200 });
      }

      if (url.includes('7tv.io/v3/users/twitch/testchannel')) {
        return new Response(JSON.stringify({ emote_set: { id: 'set-1' } }), { status: 200 });
      }

      if (url.includes('7tv.io/v3/emote-sets/set-1')) {
        return new Response(JSON.stringify({
          emotes: [
            {
              id: '7tv-id',
              name: 'OMEGALUL',
              data: {
                flags: 0,
                host: { url: '//cdn.7tv.app/emote/7tv-id', files: [{ name: '1x.webp', width: 32, height: 32 }] },
              },
            },
          ],
        }), { status: 200 });
      }

      if (url.includes('api.betterttv.net/3/cached/users/twitch/12345')) {
        return new Response(JSON.stringify({
          channelEmotes: [{ id: 'bttv-id', code: 'OMEGALUL' }],
          sharedEmotes: [{ id: 'bttv-unique', code: 'FeelsGoodMan' }],
        }), { status: 200 });
      }

      if (url.includes('api.frankerfacez.com/v1/room/testchannel')) {
        return new Response(JSON.stringify({
          sets: {
            '1': {
              emoticons: [
                { id: 777, name: 'OMEGALUL', urls: { '1': '//cdn.frankerfacez.com/emote/777/1' } },
                { id: 778, name: 'Pog', urls: { '1': '//cdn.frankerfacez.com/emote/778/1' } },
              ],
            },
          },
        }), { status: 200 });
      }

      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);

    const emotes = await fetchChannelEmotes('testchannel');

    expect(emotes.OMEGALUL).toBeDefined();
    expect(emotes.OMEGALUL.provider).toBe('7tv');
    expect(emotes.FeelsGoodMan.provider).toBe('bttv');
    expect(emotes.Pog.provider).toBe('ffz');
  });

  it('prefers the resolved Twitch user ID for 7TV lookups to avoid username 404 noise', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);

      if (url.includes('api.ivr.fi')) {
        return new Response(JSON.stringify([{ id: '71092938' }]), { status: 200 });
      }

      if (url.includes('7tv.io/v3/users/twitch/71092938')) {
        return new Response(JSON.stringify({ emote_set: { id: 'set-7tv' } }), { status: 200 });
      }

      if (url.includes('7tv.io/v3/emote-sets/set-7tv')) {
        return new Response(JSON.stringify({ emotes: [] }), { status: 200 });
      }

      if (url.includes('api.betterttv.net/3/cached/users/twitch/71092938')) {
        return new Response(JSON.stringify({ channelEmotes: [], sharedEmotes: [] }), { status: 200 });
      }

      if (url.includes('api.frankerfacez.com/v1/room/xqc')) {
        return new Response(JSON.stringify({ sets: {} }), { status: 200 });
      }

      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);

    await fetchChannelEmotes('xqc');

    const calledUrls = fetchMock.mock.calls.map((call) => String((call as unknown as [unknown])[0] ?? ''));
    expect(calledUrls).toContain('https://7tv.io/v3/users/twitch/71092938');
    expect(calledUrls).not.toContain('https://7tv.io/v3/users/twitch/xqc');
  });

  it('bypasses the cache when a forced refresh is requested', async () => {
    localStorage.setItem('emotes_v1_testchannel', JSON.stringify({
      emotes: {
        Cached: {
          code: 'Cached',
          id: 'cached',
          url: 'https://example.com/cached.png',
          zeroWidth: false,
          provider: '7tv',
        },
      },
      timestamp: Date.now(),
    }));

    const fetchMock = vi.fn<typeof fetch>(async () => new Response('{}', { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);

    await fetchChannelEmotes('testchannel', true);

    expect(fetchMock).toHaveBeenCalled();
    const calledUrls = fetchMock.mock.calls.map((call) => String((call as unknown as [unknown])[0] ?? ''));
    expect(calledUrls).toContain('https://api.ivr.fi/v2/twitch/user?login=testchannel');
  });

  it('deduplicates concurrent requests for the same channel', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('{}', { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);

    const [r1, r2, r3] = await Promise.all([
      fetchChannelEmotes('dedup-channel'),
      fetchChannelEmotes('dedup-channel'),
      fetchChannelEmotes('dedup-channel'),
    ]);

    expect(r1).toBe(r2);
    expect(r2).toBe(r3);
    const ivrCalls = fetchMock.mock.calls.filter((call) => String((call as unknown as [unknown])[0] ?? '').includes('api.ivr.fi'));
    expect(ivrCalls.length).toBe(1);
  });

  it('does not reject a deduped consumer when the first caller aborts', async () => {
    let resolveIvr: (response: Response) => void = () => {};
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('api.ivr.fi')) {
        return new Promise<Response>((resolve, reject) => {
          if (init?.signal?.aborted) {
            reject(new DOMException('Aborted', 'AbortError'));
            return;
          }
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
          resolveIvr = resolve;
        });
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const firstSignal = new AbortController();
    const secondSignal = new AbortController();

    const firstPromise = fetchChannelEmotes('abort-first-channel', false, firstSignal.signal);
    const secondPromise = fetchChannelEmotes('abort-first-channel', false, secondSignal.signal);

    firstSignal.abort();
    const firstResult = await firstPromise.then(
      () => 'resolved',
      (error: Error) => `rejected:${error.name}`
    );
    expect(firstResult).toBe('rejected:AbortError');

    let secondSettled = false;
    secondPromise.then(
      () => {
        secondSettled = true;
      },
      () => {
        secondSettled = true;
      }
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(secondSettled).toBe(false);

    resolveIvr(new Response('{}', { status: 404 }));

    const secondResult = await secondPromise;
    expect(secondResult).toEqual({});
    const ivrCalls = fetchMock.mock.calls.filter((call) => String((call as unknown as [unknown])[0] ?? '').includes('api.ivr.fi'));
    expect(ivrCalls.length).toBe(1);
  });

  it('keeps the dedup entry alive across a first consumer abort while the shared request is in flight', async () => {
    let resolveIvr: (response: Response) => void = () => {};
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('api.ivr.fi')) {
        return new Promise<Response>((resolve, reject) => {
          if (init?.signal?.aborted) {
            reject(new DOMException('Aborted', 'AbortError'));
            return;
          }
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
          resolveIvr = resolve;
        });
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const firstSignal = new AbortController();
    const secondSignal = new AbortController();
    const thirdSignal = new AbortController();

    const firstPromise = fetchChannelEmotes('abort-dedup-channel', false, firstSignal.signal);
    const secondPromise = fetchChannelEmotes('abort-dedup-channel', false, secondSignal.signal);

    firstSignal.abort();
    const firstResult = await firstPromise.then(
      () => 'resolved',
      (error: Error) => `rejected:${error.name}`
    );
    expect(firstResult).toBe('rejected:AbortError');

    let secondSettled = false;
    secondPromise.then(
      () => {
        secondSettled = true;
      },
      () => {
        secondSettled = true;
      }
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(secondSettled).toBe(false);

    const thirdPromise = fetchChannelEmotes('abort-dedup-channel', false, thirdSignal.signal);

    let thirdSettled = false;
    thirdPromise.then(
      () => {
        thirdSettled = true;
      },
      () => {
        thirdSettled = true;
      }
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(thirdSettled).toBe(false);

    const ivrCallsBeforeResolve = fetchMock.mock.calls.filter((call) => String((call as unknown as [unknown])[0] ?? '').includes('api.ivr.fi'));
    expect(ivrCallsBeforeResolve.length).toBe(1);

    resolveIvr(new Response('{}', { status: 404 }));

    const [secondResult, thirdResult] = await Promise.all([secondPromise, thirdPromise]);
    expect(secondResult).toBe(thirdResult);
    const ivrCalls = fetchMock.mock.calls.filter((call) => String((call as unknown as [unknown])[0] ?? '').includes('api.ivr.fi'));
    expect(ivrCalls.length).toBe(1);
  });

  it('does not abort the shared request when a second consumer aborts', async () => {
    let resolveIvr: (response: Response) => void = () => {};
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('api.ivr.fi')) {
        return new Promise<Response>((resolve, reject) => {
          if (init?.signal?.aborted) {
            reject(new DOMException('Aborted', 'AbortError'));
            return;
          }
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
          resolveIvr = resolve;
        });
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const firstSignal = new AbortController();
    const secondSignal = new AbortController();

    const firstPromise = fetchChannelEmotes('abort-second-channel', false, firstSignal.signal);
    const secondPromise = fetchChannelEmotes('abort-second-channel', false, secondSignal.signal);

    secondSignal.abort();
    let secondResult: string | null = null;
    secondPromise.then(
      () => {
        secondResult = 'resolved';
      },
      (error: Error) => {
        secondResult = `rejected:${error.name}`;
      }
    );
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(secondResult).toBe('rejected:AbortError');

    let firstSettled = false;
    firstPromise.then(
      () => {
        firstSettled = true;
      },
      () => {
        firstSettled = true;
      }
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(firstSettled).toBe(false);

    resolveIvr(new Response('{}', { status: 404 }));

    const firstResult = await firstPromise;
    expect(firstResult).toEqual({});
    const ivrCalls = fetchMock.mock.calls.filter((call) => String((call as unknown as [unknown])[0] ?? '').includes('api.ivr.fi'));
    expect(ivrCalls.length).toBe(1);
  });

  it('returns the same resolved set to deduped consumers with signals and fetches once', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('{}', { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);

    const firstSignal = new AbortController();
    const secondSignal = new AbortController();

    const [r1, r2] = await Promise.all([
      fetchChannelEmotes('shared-result-channel', false, firstSignal.signal),
      fetchChannelEmotes('shared-result-channel', false, secondSignal.signal),
    ]);

    expect(r1).toBe(r2);
    const ivrCalls = fetchMock.mock.calls.filter((call) => String((call as unknown as [unknown])[0] ?? '').includes('api.ivr.fi'));
    expect(ivrCalls.length).toBe(1);
  });

  it('attaches an AbortController signal to provider fetches', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('{}', { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);

    await fetchChannelEmotes('signal-channel');

    const ivrCall = fetchMock.mock.calls.find((call) => String((call as unknown as [unknown])[0] ?? '').includes('api.ivr.fi'));
    expect(ivrCall).toBeDefined();
    const init = ivrCall?.[1] as RequestInit | undefined;
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('round-trips 7TV altUrls through the localStorage cache', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);

      if (url.includes('api.ivr.fi')) {
        return new Response(JSON.stringify([{ id: '12345' }]), { status: 200 });
      }

      if (url.includes('7tv.io/v3/users/twitch/altchannel')) {
        return new Response(JSON.stringify({ emote_set: { id: 'set-alt' } }), { status: 200 });
      }

      if (url.includes('7tv.io/v3/emote-sets/set-alt')) {
        return new Response(JSON.stringify({
          emotes: [
            {
              id: '7tv-alt-id',
              name: 'ALTUL',
              data: {
                flags: 0,
                host: {
                  url: '//cdn.7tv.app/emote/7tv-alt-id',
                  files: [
                    { name: '1x.webp', format: 'WEBP', width: 32, height: 32 },
                    { name: '2x.webp', format: 'WEBP', width: 64, height: 64 },
                    { name: '3x.webp', format: 'WEBP', width: 96, height: 96 },
                    { name: '4x.webp', format: 'WEBP', width: 128, height: 128 },
                    { name: '1x.png', format: 'PNG', width: 32, height: 32 },
                  ],
                },
              },
            },
          ],
        }), { status: 200 });
      }

      if (url.includes('api.betterttv.net')) {
        return new Response(JSON.stringify({ channelEmotes: [], sharedEmotes: [] }), { status: 200 });
      }

      if (url.includes('api.frankerfacez.com')) {
        return new Response(JSON.stringify({ sets: {} }), { status: 200 });
      }

      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);

    const first = await fetchChannelEmotes('altchannel');
    expect(first.ALTUL).toBeDefined();
    expect(first.ALTUL.altUrls?.length).toBeGreaterThan(0);

    const raw = localStorage.getItem('emotes_v3_altchannel');
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw ?? '{}');
    expect(parsed.emotes.ALTUL.altUrls).toEqual(first.ALTUL.altUrls);

    const second = await fetchChannelEmotes('altchannel');
    expect(second.ALTUL).toBeDefined();
    expect(second.ALTUL.altUrls).toEqual(first.ALTUL.altUrls);
    expect(second.ALTUL.altUrls?.length).toBeGreaterThan(0);

    const ivrCalls = fetchMock.mock.calls.filter((call) => String((call as unknown as [unknown])[0] ?? '').includes('api.ivr.fi'));
    expect(ivrCalls.length).toBe(1);
  });

  it('keeps altUrls undefined for emotes without fallback files through cache round-trip', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);

      if (url.includes('api.ivr.fi')) {
        return new Response(JSON.stringify([{ id: '12345' }]), { status: 200 });
      }

      if (url.includes('7tv.io/v3/users/twitch/plainchannel')) {
        return new Response(JSON.stringify({ emote_set: { id: 'set-plain' } }), { status: 200 });
      }

      if (url.includes('7tv.io/v3/emote-sets/set-plain')) {
        return new Response(JSON.stringify({
          emotes: [
            {
              id: '7tv-plain-id',
              name: 'PLAIN',
              data: {
                flags: 0,
                host: { url: '//cdn.7tv.app/emote/7tv-plain-id', files: [{ name: '1x.webp', width: 32, height: 32 }] },
              },
            },
          ],
        }), { status: 200 });
      }

      if (url.includes('api.betterttv.net')) {
        return new Response(JSON.stringify({ channelEmotes: [], sharedEmotes: [] }), { status: 200 });
      }

      if (url.includes('api.frankerfacez.com')) {
        return new Response(JSON.stringify({ sets: {} }), { status: 200 });
      }

      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);

    const first = await fetchChannelEmotes('plainchannel');
    expect(first.PLAIN).toBeDefined();
    expect(first.PLAIN.altUrls).toBeUndefined();

    const second = await fetchChannelEmotes('plainchannel');
    expect(second.PLAIN).toBeDefined();
    expect(second.PLAIN.altUrls).toBeUndefined();
  });

  it('ignores legacy v2 cache entries after the version bump', async () => {
    localStorage.setItem('emotes_v2_legacychannel', JSON.stringify({
      emotes: {
        Stale: {
          code: 'Stale',
          id: 'stale',
          url: 'https://example.com/stale.png',
          zeroWidth: false,
          provider: '7tv',
          altUrls: ['https://example.com/stale-1x.webp'],
        },
      },
      timestamp: Date.now(),
    }));

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);

      if (url.includes('api.ivr.fi')) {
        return new Response(JSON.stringify([{ id: '999' }]), { status: 200 });
      }

      if (url.includes('7tv.io/v3/users/twitch/legacychannel')) {
        return new Response(JSON.stringify({ emote_set: { id: 'set-legacy' } }), { status: 200 });
      }

      if (url.includes('7tv.io/v3/emote-sets/set-legacy')) {
        return new Response(JSON.stringify({ emotes: [] }), { status: 200 });
      }

      if (url.includes('api.betterttv.net')) {
        return new Response(JSON.stringify({ channelEmotes: [], sharedEmotes: [] }), { status: 200 });
      }

      if (url.includes('api.frankerfacez.com')) {
        return new Response(JSON.stringify({ sets: {} }), { status: 200 });
      }

      return new Response('{}', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);

    const emotes = await fetchChannelEmotes('legacychannel');
    expect(emotes.Stale).toBeUndefined();

    const ivrCalls = fetchMock.mock.calls.filter((call) => String((call as unknown as [unknown])[0] ?? '').includes('api.ivr.fi'));
    expect(ivrCalls.length).toBe(1);
  });
});

describe('custom emote set', () => {
  it('builds a custom emote set with provider priority', () => {
    const set = buildCustomEmoteSet([
      { code: 'noita_doge', url: 'https://example.com/doge.png' },
      { code: 'bad bare url', url: 'not-a-url' },
      { code: '', url: 'https://example.com/empty.png' },
      { code: 'data_emote', url: 'data:image/png;base64,iVBORw0KGgo=' },
    ]);

    expect(Object.keys(set)).toEqual(['noita_doge', 'data_emote']);
    expect(set.noita_doge).toMatchObject({
      code: 'noita_doge',
      id: 'custom:noita_doge',
      url: 'https://example.com/doge.png',
      zeroWidth: false,
      provider: 'custom',
    });
    expect(set.data_emote.provider).toBe('custom');
    expect(set.data_emote.id).toBe('custom:data_emote');
  });

  it('returns an empty set for falsy input', () => {
    expect(buildCustomEmoteSet(undefined)).toEqual({});
    expect(buildCustomEmoteSet([])).toEqual({});
  });

});
