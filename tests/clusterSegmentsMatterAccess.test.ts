import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import type { AppSettings, NormalizedChatMessage, ParsedMessageSegment } from '../types';

const classifyMatterAccessTierMock = vi.fn(() => 'supporter');

vi.mock('../services/chat/matterAccess', () => ({
  classifyMatterAccessTier: classifyMatterAccessTierMock,
}));

describe('clusterSegments matter access', () => {
  it('classifies matter access once per message instead of once per emitted cluster', async () => {
    const { clusterSegments } = await import('../services/chat/clusterSegments');
    const segments: ParsedMessageSegment[] = [
      {
        text: 'one',
        isEmote: true,
        emote: { code: 'one', id: 'one', url: 'https://example.com/one.png', zeroWidth: false, provider: '7tv' },
      },
      {
        text: 'two',
        isEmote: true,
        emote: { code: 'two', id: 'two', url: 'https://example.com/two.png', zeroWidth: false, provider: '7tv' },
      },
      {
        text: 'zw',
        isEmote: true,
        emote: { code: 'zw', id: 'zw', url: 'https://example.com/zw.png', zeroWidth: true, provider: '7tv' },
      },
    ];
    const source: Pick<NormalizedChatMessage, 'platform' | 'channel' | 'bits' | 'user'> = {
      platform: 'twitch',
      channel: '#channel',
      bits: 100,
      user: {
        id: 'user-id',
        login: 'user',
        displayName: 'User',
        badges: { subscriber: '1' },
      },
    };

    const onEmotesDetected = vi.fn();
    clusterSegments(segments, { current: DEFAULT_SETTINGS } as { current: AppSettings }, onEmotesDetected, undefined, source);

    expect(onEmotesDetected).toHaveBeenCalledTimes(2);
    expect(classifyMatterAccessTierMock).toHaveBeenCalledTimes(1);
    expect(classifyMatterAccessTierMock).toHaveBeenCalledWith(expect.anything(), DEFAULT_SETTINGS);
  });
});
