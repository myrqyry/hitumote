import { describe, expect, it } from 'vitest';
import { normalizeKickSocketMessage } from '../services/chat/kickMessageAdapter';

describe('normalizeKickSocketMessage', () => {
  it('normalizes chat message events', () => {
    const payload = {
      event: 'App\\Events\\ChatMessageEvent',
      data: JSON.stringify({
        id: 'msg_1',
        chatroom_id: 99,
        content: 'hello kick',
        emote_ranges: {
          '321': ['0-4'],
        },
        sender: {
          id: 42,
          username: 'viewer42',
          identity: {
            color: '#31d0aa',
            badges: [{ type: 'subscriber', text: '12' }],
          },
        },
      }),
      channel: 'chatrooms.99.v2',
    };

    const normalized = normalizeKickSocketMessage('mychannel', JSON.stringify(payload));

    expect(normalized).not.toBeNull();
    expect(normalized?.platform).toBe('kick');
    expect(normalized?.channel).toBe('mychannel');
    expect(normalized?.text).toBe('hello kick');
    expect(normalized?.user.id).toBe('42');
    expect(normalized?.user.login).toBe('viewer42');
    expect(normalized?.user.color).toBe('#31d0aa');
    expect(normalized?.user.badges).toEqual({ subscriber: '12' });
    expect(normalized?.emoteRanges).toEqual({ '321': ['0-4'] });
    expect(normalized?.rawTags.emotes).toEqual({ '321': ['0-4'] });
    expect(normalized?.bits).toBe(0);
  });

  it('returns null for non-chat events', () => {
    const payload = {
      event: 'pusher:connection_established',
      data: '{"socket_id":"123.456"}',
    };

    const normalized = normalizeKickSocketMessage('mychannel', JSON.stringify(payload));
    expect(normalized).toBeNull();
  });
});
