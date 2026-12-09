import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import type { AppSettings } from '../types';

const mocks = vi.hoisted(() => {
  return {
    clients: [] as MockClient[],
    fetchChannelEmotes: vi.fn<(
      channel: string,
      bypassCache?: boolean,
      signal?: AbortSignal,
    ) => Promise<Record<string, unknown>>>(async () => ({})),
    extractEmotesFromMessage: vi.fn(() => []),
    connectTwitchChat: vi.fn(),
    connectSevenTvLive: vi.fn(),
    resolveTwitchUserId: vi.fn(),
    eventSubClose: vi.fn(),
    sevenTvClose: vi.fn(),
  };
});

const connectMock = vi.fn(async () => undefined);

class MockClient {
  options: unknown;
  connect = connectMock;
  disconnect = vi.fn(async () => undefined);
  removeAllListeners = vi.fn();
  listeners = new Map<string, (...args: unknown[]) => void>();
  on = vi.fn((event: string, callback: (...args: unknown[]) => void) => {
    this.listeners.set(event, callback);
    // Keep the existing synchronous connection simulation.
    if (event === 'connected') callback();
  });

  constructor(options: unknown) {
    this.options = options;
  }
}


vi.mock('@myrqyry/chatbus', () => ({
  connectTwitchChat: mocks.connectTwitchChat,
  connectSevenTvLive: mocks.connectSevenTvLive,
  resolveTwitchUserId: mocks.resolveTwitchUserId,
}));

vi.mock('tmi.js', () => ({
  Client: vi.fn(function (this: unknown, options: unknown) {
    const client = new MockClient(options);
    mocks.clients.push(client);
    return client;
  }),
}));

vi.mock('../services/emoteService', () => ({
  extractEmotesFromMessage: mocks.extractEmotesFromMessage,
  fetchChannelEmotes: mocks.fetchChannelEmotes,
  CACHE_DURATION_MS: 300000,
  buildCustomEmoteSet: (customEmotes?: { code: string; url: string }[]) =>
    Object.fromEntries(
      (customEmotes ?? [])
        .filter((e) => e.code && e.url)
        .map((e) => [e.code, { code: e.code, id: `custom:${e.code}`, url: e.url, zeroWidth: false, provider: 'custom' }]),
    ),
}));

import { connectToChat } from '../services/twitchService';

