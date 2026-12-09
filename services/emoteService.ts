import { CustomEmote, Emote, EmoteSet, ParsedMessageSegment, TwitchTags } from '../types';
import { parseEmoteRange } from './chat/parsing';
import { createLogger } from '../utils/logger';
import { isValidEmoteUrl } from '../utils/sanitize';
import { WeightedLruCache } from '../utils/lruCache';
import { fetchChannelEmotesDetailed, type Emote as ChatbusEmote } from '@myrqyry/chatbus';

const log = createLogger('emoteService');

const SUPPORTED_CHATBUS_PROVIDERS = new Set<Emote['provider']>([
  'twitch', 'twitch-cheer', 'kick', '7tv', 'bttv', 'ffz', 'custom',
]);

function adaptChatbusEmote(emote: ChatbusEmote): Emote | null {
  if (!SUPPORTED_CHATBUS_PROVIDERS.has(emote.provider as Emote['provider'])) return null;
  return {
    code: emote.code,
    id: emote.id,
    url: emote.url,
    ...(emote.altUrls?.length ? { altUrls: emote.altUrls } : {}),
    zeroWidth: emote.zeroWidth || emote.modifier === 'overlay',
    provider: emote.provider as Emote['provider'],
  };
}

// Cache configuration with versioning
const CACHE_VERSION = 'v3'; // Incremented to v3 for altUrls field
const CACHE_KEY_PREFIX = `emotes_${CACHE_VERSION}_`;
const CACHE_DURATION_MS = 5 * 60 * 1000; // 5 minutes
export { CACHE_DURATION_MS };

// AVIF format probing — checked once per session, cached in sessionStorage
const AVIF_PROBE_KEY = 'avif_supported_v2';
// Generated from a 2x2 red frame using ffmpeg/libaom-av1 still-picture.
export const AVIF_PROBE_DATA_URI = 'data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAAD5bWV0YQAAAAAAAAAvaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAFBpY3R1cmVIYW5kbGVyAAAAAA5waXRtAAAAAAABAAAAHmlsb2MAAAAARAAAAQABAAAAAQAAASEAAAAbAAAAKGlpbmYAAAAAAAEAAAAaaW5mZQIAAAAAAQAAYXYwMUNvbG9yAAAAAGppcHJwAAAAS2lwY28AAAAUaXNwZQAAAAAAAAACAAAAAgAAABBwaXhpAAAAAAMICAgAAAAMYXYxQ4EADAAAAAATY29scm5jbHgAAgACAAIAAAAAF2lwbWEAAAAAAAAAAQABBAECgwQAAAAjbWRhdAoFGAA2wCAyEhgAAABQAABAA1Lt5xf080WmIA==';

let avifSupported: boolean | null = null;

// Separate session flags from channel data; channel fallback is bounded.
const sessionFallback = new Map<string, string>();
const channelFallback = new WeightedLruCache<string, string>(8, 4 * 1024 * 1024, value => value.length * 2);

function fallbackGet(key: string): string | undefined {
  return key.startsWith(CACHE_KEY_PREFIX) ? channelFallback.get(key) : sessionFallback.get(key);
}

function fallbackSet(key: string, value: string): void {
  if (key.startsWith(CACHE_KEY_PREFIX)) channelFallback.set(key, value);
  else sessionFallback.set(key, value);
}

function fallbackDelete(key: string): void {
  if (key.startsWith(CACHE_KEY_PREFIX)) channelFallback.delete(key);
  else sessionFallback.delete(key);
}

function getStorage(type: 'local' | 'session'): Storage | null {
  try {
    return type === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function safeGetItem(storage: Storage | null, key: string): string | null {
  const fallback = fallbackGet(key);
  if (fallback !== undefined) return fallback;
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

// A false result signals a persistent write failure, even though the
// caller can still use the bounded in-memory fallback.
function safeSetItem(storage: Storage | null, key: string, value: string): boolean {
  try {
    if (storage) {
      storage.setItem(key, value);
      fallbackDelete(key);
      return true;
    }
  } catch {
    // Keep the newer value instead of reading stale persistent data.
  }
  fallbackSet(key, value);
  return false;
}

function safeRemoveItem(storage: Storage | null, key: string): void {
  fallbackDelete(key);
  try {
    storage?.removeItem(key);
  } catch {
    // Storage access can be denied in browser sources.
  }
}

async function probeAvifSupport(): Promise<boolean> {
  if (avifSupported !== null) return avifSupported;

  const session = getStorage('session');
  const cached = safeGetItem(session, AVIF_PROBE_KEY);
  if (cached !== null) {
    avifSupported = cached === '1';
    return avifSupported;
  }

  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const timeoutId = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      avifSupported = false;
      safeSetItem(session, AVIF_PROBE_KEY, '0');
      resolve(false);
    }, 1000);

    img.onload = () => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeoutId);
      avifSupported = true;
      safeSetItem(session, AVIF_PROBE_KEY, '1');
      resolve(true);
    };
    img.onerror = () => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeoutId);
      avifSupported = false;
      safeSetItem(session, AVIF_PROBE_KEY, '0');
      resolve(false);
    };
    img.src = AVIF_PROBE_DATA_URI;
  });
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  return error instanceof DOMException && error.name === 'AbortError' && !!signal?.aborted;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('The operation was aborted.', 'AbortError');
  }
}

