import type { MutableRefObject } from 'react';
import {
  connectKickChat,
  type ChatEvent,
  type EmoteSet as ChatbusEmoteSet,
  type ChatConnectionState,
} from '@myrqyry/chatbus';
import { createBrowserChatSource } from '@myrqyry/chatbus/browser';
import { connectChatbusRelay, getLocalChatbusRelayStatus } from '@myrqyry/chatbus/relay';
import { fetchChannelEmotes } from './emoteService';
import { createCustomEmoteView } from './chat/customEmoteView';
import { adaptChatbusEvent, withLocalKickEmotes } from './chat/chatbusAdapter';
import { clusterSegments } from './chat/clusterSegments';
import { parseTextCommand, evaluateEventTriggers, createEmoteRefreshInterval } from './chat/commands';
import type { AppSettings, QueuedEmoteCluster, TextCommand, EventTrigger } from '../types';
import { createLogger } from '../utils/logger';

const log = createLogger('kickService');
const INITIAL_CONNECT_TIMEOUT_MS = 15_000;

function fireChannelTrigger(
  type: EventTrigger['type'],
  settingsRef: MutableRefObject<AppSettings>,
  onTriggerDetected: (trigger: EventTrigger) => void,
): void {
  for (const trigger of settingsRef.current.eventTriggers ?? []) {
    if (trigger.enabled && trigger.type === type) onTriggerDetected(trigger);
  }
}

function handleKickEvent(
  event: ChatEvent,
  settingsRef: MutableRefObject<AppSettings>,
  onEmotesDetected: (cluster: QueuedEmoteCluster) => void,
  onTextCommand: (cmd: TextCommand) => void,
  onTriggerDetected: (trigger: EventTrigger) => void,
): void {
  // Channel-level notifications are already normalized by Chatbus. Do not
  // double-trigger from chatroom-level variants of the same subscription.
  const kind = event.data && typeof event.data === 'object'
    ? (event.data as { kind?: unknown }).kind
    : undefined;
  if (event.type === 'subscription' && kind === 'channel-subscription') {
    fireChannelTrigger('subscription', settingsRef, onTriggerDetected);
  } else if (event.type === 'gift-subscription' && kind === 'lucky-gift-subscriptions') {
    fireChannelTrigger('gift_sub', settingsRef, onTriggerDetected);
  }

  const adapted = adaptChatbusEvent(event);
  if (!adapted) return;
  if (settingsRef.current.textCommandEnabled) {
    const command = parseTextCommand(adapted.normalized.text);
    if (command) onTextCommand(command);
  }
  evaluateEventTriggers(adapted.normalized, settingsRef.current, onTriggerDetected);
  clusterSegments(adapted.segments, settingsRef, onEmotesDetected, log, adapted.normalized);
}

