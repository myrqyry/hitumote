import type { MutableRefObject } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import type { AppSettings, EventTrigger } from '../types';

const mocks = vi.hoisted(() => ({
  connectKickChat: vi.fn(),
  connectBrowser: vi.fn(),
  connectChatbusRelay: vi.fn(),
  getLocalChatbusRelayStatus: vi.fn(),
  fetchChannelEmotes: vi.fn(async () => ({})),
  stopRefresh: vi.fn(),
  clusterSegments: vi.fn(),
  parseTextCommand: vi.fn(() => null),
}));

vi.mock('@myrqyry/chatbus', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@myrqyry/chatbus')>()),
  connectKickChat: mocks.connectKickChat,
}));
vi.mock('@myrqyry/chatbus/browser', () => ({createBrowserChatSource: () => ({connect: mocks.connectBrowser})}));
vi.mock('@myrqyry/chatbus/relay', () => ({connectChatbusRelay: mocks.connectChatbusRelay, getLocalChatbusRelayStatus: mocks.getLocalChatbusRelayStatus}));
vi.mock('../services/emoteService', () => ({
  fetchChannelEmotes: mocks.fetchChannelEmotes,
  buildCustomEmoteSet: vi.fn(() => ({})),
}));
vi.mock('../services/chat/commands', () => ({
  createEmoteRefreshInterval: vi.fn(() => mocks.stopRefresh),
  parseTextCommand: mocks.parseTextCommand,
  evaluateEventTriggers: vi.fn(),
}));
vi.mock('../services/chat/clusterSegments', () => ({
  clusterSegments: mocks.clusterSegments,
}));

const settingsRef = { current: DEFAULT_SETTINGS } as MutableRefObject<AppSettings>;