const CHEER_TIERS = [10000, 5000, 1000, 100, 1];

const KNOWN_CHEER_PREFIXES = new Set([
  'cheer', 'biblethump', 'cheerwhal', 'corgo', 'uni', 'showlove',
  'party', 'seemsgood', 'pride', 'kappa', 'frankerz', 'heyguys',
  'dansgame', 'elegiggle', 'trihard', 'kreygasm', '4head', 'swiftrage',
  'notlikethis', 'failfish', 'vohiyo', 'pjsalt', 'mrdestructoid',
  'bday', 'ripcheer', 'shamrock', 'streamlabs',
]);

export function buildCustomEmoteSet(customEmotes: CustomEmote[] | undefined): EmoteSet {
  const result: EmoteSet = {};
  if (!customEmotes) return result;
  for (const { code, url } of customEmotes) {
    if (!code || !isValidEmoteUrl(url)) continue;
    result[code] = {
      code,
      id: `custom:${code}`,
      url,
      zeroWidth: false,
      provider: 'custom',
    };
  }
  return result;
}

function cheerTier(bits: number): number {
  for (const tier of CHEER_TIERS) {
    if (bits >= tier) {
      return tier;
    }
  }
  return 1;
}

function parseCheermoteToken(token: string): { prefix: string; bits: number } | null {
  const match = token.match(/^([A-Za-z]+)([1-9]\d*)$/);
  if (!match) {
    return null;
  }
  const prefix = match[1].toLowerCase();
  if (!KNOWN_CHEER_PREFIXES.has(prefix)) {
    return null;
  }
  return {
    prefix,
    bits: Number(match[2]),
  };
}

function pruneEmoteCache(keepCount = 5, pressure = false, preserveKey?: string) {
  try {
    const local = getStorage('local');
    if (!local) return;
    const keys = Object.keys(local);
    const now = Date.now();
    const currentEntries: { key: string; timestamp: number }[] = [];
    let cleanedCount = 0;

    for (const key of keys) {
      if (!key.startsWith('emotes_') || key === preserveKey) continue;

      try {
        const data = JSON.parse(safeGetItem(local, key) || '{}');
        const timestamp = data.timestamp ?? 0;

        if (!key.startsWith(CACHE_KEY_PREFIX) || (pressure && timestamp && now - timestamp > CACHE_DURATION_MS)) {
          safeRemoveItem(local, key);
          cleanedCount++;
          continue;
        }

        currentEntries.push({ key, timestamp });
      } catch {
        safeRemoveItem(local, key);
        cleanedCount++;
      }
    }

    if (currentEntries.length > keepCount) {
      currentEntries.sort((a, b) => a.timestamp - b.timestamp);
      while (currentEntries.length > keepCount) {
        const oldest = currentEntries.shift();
        if (oldest) {
          safeRemoveItem(local, oldest.key);
          cleanedCount++;
        }
      }
    }

    if (cleanedCount > 0) {
      log.info(`Pruned ${cleanedCount} emote cache entries`);
    }
  } catch (e) {
    log.warn('Cache pruning failed', e);
  }
}

/**
 * In-flight request cache. Prevents duplicate concurrent network requests
 * when the same channel is fetched from both Twitch and Kick services, or
 * when the user reconnects rapidly.
 */
const inflightChannelRequests = new Map<string, Promise<EmoteSet>>();
const lastUsableEmotes = new WeightedLruCache<string, EmoteSet>(8, 4 * 1024 * 1024, emotes => JSON.stringify(emotes).length * 2);

function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) {
    return promise;
  }
  if (signal.aborted) {
    return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException('The operation was aborted.', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      }
    );
  });
}

