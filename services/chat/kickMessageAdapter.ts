import type { NormalizedChatMessage, EmoteSet } from '../../types';
import { parseEmoteRange } from './parsing';
import { sanitizeText } from '../../utils/sanitize';

interface KickSocketEnvelope {
  event?: string;
  data?: unknown;
}

interface KickChatSender {
  id?: number;
  username?: string;
  identity?: {
    color?: string;
    badges?: unknown;
  };
}

export interface KickChatPayload {
  id?: string;
  chatroom_id?: number;
  content?: string;
  sender?: KickChatSender;
  emote_ranges?: unknown;
  emoteRanges?: unknown;
  emotes?: unknown;
  message?: {
    emote_ranges?: unknown;
    emoteRanges?: unknown;
    emotes?: unknown;
  };
}

function parseEnvelope(raw: string): KickSocketEnvelope | null {
  try {
    return JSON.parse(raw) as KickSocketEnvelope;
  } catch {
    return null;
  }
}

function parsePayload(rawData: unknown): KickChatPayload | null {
  if (!rawData) {
    return null;
  }

  if (typeof rawData === 'string') {
    try {
      return JSON.parse(rawData) as KickChatPayload;
    } catch {
      return null;
    }
  }

  if (typeof rawData === 'object') {
    return rawData as KickChatPayload;
  }

  return null;
}

function normalizeBadges(rawBadges: unknown): Record<string, string> {
  if (!Array.isArray(rawBadges)) {
    return {};
  }

  return rawBadges.reduce<Record<string, string>>((acc, badge, index) => {
    if (!badge || typeof badge !== 'object') {
      return acc;
    }

    const candidate = badge as { type?: string; text?: string; count?: number };
    const key = candidate.type && candidate.type.length > 0 ? candidate.type : `badge_${index}`;
    const value = candidate.text
      ?? (typeof candidate.count === 'number' ? String(candidate.count) : '1');

    acc[key] = value;
    return acc;
  }, {});
}

function normalizeEmoteRangeMap(rawRanges: unknown): Record<string, string[]> {
  if (!rawRanges || typeof rawRanges !== 'object') {
    return {};
  }

  const result: Record<string, string[]> = {};

  if (Array.isArray(rawRanges)) {
    rawRanges.forEach((entry) => {
      if (!entry || typeof entry !== 'object') {
        return;
      }

      const candidate = entry as { id?: unknown; ranges?: unknown; range?: unknown };
      const id = typeof candidate.id === 'string' || typeof candidate.id === 'number' ? String(candidate.id) : '';
      if (!id) {
        return;
      }

      const ranges = Array.isArray(candidate.ranges)
        ? candidate.ranges
        : candidate.range !== undefined
          ? [candidate.range]
          : [];

      const normalizedRanges = ranges
        .map((range) => {
          if (typeof range === 'string') {
            return range;
          }

          if (range && typeof range === 'object') {
            const typedRange = range as { start?: unknown; end?: unknown };
            if ((typeof typedRange.start === 'string' || typeof typedRange.start === 'number')
              && (typeof typedRange.end === 'string' || typeof typedRange.end === 'number')) {
              return `${typedRange.start}-${typedRange.end}`;
            }
          }

          return null;
        })
        .filter((range): range is string => typeof range === 'string');

      if (normalizedRanges.length > 0) {
        result[id] = normalizedRanges;
      }
    });

    return result;
  }

  Object.entries(rawRanges as Record<string, unknown>).forEach(([id, ranges]) => {
    if (typeof id !== 'string' || id.length === 0) {
      return;
    }

    const normalizedRanges = Array.isArray(ranges)
      ? ranges.flatMap((range) => {
          if (typeof range === 'string') {
            return [range];
          }

          if (range && typeof range === 'object') {
            const typedRange = range as { start?: unknown; end?: unknown };
            if ((typeof typedRange.start === 'string' || typeof typedRange.start === 'number')
              && (typeof typedRange.end === 'string' || typeof typedRange.end === 'number')) {
              return [`${typedRange.start}-${typedRange.end}`];
            }
          }

          return [];
        })
      : typeof ranges === 'string'
        ? [ranges]
        : [];

    if (normalizedRanges.length > 0) {
      result[id] = normalizedRanges;
    }
  });

  return result;
}

function extractKickEmoteRanges(payload: KickChatPayload): Record<string, string[]> {
  const candidates = [
    payload.emote_ranges,
    payload.emoteRanges,
    payload.emotes,
    payload.message?.emote_ranges,
    payload.message?.emoteRanges,
    payload.message?.emotes,
  ];

  for (const candidate of candidates) {
    const normalized = normalizeEmoteRangeMap(candidate);
    if (Object.keys(normalized).length > 0) {
      return normalized;
    }
  }

  return {};
}

export function normalizeKickSocketMessage(
  channel: string,
  rawMessage: string
): NormalizedChatMessage | null {
  const envelope = parseEnvelope(rawMessage);
  if (!envelope || envelope.event !== 'App\\Events\\ChatMessageEvent') {
    return null;
  }

  const payload = parsePayload(envelope.data);
  if (!payload || typeof payload.content !== 'string' || payload.content.length === 0) {
    return null;
  }

  const login = payload.sender?.username && payload.sender.username.length > 0
    ? payload.sender.username
    : 'unknown';

  const emoteRanges = extractKickEmoteRanges(payload);

  return {
    platform: 'kick',
    channel,
    text: sanitizeText(payload.content),
    user: {
      id: payload.sender?.id ? String(payload.sender.id) : undefined,
      login,
      displayName: login,
      color: payload.sender?.identity?.color,
      badges: normalizeBadges(payload.sender?.identity?.badges),
    },
    emoteRanges,
    bits: 0,
    rawTags: {
      event: envelope.event,
      payload,
      emotes: emoteRanges,
    },
  };
}

export function extractKickNativeEmoteSet(payload: KickChatPayload, content: string): EmoteSet {
  const nativeEmotes: EmoteSet = {};
  const ranges = extractKickEmoteRanges(payload);
  for (const [id, rangeList] of Object.entries(ranges)) {
    for (const range of rangeList) {
      const parsed = parseEmoteRange(range);
      if (!parsed) continue;
      const code = content.slice(parsed.start, parsed.end + 1);
      if (code && !nativeEmotes[code]) {
        nativeEmotes[code] = {
          code,
          id,
          url: `https://files.kick.com/emotes/${id}/fullsize`,
          zeroWidth: false,
          provider: 'kick',
        };
      }
    }
  }
  return nativeEmotes;
}
