import type { EmoteSet, NormalizedChatMessage, ParsedMessageSegment, TwitchTags } from '../../types';
import { extractEmotesFromMessage } from '../emoteService';

/** Both platforms supply native emote ranges; these outrank text-code matches. */
export function extractNormalizedEmoteSegments(
  message: NormalizedChatMessage,
  availableEmotes: EmoteSet,
): ParsedMessageSegment[] {
  const tags: TwitchTags = {
    emotes: message.emoteRanges,
    bits: String(message.bits),
  };
  return extractEmotesFromMessage(message.text, tags, availableEmotes, message.platform);
}
