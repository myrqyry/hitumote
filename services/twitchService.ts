import type { MutableRefObject } from 'react';
import {
  connectSevenTvLive,
  connectTwitchChat,
  resolveTwitchUserId,
  type ChatEvent,
  type EmoteSet as ChatbusEmoteSet,
  type SevenTvLiveConnection,
} from '@myrqyry/chatbus';
import { fetchChannelEmotes } from './emoteService';
import { extractNormalizedEmoteSegments } from './chat/emoteSegments';
import { createCustomEmoteView } from './chat/customEmoteView';
import { createSocialTriggerConsumer } from './chat/socialTriggers';
import { normalizeTwitchMessage } from './chat/twitchMessageAdapter';
import { adaptChatbusEvent } from './chat/chatbusAdapter';
import { clusterSegments } from './chat/clusterSegments';
import { parseTextCommand, evaluateEventTriggers, createEmoteRefreshInterval } from './chat/commands';
import type { QueuedEmoteCluster, AppSettings, TwitchTags, TextCommand, EventTrigger } from '../types';
import { createLogger } from '../utils/logger';

const log = createLogger('twitchService');

type ConnectorArgs = [
  channel: string,
  onEmotesDetected: (cluster: QueuedEmoteCluster) => void,
  onTextCommand: (cmd: TextCommand) => void,
  onTriggerDetected: (trigger: EventTrigger) => void,
  settingsRef: MutableRefObject<AppSettings>,
  onReconnecting?: (isReconnecting: boolean) => void,
  onConnected?: () => void,
  onDisconnected?: (reason: unknown) => void,
  signal?: AbortSignal,
];

type TmiModule = typeof import('tmi.js');
let tmiModulePromise: Promise<TmiModule> | null = null;
function loadTmi(): Promise<TmiModule> {
  if (!tmiModulePromise) {
    tmiModulePromise = import('tmi.js').catch((error) => {
      tmiModulePromise = null;
      throw error;
    }) as Promise<TmiModule>;
  }
  return tmiModulePromise;
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  return error instanceof DOMException && error.name === 'AbortError' && !!signal?.aborted;
}

function fireTriggers(
  type: EventTrigger['type'],
  settingsRef: MutableRefObject<AppSettings>,
  onTriggerDetected: (trigger: EventTrigger) => void,
  predicate: (trigger: EventTrigger) => boolean = () => true,
): void {
  for (const trigger of settingsRef.current.eventTriggers ?? []) {
    if (trigger.enabled && trigger.type === type && predicate(trigger)) onTriggerDetected(trigger);
  }
}

function handleChatbusEvent(
  event: ChatEvent,
  onEmotesDetected: (cluster: QueuedEmoteCluster) => void,
  onTextCommand: (cmd: TextCommand) => void,
  onTriggerDetected: (trigger: EventTrigger) => void,
  settingsRef: MutableRefObject<AppSettings>,
  socialTriggers: ReturnType<typeof createSocialTriggerConsumer>,
): void {
  const adapted = adaptChatbusEvent(event);
  if (adapted) {
    if (settingsRef.current.textCommandEnabled) {
      const textCmd = parseTextCommand(adapted.normalized.text);
      if (textCmd) onTextCommand(textCmd);
    }
    evaluateEventTriggers(adapted.normalized, settingsRef.current, onTriggerDetected);
    clusterSegments(adapted.segments, settingsRef, onEmotesDetected, log, adapted.normalized);
  }

  socialTriggers.receive(event);
}

async function connectWithEventSub(...args: ConnectorArgs): Promise<(() => Promise<void>) | undefined> {
  const [channel, onEmotesDetected, onTextCommand, onTriggerDetected, settingsRef,
    onReconnecting, onConnected, onDisconnected, signal] = args;
  const normalizedChannel = channel.toLowerCase().trim();
  const accessToken = import.meta.env.VITE_TWITCH_ACCESS_TOKEN?.trim().replace(/^oauth:/i, '');
  if (!accessToken) return undefined;

  const emotes = createCustomEmoteView(
    await fetchChannelEmotes(normalizedChannel, false, signal),
    () => settingsRef.current.customEmotes,
  );
  const stopEmoteRefresh = createEmoteRefreshInterval(
    normalizedChannel, (next) => emotes.replaceProviderEmotes(next), log,
  );

  let sevenTvLive: SevenTvLiveConnection | null = null;
  try {
    const broadcasterUserId = await resolveTwitchUserId(normalizedChannel, signal);
    if (broadcasterUserId && !signal?.aborted) {
      try {
        sevenTvLive = await connectSevenTvLive({
          platform: 'twitch',
          platformUserId: broadcasterUserId,
          cacheChannelName: normalizedChannel,
          signal,
          onError: (error) => log.warn('7TV live connection error', error),
        });
      } catch (error) {
        if (isAbortError(error, signal)) throw error;
        log.warn('7TV live entitlement setup failed; continuing without personal emotes', error);
      }
    }

    const socialTriggers = createSocialTriggerConsumer(
      () => settingsRef.current, onTriggerDetected,
    );
    const connection = await connectTwitchChat({
      channel: normalizedChannel,
      accessToken,
      clientId: import.meta.env.VITE_TWITCH_CLIENT_ID?.trim() || undefined,
      getEmotes: () => emotes.current() as ChatbusEmoteSet,
      getUserEmotes: (platformUserId) => sevenTvLive?.personalEmotes(platformUserId) ?? {},
      signal,
      onEvent: (event) => handleChatbusEvent(
        event, onEmotesDetected, onTextCommand, onTriggerDetected, settingsRef,
        socialTriggers,
      ),
      onStateChange: (state) => {
        if (state === 'reconnecting') onReconnecting?.(true);
        if (state === 'connected') {
          onReconnecting?.(false);
          onConnected?.();
        }
        if (state === 'disconnected') onDisconnected?.('EventSub disconnected');
      },
      onError: (error) => log.warn('Chatbus EventSub error', error),
    });

    log.info(`Using Chatbus EventSub Twitch transport for ${normalizedChannel}`);
    let cleanedUp = false;
    return async () => {
      if (cleanedUp) return;
      cleanedUp = true;
      stopEmoteRefresh();
      sevenTvLive?.close();
      sevenTvLive = null;
      connection.close();
    };
  } catch (error) {
    stopEmoteRefresh();
    sevenTvLive?.close();
    if (isAbortError(error, signal)) throw error;
    throw error;
  }
}

