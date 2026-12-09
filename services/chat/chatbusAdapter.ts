import { parseKickMessageContent, parseMessageFragments, type EmoteSet } from '@myrqyry/chatbus';
import type { ChatEvent, ChatFragment, ChatMessage, Emote as ChatbusEmote } from '@myrqyry/chatbus';
import type { Emote, NormalizedChatMessage, ParsedMessageSegment } from '../../types';

const SUPPORTED_PROVIDERS = new Set<Emote['provider']>([
  'twitch', 'twitch-cheer', 'kick', '7tv', 'bttv', 'ffz', 'custom',
]);

export function toNoitaEmote(emote: ChatbusEmote): Emote | null {
  // Hidden FFZ modifiers are behavior markers, not visible particle assets.
  if (emote.modifier === 'hidden' || !SUPPORTED_PROVIDERS.has(emote.provider as Emote['provider'])) return null;
  return {
    code: emote.code,
    id: emote.id,
    url: emote.url,
    ...(emote.altUrls?.length ? { altUrls: emote.altUrls } : {}),
    zeroWidth: emote.zeroWidth || emote.modifier === 'overlay',
    provider: emote.provider as Emote['provider'],
  };
}

function badgeMap(message: ChatMessage): Record<string, string> {
  const badges: Record<string, string> = {};
  for (const ref of message.user.badgeRefs ?? []) {
    // Matter-access tiers use platform roles, never decorative 7TV/BTTV badge IDs.
    if (ref.provider !== message.platform) continue;
    badges[ref.id] = ref.version ?? ref.info ?? '1';
  }
  for (const role of message.user.roles ?? []) {
    badges[role] ??= '1';
  }
  return badges;
}
function bitsFromEvent(event: ChatEvent): number {
  if (event.type !== 'cheer' || !event.data || typeof event.data !== 'object') return 0;
  const bits = (event.data as { bits?: unknown }).bits;
  return typeof bits === 'number' && Number.isFinite(bits) ? bits : 0;
}

export function toNoitaMessage(event: ChatEvent): NormalizedChatMessage | null {
  // Social notifications can carry a message, but are not ordinary chat commands.
  if (event.type !== 'message' && event.type !== 'cheer') return null;
  const message = event.message;
  if (!message || (message.platform !== 'twitch' && message.platform !== 'kick')) return null;
  const bits = bitsFromEvent(event);
  return {
    platform: message.platform,
    channel: message.channelName ?? event.channelName ?? '',
    text: message.text,
    user: {
      id: message.user.id,
      login: message.user.username,
      displayName: message.user.displayName ?? message.user.username,
      color: message.user.color,
      badges: badgeMap(message),
    },
    emoteRanges: {},
    bits,
    rawTags: { chatbusEvent: event },
  };
}

function pushEmoteSegment(segments: ParsedMessageSegment[], emote: ChatbusEmote, text: string): void {
  const adapted = toNoitaEmote(emote);
  if (adapted) segments.push({ text, isEmote: true, emote: adapted });
  else segments.push({ text, isEmote: false });
}
function appendFragment(segments: ParsedMessageSegment[], fragment: ChatFragment): void {
  if (fragment.type === 'emote') {
    pushEmoteSegment(segments, fragment.emote, fragment.text);
    for (const overlay of fragment.overlays) pushEmoteSegment(segments, overlay, overlay.code);
    return;
  }
  if (fragment.type === 'cheermote' && fragment.emote) {
    pushEmoteSegment(segments, fragment.emote, fragment.text);
    return;
  }
  if (fragment.type === 'modifier') {
    // Chatbus uses this for orphan hidden modifiers; nothing should spawn.
    return;
  }
  segments.push({ text: fragment.text, isEmote: false });
}

export function toNoitaSegments(message: ChatMessage): ParsedMessageSegment[] {
  const segments: ParsedMessageSegment[] = [];
  for (const fragment of message.fragments) appendFragment(segments, fragment);
  return segments;
}

export function adaptChatbusEvent(event: ChatEvent): {
  normalized: NormalizedChatMessage;
  segments: ParsedMessageSegment[];
} | null {
  const normalized = toNoitaMessage(event);
  // toNoitaMessage is not a TS type predicate: narrow optional event.message here.
  if (!normalized || !event.message) return null;
  return { normalized, segments: toNoitaSegments(event.message) };
}


/** Reapply the overlay's live emote catalog to a relay message. Chatbus
 * still owns native marker parsing and fragment precedence. Keep the
 * normalized event intact if its raw source is absent or inconsistent. */
export function withLocalKickEmotes(event: ChatEvent, emotes: EmoteSet): ChatEvent {
  if (event.platform !== 'kick' || event.type !== 'message' || event.message?.platform !== 'kick') return event;
  const raw = event.message.raw;
  if (!raw || typeof raw !== 'object' || !('content' in raw) || typeof raw.content !== 'string') return event;
  const parsed = parseKickMessageContent(raw.content);
  if (parsed.text !== event.message.text) return event;
  return { ...event, message: { ...event.message, fragments: parseMessageFragments(parsed.text, {
    nativeEmotes: parsed.nativeEmotes, emotes,
  }) } };
}
