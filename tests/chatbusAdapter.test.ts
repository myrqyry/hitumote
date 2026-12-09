import { describe, expect, it } from 'vitest';
import type { ChatEvent, ChatMessage, Emote } from '@myrqyry/chatbus';
import { adaptChatbusEvent, withLocalKickEmotes } from '../services/chat/chatbusAdapter';

const emote = (code: string, zeroWidth = false): Emote => ({
  code,
  id: `id-${code}`,
  url: `https://example.com/${code}.webp`,
  zeroWidth,
  provider: '7tv',
  ...(zeroWidth ? { modifier: 'overlay' as const } : {}),
});

const message = (fragments: ChatMessage['fragments']): ChatMessage => ({
  id: 'msg-1',
  platform: 'twitch',
  channelName: 'streamer',
  user: {
    platform: 'twitch',
    id: '42',
    username: 'viewer',
    displayName: 'Viewer',
    badgeRefs: [{ id: 'subscriber', provider: 'twitch', version: '12' }],
  },
  text: 'BASE OVERLAY hello',
  fragments,
  timestamp: 1,
});
describe('chatbusAdapter', () => {
  it('flattens normalized base + zero-width overlays for Noita clustering', () => {
    const base = emote('BASE');
    const overlay = emote('OVERLAY', true);
    const event: ChatEvent = {
      type: 'message',
      platform: 'twitch',
      timestamp: 1,
      message: message([
        { type: 'emote', text: 'BASE', emote: base, overlays: [overlay], modifiers: [] },
        { type: 'text', text: ' hello' },
      ]),
    };

    const adapted = adaptChatbusEvent(event);

    expect(adapted?.segments).toHaveLength(3);
    expect(adapted?.segments[0]).toMatchObject({ text: 'BASE', isEmote: true, emote: { id: 'id-BASE', zeroWidth: false } });
    expect(adapted?.segments[1]).toMatchObject({ text: 'OVERLAY', isEmote: true, emote: { id: 'id-OVERLAY', zeroWidth: true } });
    expect(adapted?.segments[2]).toMatchObject({ text: ' hello', isEmote: false });
    expect(adapted?.normalized.user.badges).toEqual({ subscriber: '12' });
    expect(adapted?.normalized.user.id).toBe('42');
  });

  it('does not spawn hidden FFZ modifiers or treat cosmetic badges as subscription roles', () => {
    const base = emote('BASE');
    const hidden: Emote = {
      code: 'MASK', id: 'ffz-mask', url: 'https://example.com/mask.webp',
      zeroWidth: false, modifier: 'hidden', provider: 'ffz',
    };
    const styled = message([
      { type: 'emote', text: 'BASE', emote: base, overlays: [], modifiers: [hidden] },
      { type: 'text', text: ' ' },
      { type: 'modifier', text: 'MASK', emote: hidden },
    ]);
    styled.user.badgeRefs = [
      { id: 'subscriber', provider: 'twitch', version: '12' },
      { id: 'subscriber', provider: '7tv', version: 'vip-cosmetic' },
      { id: 'supporter', provider: 'bttv', version: '9' },
    ];
    const adapted = adaptChatbusEvent({ type: 'message', platform: 'twitch', timestamp: 1, message: styled });
    expect(adapted?.segments).toEqual([
      expect.objectContaining({ isEmote: true, emote: expect.objectContaining({ code: 'BASE' }) }),
      { text: ' ', isEmote: false },
    ]);
    expect(adapted?.normalized.user.badges).toEqual({ subscriber: '12' });
  });

  it('does not treat a subscription notice with a message as a viewer chat command or particle payload', () => {
    const event: ChatEvent = {
      type: 'subscription',
      platform: 'twitch',
      timestamp: 1,
      user: { platform: 'twitch', id: '42', username: 'viewer' },
      message: {
        ...message([{ type: 'text', text: '!explode' }]),
        text: '!explode',
      },
      data: { kind: 'chat-notification', noticeType: 'resub' },
    };

    expect(adaptChatbusEvent(event)).toBeNull();
  });

  it('carries Chatbus cheer bits and cheermotes into Noita source metadata', () => {
    const cheer: Emote = {
      code: 'Cheer250',
      id: 'cheer-250',
      url: 'https://example.com/cheer.gif',
      zeroWidth: false,
      provider: 'twitch-cheer',
    };
    const event: ChatEvent = {
      type: 'cheer',
      platform: 'twitch',
      timestamp: 1,
      data: { bits: 250 },
      message: message([
        { type: 'cheermote', text: 'Cheer250', bits: 250, prefix: 'Cheer', tier: 100, emote: cheer },
      ]),
    };

    const adapted = adaptChatbusEvent(event);

    expect(adapted?.normalized.bits).toBe(250);
    expect(adapted?.segments[0]).toMatchObject({
      isEmote: true,
      emote: { provider: 'twitch-cheer', id: 'cheer-250' },
    });
  });

  it('reapplies local relay emotes while preserving native marker identity and normalized metadata', () => {
    const original: ChatEvent = {
      type:'message', platform:'kick', timestamp:1,
      message:{...message([]),platform:'kick',user:{platform:'kick',username:'viewer'},
        text:'KEKW ZW LOCAL',raw:{content:'[emote:37226:KEKW] ZW LOCAL'},replyToMessageId:'parent'},
    };
    const catalog={KEKW:emote('KEKW'),ZW:emote('ZW',true),LOCAL:{...emote('LOCAL'),provider:'custom' as const}};
    const updated=withLocalKickEmotes(original,catalog);
    expect(updated.message?.fragments).toEqual([
      expect.objectContaining({type:'emote',emote:expect.objectContaining({provider:'kick',id:'37226'}),overlays:[catalog.ZW]}),
      {type:'text',text:' '},
      expect.objectContaining({type:'emote',emote:catalog.LOCAL}),
    ]);
    expect(updated.message?.replyToMessageId).toBe('parent');
    expect(original.message?.fragments).toEqual([]);
    const mismatch={...original,message:{...original.message!,raw:{content:'not the normalized message'}}};
    expect(withLocalKickEmotes(mismatch,catalog)).toBe(mismatch);
  });

});