export const fetchChannelEmotes = async (channelName: string, bypassCache = false, signal?: AbortSignal): Promise<EmoteSet> => {
  const normalizedChannel = channelName.toLowerCase().trim();
  if (!normalizedChannel) return {};

  // Dedup in-flight requests
  const existing = inflightChannelRequests.get(normalizedChannel);
  if (existing && !bypassCache) {
    return abortable(existing, signal);
  }

  const request = fetchChannelEmotesImpl(normalizedChannel, bypassCache);
  inflightChannelRequests.set(normalizedChannel, request);
  request.finally(() => {
    if (inflightChannelRequests.get(normalizedChannel) === request) {
      inflightChannelRequests.delete(normalizedChannel);
    }
  });
  return abortable(request, signal);
};

async function fetchChannelEmotesImpl(normalizedChannel: string, bypassCache: boolean, signal?: AbortSignal): Promise<EmoteSet> {
  throwIfAborted(signal);

  const session = getStorage('session');
  const local = getStorage('local');

  // Run cleanup once per session
  const CACHE_KEY = `${CACHE_KEY_PREFIX}${normalizedChannel}`;
  const cleanupKey = 'emotes_cache_cleaned';
  if (!safeGetItem(session, cleanupKey)) {
    pruneEmoteCache(5, false, CACHE_KEY);
    safeSetItem(session, cleanupKey, 'true');
  }

  // Read the last usable set even during forced refreshes, but do not
  // return it as fresh unless its normal TTL is valid.
  let persisted: EmoteSet | undefined;
  try {
    const raw = safeGetItem(local, CACHE_KEY);
    if (raw) {
      const { emotes, timestamp } = JSON.parse(raw);
      if (!emotes || typeof emotes !== 'object' || Array.isArray(emotes) || !Number.isFinite(timestamp)) {
        throw new Error('Invalid emote cache entry');
      }
      const entries = Object.entries(emotes).filter(([code, value]) => {
        if (!value || typeof value !== 'object') return false;
        const e = value as Emote;
        return e.code === code && typeof e.id === 'string' && typeof e.url === 'string' &&
          SUPPORTED_CHATBUS_PROVIDERS.has(e.provider) && typeof e.zeroWidth === 'boolean';
      }) as [string, Emote][];
      persisted = Object.fromEntries(entries);
      if (entries.length) lastUsableEmotes.set(normalizedChannel, persisted);
      if (!bypassCache && Date.now() - timestamp < CACHE_DURATION_MS && entries.length === Object.keys(emotes).length) {
        log.info(`Loaded ${entries.length} emotes from cache`);
        return persisted;
      }
    }
  } catch {
    safeRemoveItem(local, CACHE_KEY);
  }

  try {
    const sharedResult = await fetchChannelEmotesDetailed(normalizedChannel, {
      bypassCache,
      signal,
    });
    throwIfAborted(signal);

    const newEmotes: EmoteSet = {};
    const useAvif = await probeAvifSupport();
    for (const emote of Object.values(sharedResult.emotes)) {
      const localEmote = adaptChatbusEmote(emote);
      if (!localEmote) continue;
      const adapted = useAvif && localEmote.provider === '7tv' && localEmote.url.endsWith('.webp')
        ? {
            ...localEmote,
            url: localEmote.url.replace(/\.webp$/, '.avif'),
            altUrls: [localEmote.url, ...(localEmote.altUrls ?? [])],
          }
        : localEmote;
      newEmotes[adapted.code] = adapted;
    }

    const previous = lastUsableEmotes.get(normalizedChannel);
    if (Object.keys(newEmotes).length === 0 && previous && Object.keys(previous).length > 0) {
      log.warn('Skipping degraded emote refresh; keeping last-known-good set');
      return previous;
    }
    if (Object.keys(newEmotes).length > 0) {
      lastUsableEmotes.set(normalizedChannel, newEmotes);
    }

    // Cache the result in localStorage
    // Store only essential fields to reduce storage footprint
    const compactEmotes: Record<string, Pick<Emote, 'code' | 'id' | 'url' | 'provider' | 'zeroWidth' | 'altUrls'>> = {};
    for (const [code, emote] of Object.entries(newEmotes)) {
      compactEmotes[code] = {
        code: emote.code,
        id: emote.id,
        url: emote.url,
        provider: emote.provider,
        zeroWidth: emote.zeroWidth,
        ...(emote.altUrls?.length ? { altUrls: emote.altUrls } : {}),
      };
    }
    
    const serialized = JSON.stringify({ emotes: compactEmotes, timestamp: Date.now() });
    if (!safeSetItem(local, CACHE_KEY, serialized) && local) {
      log.warn('Failed to cache emotes, pruning older channel entries');
      pruneEmoteCache(2, true, CACHE_KEY);
      safeSetItem(local, CACHE_KEY, serialized);
    }

    log.info(`Loaded ${Object.keys(newEmotes).length} emotes for ${normalizedChannel}`);
    return newEmotes;
  } catch (err) {
    if (isAbortError(err, signal)) {
      throw err;
    }
    log.error('Failed to fetch emotes', err);
    return lastUsableEmotes.get(normalizedChannel) ?? persisted ?? {};
  }
};

