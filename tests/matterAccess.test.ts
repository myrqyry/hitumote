import { describe, expect, it } from 'vitest';
import { classifyMatterAccessTier } from '../services/chat/matterAccess';

describe('classifyMatterAccessTier', () => {
  it.each([
    ['subscriber', 'subscriberFullMatterEnabled'],
    ['vip', 'vipFullMatterEnabled'],
    ['moderator', 'modFullMatterEnabled'],
  ] as const)('honors disabled %s matter access without suppressing bits tiers', (badge, setting) => {
    const message = {
      platform: 'twitch' as const, channel: 'test', text: 'hi',
      user: { login: 'a', displayName: 'A', badges: { [badge]: '1' } },
      emoteRanges: {}, bits: 0, rawTags: {},
    };
    expect(classifyMatterAccessTier(message, { [setting]: false })).toBe('stranger');
    expect(classifyMatterAccessTier({ ...message, bits: 100 }, { [setting]: false })).toBe('regular');
  });

  it('treats subscribers and mods as supporters', () => {
    expect(classifyMatterAccessTier({
      platform: 'twitch',
      channel: 'test',
      text: 'hi',
      user: { login: 'a', displayName: 'A', badges: { subscriber: '1' } },
      emoteRanges: {},
      bits: 0,
      rawTags: {},
    })).toBe('supporter');
  });

  it('uses bits for lower event tiers', () => {
    expect(classifyMatterAccessTier({
      platform: 'twitch',
      channel: 'test',
      text: 'hi',
      user: { login: 'a', displayName: 'A', badges: {} },
      emoteRanges: {},
      bits: 75,
      rawTags: {},
    })).toBe('chatter');
  });

  it('maps 500 bits to supporter and 1000 bits to event', () => {
    const baseMessage = {
      platform: 'twitch' as const,
      channel: 'test',
      text: 'hi',
      user: { login: 'a', displayName: 'A', badges: {} },
      emoteRanges: {},
      rawTags: {},
    };

    expect(classifyMatterAccessTier({ ...baseMessage, bits: 500 })).toBe('supporter');
    expect(classifyMatterAccessTier({ ...baseMessage, bits: 1000 })).toBe('event');
  });
});