export const connectToKickChat = async (
  channel: string,
  onEmotesDetected: (cluster: QueuedEmoteCluster) => void,
  onTextCommand: (cmd: TextCommand) => void,
  onTriggerDetected: (trigger: EventTrigger) => void,
  settingsRef: MutableRefObject<AppSettings>,
  onReconnecting?: (isReconnecting: boolean) => void,
  onConnected?: () => void,
  onDisconnected?: (reason: unknown) => void,
  signal?: AbortSignal,
): Promise<(() => Promise<void>) | undefined> => {
  const normalizedChannel = channel.toLowerCase().trim();
  if (!normalizedChannel) return;
  if (signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');

  // Bound channel resolution and transport readiness as a single attempt.
  // Third-party emote discovery is independent of native chat readiness.
  const controller = new AbortController();
  let useRelay = false;
  let connection: { close(): void } | undefined;
  let stopEmoteRefresh: (() => void) | undefined;
  let closed = false;
  let hasConnected = false;
  let connectTimeout: number | null = null;
  let resolveReady!: () => void;
  let rejectCancelled!: (error: Error) => void;
  const ready = new Promise<void>(resolve => { resolveReady = resolve; });
  const cancelled = new Promise<never>((_, reject) => { rejectCancelled = reject; });

  const clearConnectTimeout = () => {
    if (connectTimeout !== null) {
      window.clearTimeout(connectTimeout);
      connectTimeout = null;
    }
  };
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearConnectTimeout();
    signal?.removeEventListener('abort', onAbort);
    controller.abort();
    resolveReady();
    connection?.close();
    stopEmoteRefresh?.();
  };
  const fail = (error: Error) => {
    rejectCancelled(error);
    cleanup();
  };
  const onAbort = () => fail(new DOMException('The operation was aborted.', 'AbortError'));
  signal?.addEventListener('abort', onAbort, { once: true });
  connectTimeout = window.setTimeout(
    () => fail(new Error('Kick connection timed out')),
    INITIAL_CONNECT_TIMEOUT_MS,
  );

  const start = async () => {
    const emotes = createCustomEmoteView({}, () => settingsRef.current.customEmotes);
    // Native events/custom codes do not depend on third-party discovery.
    // A slow provider must not consume the transport's readiness budget.
    void fetchChannelEmotes(normalizedChannel, false, controller.signal).then(next => {
      if (!closed) emotes.replaceProviderEmotes(next);
    }, error => {
      if (!closed) log.warn('Initial Kick emote discovery failed', error);
    }).finally(() => {
      if (!closed) stopEmoteRefresh = createEmoteRefreshInterval(
        normalizedChannel, next => emotes.replaceProviderEmotes(next), log,
      );
    });
    const callbacks = {
      signal: controller.signal,
      onEvent: (event: ChatEvent) => {
        if (closed) return;
        try {
          const localEvent = useRelay ? withLocalKickEmotes(event, emotes.current() as ChatbusEmoteSet) : event;
          handleKickEvent(localEvent, settingsRef, onEmotesDetected, onTextCommand, onTriggerDetected);
        } catch (error) {
          log.error('Error processing Kick event', error);
        }
      },
      onStateChange: (state: ChatConnectionState) => {
        if (closed) return;
        if (state === 'connected') {
          hasConnected = true;
          onReconnecting?.(false);
          onConnected?.();
          resolveReady();
        } else if (state === 'reconnecting' || state === 'error') {
          onReconnecting?.(true);
        } else if (state === 'disconnected') {
          fail(new Error('Kick disconnected before connecting'));
          if (hasConnected) onDisconnected?.('Kick disconnected');
        }
      },
      onError: (error: Error) => {
        if (!closed) log.warn('Chatbus Kick realtime error', error);
      },
    };
    const browserOnly = import.meta.env.MODE === 'pages';
    const relay = browserOnly ? null : await getLocalChatbusRelayStatus(undefined, controller.signal);
    if (closed) return;
    useRelay = Boolean(relay?.available && relay.platforms.includes('kick'));
    const handle = useRelay
      ? await connectChatbusRelay({
          ...callbacks, platform: 'kick', target: normalizedChannel, endpoint: '/api/chatbus/live',
        })
      : browserOnly
        ? createBrowserChatSource().connect({
          ...callbacks, platform: 'kick', channel: normalizedChannel,
          getEmotes: () => emotes.current() as ChatbusEmoteSet,
        })
        : await connectKickChat({
          ...callbacks, channel: normalizedChannel,
          getEmotes: () => emotes.current() as ChatbusEmoteSet,
        });
    // A dependency that ignores cancellation may return after the public
    // attempt has already rejected. Release its handle, never publish it.
    if (closed) {
      handle.close();
      return;
    }
    connection = handle;
    await ready;
  };

  try {
    await Promise.race([start(), cancelled]);
    clearConnectTimeout();
    if (closed) throw new DOMException('The operation was aborted.', 'AbortError');
    log.info(useRelay ? `Attached to Chatbus relay for ${normalizedChannel}` : `Connected to Kick chat via Chatbus for ${normalizedChannel}`);
    return async () => { cleanup(); };
  } catch (error) {
    cleanup();
    throw error;
  }
};