describe('connectToChat', () => {
  const settingsRef = {
    current: {
      ...DEFAULT_SETTINGS,
      maxDuplicateEmotes: 3,
    } as AppSettings,
  };

  beforeEach(() => {
    mocks.clients.length = 0;
    mocks.fetchChannelEmotes.mockClear();
    mocks.extractEmotesFromMessage.mockClear();
    connectMock.mockClear();
    mocks.connectTwitchChat.mockReset();
    mocks.connectSevenTvLive.mockReset();
    mocks.resolveTwitchUserId.mockReset();
    mocks.eventSubClose.mockClear();
    mocks.sevenTvClose.mockClear();
    vi.stubEnv('VITE_TWITCH_ACCESS_TOKEN', '');
  });

  it('keeps connection cleanup scoped to the returned teardown function', async () => {
    const onEmotesDetected = vi.fn();

    const cleanupOne = await connectToChat('channel-one', onEmotesDetected, vi.fn(), vi.fn(), settingsRef);
    const cleanupTwo = await connectToChat('channel-two', onEmotesDetected, vi.fn(), vi.fn(), settingsRef);

    expect(mocks.fetchChannelEmotes).toHaveBeenCalledTimes(2);
    expect(mocks.clients).toHaveLength(2);
    expect(mocks.clients[0].disconnect).not.toHaveBeenCalled();
    expect(mocks.clients[1].disconnect).not.toHaveBeenCalled();

    await cleanupOne?.();
    await cleanupTwo?.();

    expect(mocks.clients[0].removeAllListeners).toHaveBeenCalledTimes(1);
    expect(mocks.clients[1].removeAllListeners).toHaveBeenCalledTimes(1);
    expect(mocks.clients[0].disconnect).toHaveBeenCalledTimes(1);
    expect(mocks.clients[1].disconnect).toHaveBeenCalledTimes(1);
  });

  it('uses Chatbus EventSub after 7TV entitlement readiness when a token is configured', async () => {
    vi.stubEnv('VITE_TWITCH_ACCESS_TOKEN', 'oauth:test-token');
    mocks.resolveTwitchUserId.mockResolvedValue('1234');
    mocks.connectSevenTvLive.mockResolvedValue({
      platform: 'twitch',
      platformUserId: '1234',
      emotes: () => ({}),
      candidates: () => [],
      entitlements: () => [],
      personalEmotes: () => ({ PERSONAL: { code: 'PERSONAL', id: 'p1', url: 'https://example.com/p.webp', zeroWidth: false, provider: '7tv' } }),
      personalCandidates: () => [],
      close: mocks.sevenTvClose,
    });
    mocks.connectTwitchChat.mockImplementation(async (options: { onStateChange?: (state: string) => void }) => {
      options.onStateChange?.('connected');
      return { close: mocks.eventSubClose };
    });

    const onConnected = vi.fn();
    const cleanup = await connectToChat('Streamer', vi.fn(), vi.fn(), vi.fn(), settingsRef, vi.fn(), onConnected);

    expect(mocks.resolveTwitchUserId).toHaveBeenCalledWith('streamer', undefined);
    expect(mocks.connectSevenTvLive).toHaveBeenCalledTimes(1);
    expect(mocks.connectTwitchChat).toHaveBeenCalledTimes(1);
    expect(mocks.connectSevenTvLive.mock.invocationCallOrder[0]).toBeLessThan(mocks.connectTwitchChat.mock.invocationCallOrder[0]);
    expect(mocks.clients).toHaveLength(0);
    expect(onConnected).toHaveBeenCalledTimes(1);

    await cleanup?.();
    expect(mocks.sevenTvClose).toHaveBeenCalledTimes(1);
    expect(mocks.eventSubClose).toHaveBeenCalledTimes(1);
  });

  it('routes genuine Chatbus gift and follow events to Noita physics triggers exactly once', async () => {
    vi.stubEnv('VITE_TWITCH_ACCESS_TOKEN', 'test-token');
    mocks.resolveTwitchUserId.mockResolvedValue(null);
    let onEvent: ((event: import('@myrqyry/chatbus').ChatEvent) => void) | undefined;
    mocks.connectTwitchChat.mockImplementation(async (options:{
      onEvent:(event: import('@myrqyry/chatbus').ChatEvent)=>void,
    })=>{
      onEvent=options.onEvent;
      return {close:mocks.eventSubClose};
    });
    const settings={current:{
      ...DEFAULT_SETTINGS,
      eventTriggers:[
        {id:'gift',enabled:true,type:'gift_sub' as const,action:{type:'explosion' as const}},
        {id:'follow',enabled:true,type:'follow' as const,action:{type:'text' as const,text:'welcome'}},
      ],
    }};
    const onTrigger=vi.fn();
    const onEmotes=vi.fn();
    const cleanup=await connectToChat('garden',onEmotes,vi.fn(),onTrigger,settings);
    const gift:import('@myrqyry/chatbus').ChatEvent={
      type:'gift-subscription',platform:'twitch',id:'g-1',timestamp:1000,channelName:'garden',
    };
    const follow:import('@myrqyry/chatbus').ChatEvent={
      type:'follow',platform:'twitch',id:'f-1',timestamp:1100,channelName:'garden',
    };
    onEvent?.(gift);onEvent?.(gift);onEvent?.(follow);
    expect(onTrigger.mock.calls.map(([rule])=>rule.id)).toEqual(['gift','follow']);
    expect(onEmotes).not.toHaveBeenCalled();
    await cleanup?.();
  });

  it('falls back to anonymous TMI when EventSub setup fails', async () => {
    vi.stubEnv('VITE_TWITCH_ACCESS_TOKEN', 'test-token');
    mocks.resolveTwitchUserId.mockResolvedValue(null);
    mocks.connectTwitchChat.mockRejectedValue(new Error('missing scope'));
    connectMock.mockResolvedValue(undefined);

    const cleanup = await connectToChat('Streamer', vi.fn(), vi.fn(), vi.fn(), settingsRef);

    expect(mocks.connectTwitchChat).toHaveBeenCalledTimes(1);
    expect(mocks.clients).toHaveLength(1);
    expect(mocks.clients[0].options).toEqual(expect.objectContaining({ channels: ['streamer'] }));

    await cleanup?.();
    expect(mocks.clients[0].disconnect).toHaveBeenCalledTimes(1);
  });

  it('updates EventSub emote candidates immediately when custom settings change', async () => {
    vi.stubEnv('VITE_TWITCH_ACCESS_TOKEN', 'test-token');
    mocks.resolveTwitchUserId.mockResolvedValue(null);
    mocks.fetchChannelEmotes.mockResolvedValueOnce({
      Same:{code:'Same',id:'base',url:'https://example.com/base.webp',provider:'7tv',zeroWidth:false},
    });
    let getEmotes:(()=>Record<string,{provider:string;url:string}>)|undefined;
    mocks.connectTwitchChat.mockImplementation(async (options:{
      getEmotes:()=>Record<string,{provider:string;url:string}>,
    })=>{
      getEmotes=options.getEmotes;
      return {close:mocks.eventSubClose};
    });
    const settings={current:{...DEFAULT_SETTINGS,customEmotes:[
      {code:'Mine',url:'https://example.com/mine.webp'},
      {code:'Same',url:'https://example.com/override.webp'},
    ]}};
    const cleanup=await connectToChat('garden',vi.fn(),vi.fn(),vi.fn(),settings);
    const initial=getEmotes?.();
    expect(initial?.Mine.provider).toBe('custom');
    expect(initial?.Same.url).toBe('https://example.com/override.webp');
    expect(getEmotes?.()).toBe(initial);
    settings.current.customEmotes=[{code:'Mine',url:'https://example.com/edited.webp'}];
    expect(getEmotes?.().Mine.url).toBe('https://example.com/edited.webp');
    expect(getEmotes?.().Same.provider).toBe('7tv');
    await cleanup?.();
  });

  it('updates TMI emote parsing on setting edits and reacts to gifted subscriptions', async () => {
    const settings={current:{...DEFAULT_SETTINGS,
      customEmotes:[{code:'Mine',url:'https://example.com/mine.webp'}],
      eventTriggers:[{id:'gift',type:'gift_sub' as const,enabled:true,action:{type:'explosion' as const}}],
    }};
    const onTrigger=vi.fn();
    const cleanup=await connectToChat('garden',vi.fn(),vi.fn(),onTrigger,settings);
    const listeners=mocks.clients[0].listeners;
    const emit=()=>listeners.get('message')?.('#garden',{username:'viewer'},'Mine',false);
    emit();
    const first=(mocks.extractEmotesFromMessage.mock.lastCall as unknown[])[2] as Record<string,{url:string}>;
    expect(first.Mine.url).toBe('https://example.com/mine.webp');
    settings.current.customEmotes[0]!.url='https://example.com/new.webp';
    emit();
    const next=(mocks.extractEmotesFromMessage.mock.lastCall as unknown[])[2] as Record<string,{url:string}>;
    expect(next.Mine.url).toBe('https://example.com/new.webp');
    listeners.get('subgift')?.('#garden','gifter',3,'viewer',{});
    expect(onTrigger.mock.calls.map(([t])=>t.id)).toEqual(['gift']);
    await cleanup?.();
  });

  it.each([
    ['EventSub', true],
    ['anonymous TMI', false],
  ])('preserves the original AbortError when the %s initial emote fetch aborts before cleanup exists',
    async (_path, withToken) => {
      vi.stubEnv('VITE_TWITCH_ACCESS_TOKEN', withToken ? 'test-token' : '');
      const abortController = new AbortController();
      const upstreamError = new DOMException('Original emote fetch aborted', 'AbortError');
      mocks.fetchChannelEmotes.mockImplementationOnce(async (_channel, _bypassCache, signal) => {
        expect(signal).toBe(abortController.signal);
        abortController.abort();
        throw upstreamError;
      });

      const pending = connectToChat(
        'streamer', vi.fn(), vi.fn(), vi.fn(), settingsRef,
        vi.fn(), vi.fn(), vi.fn(), abortController.signal,
      );
      await expect(pending).rejects.toBe(upstreamError);
      // A failed preliminary fetch never constructed a connector or cleanup owner.
      expect(mocks.connectTwitchChat).not.toHaveBeenCalled();
      expect(mocks.clients).toHaveLength(0);
    },
  );

  it('aborts a pending Twitch connection without surfacing an error', async () => {
    const abortController = new AbortController();

    mocks.clients.length = 0;
    mocks.fetchChannelEmotes.mockResolvedValueOnce({});
    connectMock.mockImplementation(() => new Promise<never>(() => {}));

    const connectPromise = connectToChat(
      'channel-one',
      vi.fn(),
      vi.fn(),
      vi.fn(),
      settingsRef,
      vi.fn(),
      vi.fn(),
      vi.fn(),
      abortController.signal,
    );

    abortController.abort();

    await expect(connectPromise).rejects.toMatchObject({ name: 'AbortError' });
  });
});
