import type { MutableRefObject } from 'react';
import type { AppSettings, Emote, ParsedMessageSegment, QueuedEmoteCluster, NormalizedChatMessage } from '../../types';
import { classifyMatterAccessTier } from './matterAccess';

const generateId = () => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).substring(2, 11);
};

/**
 * Clusters parsed message segments into base emotes with their zero-width overlays.
 * 
 * Logic: An emote is a base if it's NOT Zero-Width.
 * If a ZW emote is encountered, it attaches to the most recent Base.
 * Orphan ZW emotes become their own base so they are not dropped entirely.
 * Text segments break the ZW chain (7TV behavior: ZW emotes only modify directly preceding emote).
 * 
 * Also enforces maxDuplicateEmotes per message.
 */
const MAX_OVERLAYS_PER_CLUSTER = 8;

export function clusterSegments(
  segments: ParsedMessageSegment[],
  settingsRef: MutableRefObject<AppSettings>,
  onEmotesDetected: (cluster: QueuedEmoteCluster) => void,
  log?: { debug?: (message: string, ...args: unknown[]) => void },
  source?: Pick<NormalizedChatMessage, 'platform' | 'channel' | 'bits' | 'user'>
): void {
  const emoteCounts: Record<string, number> = {};
  const sourceAccessTier = source ? classifyMatterAccessTier({
    platform: source.platform,
    channel: source.channel,
    text: '',
    user: source.user,
    emoteRanges: {},
    bits: source.bits,
    rawTags: {},
  }, settingsRef.current) : undefined;

  const resolvedSource = source ? {
    platform: source.platform,
    channel: source.channel,
    login: source.user.login,
    displayName: source.user.displayName,
    userId: source.user.id,
    badges: source.user.badges,
    bits: source.bits,
    accessTier: sourceAccessTier!,
  } : undefined;

  let currentBase: ParsedMessageSegment | null = null;
  let pendingOverlays: ParsedMessageSegment[] = [];

  const flush = () => {
    if (!currentBase && pendingOverlays.length === 0) {
      return;
    }

    if (currentBase?.emote) {
      onEmotesDetected({
        id: generateId(),
        base: currentBase.emote,
        overlays: pendingOverlays.reduce<Emote[]>((acc, segment) => {
          if (segment.emote) acc.push(segment.emote);
          return acc;
        }, []),
        source: resolvedSource,
      });
    }

    currentBase = null;
    pendingOverlays = [];
  };

  segments.forEach((segment) => {
    if (!segment.isEmote || !segment.emote) {
      // Text breaks the ZW chain
      flush();
      return;
    }

    const emoteId = segment.emote.provider === 'twitch-cheer'
      ? segment.emote.id.replace(/-\d+$/, '')
      : segment.emote.id;
    // Provider IDs have independent namespaces. Coincident numeric IDs from
    // Kick/Twitch/7TV/BTTV/FFZ must not consume one another's per-message cap.
    const countKey = JSON.stringify([segment.emote.provider, emoteId]);
    emoteCounts[countKey] = (emoteCounts[countKey] || 0) + 1;

    if (emoteCounts[countKey] > settingsRef.current.maxDuplicateEmotes) {
      flush();
      return;
    }

    if (segment.emote.zeroWidth) {
      if (currentBase?.emote && !currentBase.emote.zeroWidth) {
        if (pendingOverlays.length < MAX_OVERLAYS_PER_CLUSTER) {
          pendingOverlays.push(segment);
          log?.debug?.(`Attached zero-width emote "${segment.emote.code}" as overlay to base emote "${currentBase.emote?.code}"`);
        } else {
          log?.debug?.(`Max overlays reached for base emote "${currentBase.emote?.code}", skipping "${segment.emote.code}"`);
        }
      } else {
        flush();
        onEmotesDetected({
          id: generateId(),
          base: segment.emote,
          overlays: [],
          source: resolvedSource,
        });
        log?.debug?.(`Zero-width emote "${segment.emote.code}" has no non-ZW base — emitting standalone.`);
      }
      return;
    }

    // It's a normal emote. Flush previous and start new.
    flush();
    currentBase = segment;
  });

  flush();
}
