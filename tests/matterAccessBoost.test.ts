import { describe, expect, it } from 'vitest';
import { getMatterBoost, getMatterPaletteSize } from '../services/chat/matterAccess';

const settings = {
  matterAccessEnabled: true,
  paletteSize: 42,
  strangerPaletteSize: 8,
  chatterPaletteSize: 16,
  regularPaletteSize: 32,
  supporterPaletteSize: 42,
  eventPaletteSize: 42,
  bitsBoostEnabled: true,
  bitsBoostThresholds: [
    { bits: 1, level: 1 as const },
    { bits: 50, level: 2 as const },
    { bits: 100, level: 3 as const },
    { bits: 500, level: 4 as const },
    { bits: 1000, level: 5 as const },
  ],
} as never;

describe('matter access boost helpers', () => {
  it('returns tier palette sizes', () => {
    expect(getMatterPaletteSize('stranger', settings as never)).toBe(8);
    expect(getMatterPaletteSize('supporter', settings as never)).toBe(42);
  });

  it.each([1, 50, 100, 500, 1000])('never penalizes sustain for %i bits', (bits) => {
    const boost = getMatterBoost({
      platform: 'twitch', channel: 'test', text: 'cheer',
      user: { login: 'a', displayName: 'A', badges: {} },
      emoteRanges: {}, bits, rawTags: {},
    }, settings);
    expect(boost?.reactionIntensity).toBeGreaterThanOrEqual(1);
  });

  it('returns bit boosts when thresholds are met', () => {
    const boost = getMatterBoost({
      platform: 'twitch',
      channel: 'test',
      text: 'cheer',
      user: { login: 'a', displayName: 'A', badges: {} },
      emoteRanges: {},
      bits: 100,
      rawTags: {},
    }, settings as never);

    expect(boost?.level).toBe(3);
    expect(boost?.particleMultiplier).toBeGreaterThan(1);
  });
});
