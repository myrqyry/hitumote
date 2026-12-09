import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { connectToKickChat } from '../services/kickService';
import type { AppSettings, EventTrigger } from '../types';

// Exercise the installed Chatbus transport, normalization, Noita adapter,
// command parser and clusterer. Only network I/O and provider discovery
// are controlled; no replacement connector or event parser.
vi.mock('../services/emoteService', async importOriginal => ({
  ...await importOriginal<typeof import('../services/emoteService')>(),
  fetchChannelEmotes: vi.fn(async () => ({})),
}));

class FixtureSocket {
  static instances: FixtureSocket[] = [];
  sent: string[] = [];
  closed = false;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  constructor(readonly url: string) { FixtureSocket.instances.push(this); }
  send(data: string) { this.sent.push(data); }
  close() { this.closed = true; }
  open() { this.onopen?.(new Event('open')); }
  receive(data: unknown) { this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(data) })); }
  lose() { this.onclose?.(new CloseEvent('close', {code: 1006})); }
}
const endpoint = 'wss://realtime.us-east-1.platform.kick.com/connection/websocket';
const channel = { id: 99, slug: 'channel', chatroom: {id: 42} };
const subscription: EventTrigger = {
  id: 'sub', enabled: true, type: 'subscription', action: {type: 'text', text: 'SUB'},
};
const gift: EventTrigger = {
  id: 'gift', enabled: true, type: 'gift_sub', action: {type: 'text', text: 'GIFT'},
};

