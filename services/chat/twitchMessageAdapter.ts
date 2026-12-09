import type { NormalizedChatMessage, TwitchTags } from '../../types';
import { sanitizeText } from '../../utils/sanitize';

function normalizeChannelName(channel: string): string {
  return channel.startsWith('#') ? channel.slice(1) : channel;
}

function normalizeBadges(rawBadges: TwitchTags['badges']): Record<string, string> {
  if (!rawBadges || typeof rawBadges !== 'object') {
    return {};
  }

  return Object.entries(rawBadges).reduce<Record<string, string>>((acc, [badge, version]) => {
    if (typeof version === 'string') {
      acc[badge] = version;
    }
    return acc;
  }, {});
}

function normalizeBits(bits: TwitchTags['bits']): number {
  if (!bits) {
    return 0;
  }

  const parsed = Number.parseInt(bits, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function normalizeTwitchMessage(
  channel: string,
  tags: TwitchTags,
  message: string
): NormalizedChatMessage {
  const login = typeof tags.username === 'string' && tags.username.length > 0
    ? tags.username
    : 'unknown';

  const displayNameTag = tags['display-name'];
  const displayName = typeof displayNameTag === 'string' && displayNameTag.length > 0
    ? displayNameTag
    : login;

  return {
    platform: 'twitch',
    channel: normalizeChannelName(channel),
    text: sanitizeText(message),
    user: {
      login,
      displayName,
      color: typeof tags.color === 'string' ? tags.color : undefined,
      badges: normalizeBadges(tags.badges),
    },
    emoteRanges: tags.emotes ?? {},
    bits: normalizeBits(tags.bits),
    rawTags: {
      ...tags,
      bits: String(normalizeBits(tags.bits)),
      emotes: tags.emotes ?? {},
    },
  };
}