describe('Kick through Chatbus', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.connectKickChat.mockReset();
    mocks.connectBrowser.mockReset();
    mocks.getLocalChatbusRelayStatus.mockClear();
    mocks.getLocalChatbusRelayStatus.mockResolvedValue({available:false,protocol:1,platforms:[]});
    mocks.fetchChannelEmotes.mockClear();
    mocks.stopRefresh.mockClear();
    mocks.clusterSegments.mockClear();
    mocks.connectKickChat.mockImplementation(async () => ({
      channel: { channelName: 'channel', channelId: '456', chatroomId: 123 },
      close: vi.fn(),
    }));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('uses Chatbus transport instead of requiring a Kick Pusher key', async () => {
    const onConnected = vi.fn();
    const { connectToKickChat } = await import('../services/kickService');
    const pending = connectToKickChat(' CHANNEL ', vi.fn(), vi.fn(), vi.fn(), settingsRef, vi.fn(), onConnected);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.connectKickChat).toHaveBeenCalledTimes(1);
    const options = mocks.connectKickChat.mock.calls[0][0];
    expect(options.channel).toBe('channel');
    expect(options.socket?.appKey).toBeUndefined();
    expect(options.socket?.realtimeBaseUrl).toBeUndefined();

    options.onStateChange('connected');
    const cleanup = await pending;
    expect(onConnected).toHaveBeenCalledTimes(1);
    await cleanup?.();
  });

  it('preserves realtime emote events and channel-level trigger callbacks', async () => {
    const subscription: EventTrigger = {
      id: 'sub', enabled: true, type: 'subscription', action: { type: 'text', text: 'sub' },
    };
    const gift: EventTrigger = {
      id: 'gift', enabled: true, type: 'gift_sub', action: { type: 'text', text: 'gift' },
    };
    const local = { current: { ...DEFAULT_SETTINGS, eventTriggers: [subscription, gift] } } as MutableRefObject<AppSettings>;
    const onEmotes = vi.fn();
    const onTriggers = vi.fn();
    const { connectToKickChat } = await import('../services/kickService');
    const pending = connectToKickChat('channel', onEmotes, vi.fn(), onTriggers, local);
    await vi.advanceTimersByTimeAsync(0);
    const options = mocks.connectKickChat.mock.calls[0][0];
    options.onStateChange('connected');
    const cleanup = await pending;

    options.onEvent({ platform: 'kick', type: 'subscription', data: { kind: 'channel-subscription' } });
    options.onEvent({ platform: 'kick', type: 'gift-subscription', data: { kind: 'lucky-gift-subscriptions' } });
    expect(onTriggers).toHaveBeenCalledWith(subscription);
    expect(onTriggers).toHaveBeenCalledWith(gift);
    expect(onTriggers).toHaveBeenCalledTimes(2);
    options.onEvent({
      id: 'msg1', platform: 'kick', type: 'message',
      message: {
        id: 'msg1', platform: 'kick', channelName: 'channel',
        user: { platform: 'kick', username: 'viewer' }, timestamp: 1,
        text: 'hello', fragments: [{ type: 'text', text: 'hello' }],
      },
    });
    expect(mocks.clusterSegments).toHaveBeenCalledTimes(1);
    await cleanup?.();
  });

  it('keeps reconnect state and cleans up the Chatbus connection and refresh', async () => {
    const onReconnecting = vi.fn();
    const onDisconnected = vi.fn();
    const close = vi.fn();
    mocks.connectKickChat.mockResolvedValueOnce({ channel: { channelName: 'channel', chatroomId: 123 }, close });
    const { connectToKickChat } = await import('../services/kickService');
    const pending = connectToKickChat('channel', vi.fn(), vi.fn(), vi.fn(), settingsRef,
      onReconnecting, vi.fn(), onDisconnected);
    await vi.advanceTimersByTimeAsync(0);
    const options = mocks.connectKickChat.mock.calls[0][0];
    options.onStateChange('connected');
    const cleanup = await pending;
    options.onStateChange('reconnecting');
    expect(onReconnecting).toHaveBeenLastCalledWith(true);
    options.onStateChange('connected');
    expect(onReconnecting).toHaveBeenLastCalledWith(false);
    await cleanup?.();
    expect(close).toHaveBeenCalledTimes(1);
    expect(mocks.stopRefresh).toHaveBeenCalledTimes(1);
    expect(onDisconnected).not.toHaveBeenCalled();
  });

  it('rejects a connection that never becomes ready instead of leaving UI connecting forever', async () => {
    const close = vi.fn();
    mocks.connectKickChat.mockResolvedValueOnce({ channel: { channelName: 'channel', chatroomId: 123 }, close });
    const { connectToKickChat } = await import('../services/kickService');
    const pending = connectToKickChat('channel', vi.fn(), vi.fn(), vi.fn(), settingsRef);
    const rejection = expect(pending).rejects.toThrow('Kick connection timed out');
    await vi.advanceTimersByTimeAsync(16000);
    await rejection;
    expect(close).toHaveBeenCalledTimes(1);
    expect(mocks.stopRefresh).toHaveBeenCalledTimes(1);
  });

  it('times out during channel resolution and disposes a late connection', async () => {
    let finish!: (value: unknown) => void;
    const close = vi.fn(), connected = vi.fn();
    mocks.connectKickChat.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const { connectToKickChat } = await import('../services/kickService');
    const pending = connectToKickChat('channel', vi.fn(), vi.fn(), vi.fn(), settingsRef, vi.fn(), connected);
    const outcome = pending.catch(error => error);
    await vi.advanceTimersByTimeAsync(15000);
    const marker = Symbol('still waiting');
    expect(await Promise.race([outcome, Promise.resolve(marker)])).toMatchObject({ message: 'Kick connection timed out' });
    const options = mocks.connectKickChat.mock.calls[0][0];
    expect(options.signal.aborted).toBe(true);
    options.onStateChange('connected');
    finish({ channel: { channelName: 'channel', chatroomId: 123 }, close });
    await vi.advanceTimersByTimeAsync(0);
    expect(close).toHaveBeenCalledTimes(1);
    expect(connected).not.toHaveBeenCalled();
    expect(mocks.stopRefresh).toHaveBeenCalledTimes(1);
  });

  it('aborts promptly even if the dependency returns its handle late', async () => {
    let finish!: (value: unknown) => void;
    const close = vi.fn(), connected = vi.fn();
    const abort = new AbortController();
    mocks.connectKickChat.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const { connectToKickChat } = await import('../services/kickService');
    const pending = connectToKickChat('channel', vi.fn(), vi.fn(), vi.fn(), settingsRef, vi.fn(), connected, vi.fn(), abort.signal);
    const outcome = pending.catch(error => error);
    await vi.advanceTimersByTimeAsync(0);
    abort.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(await Promise.race([outcome, Promise.resolve(null)])).toMatchObject({ name: 'AbortError' });
    finish({ channel: { channelName: 'channel', chatroomId: 123 }, close });
    await vi.advanceTimersByTimeAsync(0);
    expect(close).toHaveBeenCalledTimes(1);
    expect(connected).not.toHaveBeenCalled();
  });

  it('stops refresh and suppresses stale events after terminal disconnection', async () => {
    const disconnected = vi.fn(), reconnecting = vi.fn(), close = vi.fn(), connected = vi.fn();
    mocks.connectKickChat.mockResolvedValueOnce({ channel: { channelName: 'channel', chatroomId: 123 }, close });
    const { connectToKickChat } = await import('../services/kickService');
    const pending = connectToKickChat('channel', vi.fn(), vi.fn(), vi.fn(), settingsRef, reconnecting, connected, disconnected);
    await vi.advanceTimersByTimeAsync(0);
    const options = mocks.connectKickChat.mock.calls[0][0];
    options.onStateChange('connected');
    const cleanup = await pending;
    options.onStateChange('disconnected');
    options.onStateChange('connected');
    await cleanup?.();
    expect(disconnected).toHaveBeenCalledTimes(1);
    expect(connected).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(mocks.stopRefresh).toHaveBeenCalledTimes(1);
  });


  it('connects native chat while third-party emote discovery is pending', async () => {
    let finish!: (value: Record<string, unknown>) => void;
    mocks.fetchChannelEmotes.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const { connectToKickChat } = await import('../services/kickService');
    const pending = connectToKickChat('channel', vi.fn(), vi.fn(), vi.fn(), settingsRef);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.connectKickChat).toHaveBeenCalledTimes(1);
    const options = mocks.connectKickChat.mock.calls[0][0];
    options.onStateChange('connected');
    const cleanup = await pending;
    await cleanup?.();
    finish({ late: { code: 'late', url: 'https://example.org/late.png' } });
    await vi.advanceTimersByTimeAsync(0);
    expect(options.getEmotes()).not.toHaveProperty('late');
  });


  it('prefers the advertised same-origin Chatbus relay, never silently falls back to guest chat', async () => {
    mocks.getLocalChatbusRelayStatus.mockResolvedValueOnce({available:true,protocol:1,platforms:['kick']});
    const close=vi.fn(), connected=vi.fn(), disconnected=vi.fn();
    mocks.connectChatbusRelay.mockReset().mockResolvedValue({close});
    const {connectToKickChat}=await import('../services/kickService');
    const pending=connectToKickChat('CHANNEL',vi.fn(),vi.fn(),vi.fn(),settingsRef,vi.fn(),connected,disconnected);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.connectKickChat).not.toHaveBeenCalled();
    expect(mocks.connectChatbusRelay).toHaveBeenCalledTimes(1);
    const options=mocks.connectChatbusRelay.mock.calls[0][0];
    expect(options).toMatchObject({platform:'kick',target:'channel',endpoint:'/api/chatbus/live'});
    expect(connected).not.toHaveBeenCalled();
    options.onStateChange('connected');
    const cleanup=await pending;
    expect(connected).toHaveBeenCalledTimes(1);
    options.onStateChange('disconnected');
    expect(disconnected).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    await cleanup?.();
    expect(close).toHaveBeenCalledTimes(1);
    expect(mocks.connectKickChat).not.toHaveBeenCalled();
  });

  it('uses browser-public Kick transport on Pages without probing the relay', async () => {
    vi.stubEnv('MODE','pages');
    const close = vi.fn(), connected = vi.fn();
    mocks.connectBrowser.mockReturnValue({close});
    const { connectToKickChat } = await import('../services/kickService');
    const pending = connectToKickChat(' CHANNEL ', vi.fn(), vi.fn(), vi.fn(), settingsRef, vi.fn(), connected);
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.getLocalChatbusRelayStatus).not.toHaveBeenCalled();
    expect(mocks.connectKickChat).not.toHaveBeenCalled();
    expect(mocks.connectBrowser).toHaveBeenCalledTimes(1);
    const options = mocks.connectBrowser.mock.calls[0][0];
    expect(options).toMatchObject({platform:'kick',channel:'channel'});
    options.onStateChange('connected');
    const cleanup = await pending;
    expect(connected).toHaveBeenCalledTimes(1);
    await cleanup?.();
    expect(close).toHaveBeenCalledTimes(1);
  });

});