describe('pinned Chatbus Kick transport integration', () => {
  let provider: 'centrifugo' | 'pusher';
  beforeEach(() => {
    vi.useFakeTimers();
    provider = 'centrifugo';
    FixtureSocket.instances = [];
    vi.spyOn(Math, 'random').mockReturnValue(.5);
    vi.stubGlobal('WebSocket', FixtureSocket);
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      let body;
      if (url === '/api/chatbus/status') return new Response('not available',{status:404});
      if (url === 'https://kick.com/api/v2/channels/channel') body = channel;
      else if (url === 'https://myrqyry.github.io/chatbus/kick-public-transport.json') body = {schema:1,provider:'pusher',appKey:'fixturekey',cluster:'us2',observedAt:new Date().toISOString()};
      else if (url === 'https://web.kick.com/api/v1/realtime/auth/connection') body = {data:{token:'fixture-token'}};
      else if (url.startsWith('https://web.kick.com/api/v1/realtime/')) {
        body = {data:{connections:[provider === 'centrifugo'
          ? {provider, credentials:{url:endpoint}}
          : {provider, credentials:{app_key:'fixturekey',cluster:'us2'}}]}};
      } else throw new Error('Unexpected network request: ' + url);
      return new Response(JSON.stringify(body), {status:200});
    }));
  });
  afterEach(() => {
    vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
  });
  function start() {
    const settings = { current: {...DEFAULT_SETTINGS, textCommandEnabled:true, eventTriggers:[subscription,gift]} as AppSettings };
    const emotes = vi.fn(), commands = vi.fn(), triggers = vi.fn(), connecting = vi.fn(), connected = vi.fn(), disconnected = vi.fn();
    const pending = connectToKickChat('channel', emotes, commands, triggers, settings, connecting, connected, disconnected);
    return { pending, emotes, commands, triggers, connecting, connected, disconnected, settings };
  }
  async function socket(index=0) {
    await vi.advanceTimersByTimeAsync(0);
    expect(FixtureSocket.instances.length).toBe(index+1);
    return FixtureSocket.instances[index]!;
  }
  function confirmCentrifugo(ws: FixtureSocket) {
    ws.open();
    const connect = JSON.parse(ws.sent[0]!);
    expect(connect.connect.token).toBe('fixture-token');
    ws.receive({id:connect.id,connect:{ping:25}});
    const subs = ws.sent.slice(1).map(s=>JSON.parse(s));
    expect(subs.map(s=>s.subscribe.channel)).toEqual(['channel_99','channel.99','chatroom_42','chatrooms.42','chatrooms.42.v2']);
    for (const sub of subs) ws.receive({id:sub.id,subscribe:{}});
  }
  it('negotiates Centrifugo, delivers real normalized chat, native emotes and triggers, then reconnects and closes', async () => {
    const app = start();
    const ws = await socket();
    expect(ws.url).toBe(endpoint);
    expect(app.connected).not.toHaveBeenCalled();
    confirmCentrifugo(ws);
    const cleanup = await app.pending;
    expect(app.connected).toHaveBeenCalledTimes(1);
    const publish = (event: string,data: unknown) => ws.receive({push:{channel:'chatrooms.42.v2',pub:{data:{event,data:JSON.stringify(data)}}}});
    publish('App\\Events\\ChatMessageEvent',{id:'m1',chatroom_id:42,content:'[emote:37226:KEKW]',created_at:'2026-11-17T20:00:00Z',sender:{id:7,username:'viewer'}});
    expect(app.emotes).toHaveBeenCalledTimes(1);
    publish('App\\Events\\ChatMessageEvent',{id:'m2',chatroom_id:42,content:'!text hi',created_at:'2026-11-17T20:00:00Z',sender:{id:7,username:'viewer'}});
    expect(app.commands).toHaveBeenCalledWith({text:'hi',style:'magnetic'});
    publish('App\\Events\\ChannelSubscriptionEvent',{user_ids:[7],channel_id:99});
    publish('App\\Events\\LuckyUsersWhoGotGiftSubscriptionsEvent',{user_ids:[7],channel_id:99});
    expect(app.triggers).toHaveBeenCalledWith(subscription);
    expect(app.triggers).toHaveBeenCalledWith(gift);
    expect(app.triggers).toHaveBeenCalledTimes(2);
    ws.lose();
    expect(app.connecting).toHaveBeenLastCalledWith(true);
    await vi.advanceTimersByTimeAsync(1000);
    const retry = await socket(1);
    confirmCentrifugo(retry);
    expect(app.connected).toHaveBeenCalledTimes(2);
    expect(app.disconnected).not.toHaveBeenCalled();
    await cleanup?.();
    expect(retry.closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('negotiates Pusher without an overlay app key and waits for all four confirmations', async () => {
    provider = 'pusher';
    const app = start();
    const ws = await socket();
    expect(ws.url).toContain('wss://ws-us2.pusher.com/app/fixturekey?');
    ws.open();
    ws.receive({event:'pusher:connection_established',data:'{}'});
    const topics = ['chatrooms.42.v2','chatroom_42','channel.99','channel_99'];
    expect(ws.sent.map(s=>JSON.parse(s).data.channel)).toEqual(topics);
    for (const topic of topics.slice(0,-1)) {
      ws.receive({event:'pusher_internal:subscription_succeeded',channel:topic});
      expect(app.connected).not.toHaveBeenCalled();
    }
    ws.receive({event:'pusher_internal:subscription_succeeded',channel:topics[3]});
    const cleanup = await app.pending;
    expect(app.connected).toHaveBeenCalledTimes(1);
    await cleanup?.();
    expect(ws.closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('uses the public descriptor and delivers native emotes on Pages without a relay or negotiation request', async () => {
    vi.stubEnv('MODE','pages');
    const app = start();
    const ws = await socket();
    expect(ws.url).toContain('wss://ws-us2.pusher.com/app/fixturekey?');
    ws.open();
    ws.receive({event:'pusher:connection_established',data:'{}'});
    for (const row of ws.sent.slice()) {
      ws.receive({event:'pusher_internal:subscription_succeeded',channel:JSON.parse(row).data.channel});
    }
    const cleanup = await app.pending;
    expect(app.connected).toHaveBeenCalledTimes(1);
    ws.receive({event:'App\\Events\\ChatMessageEvent',channel:'chatrooms.42.v2',data:JSON.stringify({
      id:'pages-message',chatroom_id:42,content:'[emote:37226:KEKW]',created_at:'2026-11-17T20:00:00Z',sender:{id:7,username:'viewer'},
    })});
    expect(app.emotes).toHaveBeenCalledTimes(1);
    const urls = vi.mocked(fetch).mock.calls.map(([url]) => String(url));
    expect(urls).toContain('https://myrqyry.github.io/chatbus/kick-public-transport.json');
    expect(urls.some(url => url.startsWith('/api/chatbus/') || url.startsWith('https://web.kick.com/api/v1/realtime/'))).toBe(false);
    await cleanup?.();
    expect(ws.closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

});
