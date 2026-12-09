import type { NormalizedChatMessage, TextCommand, AppSettings, EventTrigger, EmoteSet } from '../../types';
import { fetchChannelEmotes, CACHE_DURATION_MS } from '../emoteService';
import { createLogger } from '../../utils/logger';

export const TEXT_COMMAND_STYLES = ['magnetic', 'volatile'] as const satisfies ReadonlyArray<TextCommand['style']>;

export function parseTextCommand(text: string): TextCommand | null {
  if (!text.startsWith('!text ')) return null;

  const afterCommand = text.slice('!text '.length).trim();
  if (!afterCommand) return null;

  const firstWord = afterCommand.split(' ')[0];
  const hasStylePrefix = TEXT_COMMAND_STYLES.includes(firstWord as TextCommand['style']);
  const style: TextCommand['style'] = hasStylePrefix ? firstWord as TextCommand['style'] : 'magnetic';
  const cmdText = hasStylePrefix ? afterCommand.slice(firstWord.length).trim() : afterCommand;

  if (cmdText.length > 0 && cmdText.length <= 15) {
    return { text: cmdText, style };
  }

  return null;
}

export function evaluateEventTriggers(
  normalized: NormalizedChatMessage,
  settings: AppSettings,
  onTriggerDetected: (trigger: EventTrigger) => void
): void {
  if (normalized.text.trim().split(/\s+/)[0] === '!breakout') {
    onTriggerDetected({ id: 'arcade-breakout', enabled: true, type: 'command', commandName: '!breakout', action: { type: 'breakout' } });
  }
  if (!settings.eventTriggers || settings.eventTriggers.length === 0) return;

  const activeTriggers = settings.eventTriggers.filter(t => t.enabled);
  for (const trigger of activeTriggers) {
    if (trigger.type === 'command' && trigger.commandName) {
      const firstToken = normalized.text.trim().split(/\s+/)[0];
      if (firstToken === trigger.commandName) {
        onTriggerDetected(trigger);
      }
    } else if (trigger.type === 'cheer'
      && normalized.platform !== 'kick'
      && trigger.minBits !== undefined
      && normalized.bits >= trigger.minBits) {
      onTriggerDetected(trigger);
    }
  }
}

/** Refresh the emote set at 90% of cache TTL to avoid a cold miss */
export function createEmoteRefreshInterval(
  channel: string,
  onRefresh: (newSet: EmoteSet) => void,
  log: ReturnType<typeof createLogger>
): () => void {
  let stopped = false;
  let refreshing = false;
  const id = window.setInterval(async () => {
    if (stopped || refreshing) return;
    refreshing = true;
    try {
      const newSet = await fetchChannelEmotes(channel, true);
      if (stopped) return;
      if (Object.keys(newSet).length === 0) {
        log.warn('Skipping emote refresh: fetched set is empty; keeping last-known-good');
        return;
      }
      onRefresh(newSet);
      log.info(`Refreshed emote set: ${Object.keys(newSet).length} external emotes`);
    } catch (e) {
      if (!stopped) log.warn('Failed to refresh emote set', e);
    } finally {
      refreshing = false;
    }
  }, CACHE_DURATION_MS * 0.9);
  return () => {
    stopped = true;
    window.clearInterval(id);
  };
}