async function connectWithTmi(...args: ConnectorArgs): Promise<(() => Promise<void>) | undefined> {
  const [channel, onEmotesDetected, onTextCommand, onTriggerDetected, settingsRef,
    onReconnecting, onConnected, onDisconnected, signal] = args;
  const normalizedChannel = channel.toLowerCase().trim();
  const emotes = createCustomEmoteView(
    await fetchChannelEmotes(normalizedChannel, false, signal),
    () => settingsRef.current.customEmotes,
  );

  if (signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
  const tmi = await loadTmi();
  if (signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');

  const stopEmoteRefresh = createEmoteRefreshInterval(
    normalizedChannel, (next) => emotes.replaceProviderEmotes(next), log,
  );
  const localClient = new tmi.Client({ channels: [normalizedChannel], connection: { secure: true, reconnect: true } });
  let cleanedUp = false;
  const cleanup = async () => {
    if (cleanedUp) return;
    cleanedUp = true;
    stopEmoteRefresh();
    localClient.removeAllListeners();
    try { await localClient.disconnect(); } catch (error) { log.warn('Disconnect during cleanup errored', error); }
  };

  localClient.on('message', (tmiChannel: string, userstate: unknown, message: string, self: boolean) => {
    if (self) return;
    try {
      const normalized = normalizeTwitchMessage(tmiChannel, userstate as TwitchTags, message);
      if (settingsRef.current.textCommandEnabled) {
        const textCmd = parseTextCommand(normalized.text);
        if (textCmd) onTextCommand(textCmd);
      }
      evaluateEventTriggers(normalized, settingsRef.current, onTriggerDetected);
      const segments = extractNormalizedEmoteSegments(normalized, emotes.current());
      clusterSegments(segments, settingsRef, onEmotesDetected, log, normalized);
    } catch (error) {
      log.error('Error processing message', error);
    }
  });

  localClient.on('disconnected', (reason: unknown) => onDisconnected?.(reason));
  localClient.on('reconnect', () => onReconnecting?.(true));
  localClient.on('connected', () => { onReconnecting?.(false); onConnected?.(); });
  localClient.on('raided', (_channel: string, _username: string, viewers: number) => {
    fireTriggers('raid', settingsRef, onTriggerDetected, (trigger) =>
      trigger.minViewers === undefined || viewers >= trigger.minViewers);
  });
  const fireSubscriptionTriggers = () => fireTriggers('subscription', settingsRef, onTriggerDetected);
  localClient.on('subscription', fireSubscriptionTriggers);
  localClient.on('resub', fireSubscriptionTriggers);
  // Anonymous TMI exposes individual gifts, but cannot report channel follows.
  // Avoid the aggregate submysterygift event here: individual subgift events
  // from the same gift bomb would otherwise fire the rule a second time.
  const fireGiftTriggers = () => fireTriggers('gift_sub', settingsRef, onTriggerDetected);
  localClient.on('subgift', fireGiftTriggers);
  localClient.on('anonsubgift', fireGiftTriggers);

  const CONNECT_TIMEOUT_MS = 15000;
  try {
    let connectTimeoutId: number | null = null;
    const connectTimeout = new Promise<never>((_, reject) => {
      connectTimeoutId = window.setTimeout(() => reject(new Error('Connection timed out')), CONNECT_TIMEOUT_MS);
    });
    let onAbort: (() => void) | null = null;
    const attempts: Promise<unknown>[] = [localClient.connect(), connectTimeout];
    if (signal) {
      attempts.push(new Promise<never>((_, reject) => {
        if (signal.aborted) return reject(new DOMException('The operation was aborted.', 'AbortError'));
        onAbort = () => reject(new DOMException('The operation was aborted.', 'AbortError'));
        signal.addEventListener('abort', onAbort, { once: true });
      }));
    }
    await Promise.race(attempts).catch((error: unknown) => {
      if (isAbortError(error, signal)) throw error;
      const message = error instanceof Error ? error.message : 'Unknown connection error';
      throw new Error(`Failed to connect: ${message}`);
    }).finally(() => {
      if (connectTimeoutId !== null) window.clearTimeout(connectTimeoutId);
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
    });
    log.info(`Using anonymous TMI Twitch fallback for ${normalizedChannel}`);
    return cleanup;
  } catch (error) {
    await cleanup();
    throw error;
  }
}

export const connectToChat = async (...args: ConnectorArgs): Promise<(() => Promise<void>) | undefined> => {
  const [channel, , , , , , , , signal] = args;
  if (!channel) return undefined;
  if (signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');

  const token = import.meta.env.VITE_TWITCH_ACCESS_TOKEN?.trim();
  if (token) {
    try {
      const cleanup = await connectWithEventSub(...args);
      if (cleanup) return cleanup;
    } catch (error) {
      if (isAbortError(error, signal)) throw error;
      log.warn('Chatbus EventSub unavailable; falling back to anonymous TMI', error);
    }
  }
  return connectWithTmi(...args);
};
