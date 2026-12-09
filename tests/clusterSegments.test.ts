import { describe, expect, it, vi } from 'vitest';
import { clusterSegments } from '../services/chat/clusterSegments';
import type { AppSettings, ParsedMessageSegment } from '../types';

const settingsRef = {
  current: {
    maxDuplicateEmotes: 2,
  },
} as { current: AppSettings };

describe('clusterSegments', () => {
  it('treats an orphan zero-width emote as a standalone base', () => {
    const segments: ParsedMessageSegment[] = [
      {
        text: 'ZW',
        isEmote: true,
        emote: {
          code: 'ZW',
          id: 'zw-1',
          url: 'https://example.com/zw.png',
          zeroWidth: true,
          provider: '7tv',
        },
      },
      {
        text: 'hello',
        isEmote: false,
      },
    ];

    const onEmotesDetected = vi.fn();

    clusterSegments(segments, settingsRef, onEmotesDetected);

    expect(onEmotesDetected).toHaveBeenCalledTimes(1);
    expect(onEmotesDetected).toHaveBeenCalledWith(
      expect.objectContaining({
        base: segments[0].emote,
        overlays: [],
      })
    );
  });
});