// Improved Parser that respects TMI tags fully and handles multibyte characters correctly
export const extractEmotesFromMessage = (
    message: string,
    tags: TwitchTags | undefined,
    thirdPartyEmotes: EmoteSet,
    nativePlatform: 'twitch' | 'kick' = 'twitch',
): ParsedMessageSegment[] => {
    const segments: ParsedMessageSegment[] = [];
    const messageLength = message.length;

    // Create a map of character index -> Twitch Emote ID
    // Twitch emote ranges are UTF-16 code unit based, so we match that indexing
    const indexMap = new Array(messageLength).fill(null) as (string | null)[];

    if (tags?.emotes) {
        for (const [id, ranges] of Object.entries(tags.emotes)) {
            for (const range of (ranges as string[])) {
                const parsed = parseEmoteRange(range);
                if (!parsed) continue;
                for (let k = parsed.start; k <= parsed.end && k < messageLength; k++) {
                    indexMap[k] = id;
                }
            }
        }
    }

    const totalBits = Number.parseInt(tags?.bits ?? '0', 10);
    let remainingCheerBits = Number.isNaN(totalBits) ? 0 : totalBits;

    // Split message into non-whitespace tokens with exact character positions.
    const words: Array<{ word: string; start: number }> = [];
    for (const match of message.matchAll(/\S+/g)) {
      if (match.index === undefined) {
        continue;
      }
      words.push({ word: match[0], start: match.index });
    }

    for (const { word, start: wordStart } of words) {
        const wordEnd = wordStart + word.length - 1;

        // Check if this word falls within a Twitch emote range
        // Twitch emotes are identified by the emote ID at the start position
        const twitchId = indexMap[wordStart];
        // Guard: Verify end index also matches AND the sliced word from raw message matches our tokenized word
        // This prevents index drift if Unicode normalization occurred in tmi.js
        const isTwitchEmote = twitchId && 
                             indexMap[wordEnd] === twitchId && 
                             message.slice(wordStart, wordEnd + 1) === word;

        if (isTwitchEmote) {
            segments.push({
                text: word,
                isEmote: true,
                emote: {
                    code: word,
                    id: twitchId,
                    url: nativePlatform === 'kick'
                      ? `https://files.kick.com/emotes/${twitchId}/fullsize`
                      : `https://static-cdn.jtvnw.net/emoticons/v2/${twitchId}/default/dark/3.0`,
                    ...(nativePlatform === 'twitch' ? {
                      altUrls: [
                        `https://static-cdn.jtvnw.net/emoticons/v2/${twitchId}/default/dark/2.0`,
                        `https://static-cdn.jtvnw.net/emoticons/v2/${twitchId}/default/dark/1.0`,
                      ],
                    } : {}),
                    zeroWidth: false,
                    provider: nativePlatform
                }
            });
        } else if (thirdPartyEmotes[word]) {
            segments.push({
                text: word,
                isEmote: true,
                emote: thirdPartyEmotes[word]
            });
        } else if (remainingCheerBits > 0) {
            const cheerToken = parseCheermoteToken(word);
            if (cheerToken && cheerToken.bits <= remainingCheerBits) {
                remainingCheerBits -= cheerToken.bits;
                const tier = cheerTier(cheerToken.bits);
                const prefix = cheerToken.prefix.toLowerCase();

                segments.push({
                    text: word,
                    isEmote: true,
                    emote: {
                        code: word,
                        id: `cheer-${prefix}-${tier}`,
                        url: `https://d3aqoihi2n8ty8.cloudfront.net/actions/${prefix}/dark/animated/${tier}/1.gif`,
                        zeroWidth: false,
                        provider: 'twitch-cheer',
                    }
                });
            } else {
                segments.push({ text: word, isEmote: false });
            }
        } else {
            segments.push({ text: word, isEmote: false });
        }
    }

    return segments;
}
