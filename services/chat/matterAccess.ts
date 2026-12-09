import type { NormalizedChatMessage, MatterAccessTier } from '../../types';
import type { AppSettings } from '../../types';

export type MatterBoost = {
  paletteSizeOverride?: AppSettings['paletteSize'];
  particleMultiplier?: number;
  forceMultiplier?: number;
  reactionIntensity?: number;
  level: 1 | 2 | 3 | 4 | 5;
};

type RoleMatterSettings = Pick<AppSettings, 'subscriberFullMatterEnabled' | 'vipFullMatterEnabled' | 'modFullMatterEnabled'>;

export function classifyMatterAccessTier(message: NormalizedChatMessage, settings: RoleMatterSettings = {}): MatterAccessTier {
  const badges = message.user.badges ?? {};

  if (badges.broadcaster) return 'supporter';
  if (settings.modFullMatterEnabled !== false && badges.moderator && badges.moderator !== '0') return 'supporter';
  if (settings.vipFullMatterEnabled !== false && badges.vip && badges.vip !== '0') return 'supporter';
  if (settings.subscriberFullMatterEnabled !== false && badges.subscriber && badges.subscriber !== '0') return 'supporter';

  if (message.bits >= 1000) return 'event';
  if (message.bits >= 500) return 'supporter';
  if (message.bits >= 100) return 'regular';
  if (message.bits >= 50) return 'chatter';

  return 'stranger';
}

export function getMatterBoost(message: NormalizedChatMessage, settings: AppSettings): MatterBoost | null {
  if (!settings.bitsBoostEnabled || message.bits <= 0) return null;

  const thresholds = [...(settings.bitsBoostThresholds ?? [])].sort((a, b) => a.bits - b.bits);
  let selected: MatterBoost | null = null;

  for (const threshold of thresholds) {
    if (message.bits >= threshold.bits) {
      selected = {
        level: threshold.level,
        paletteSizeOverride: threshold.level >= 4 ? settings.eventPaletteSize ?? settings.paletteSize : undefined,
        particleMultiplier: 1 + (threshold.level - 1) * 0.25,
        forceMultiplier: 1 + (threshold.level - 1) * 0.2,
        reactionIntensity: 1 + threshold.level * 0.2,
      };
    }
  }

  return selected;
}

export function getMatterPaletteSize(tier: MatterAccessTier, settings: AppSettings): AppSettings['paletteSize'] {
  if (!settings.matterAccessEnabled) return settings.paletteSize;

  switch (tier) {
    case 'stranger': return settings.strangerPaletteSize ?? settings.paletteSize;
    case 'chatter': return settings.chatterPaletteSize ?? settings.paletteSize;
    case 'regular': return settings.regularPaletteSize ?? settings.paletteSize;
    case 'supporter': return settings.supporterPaletteSize ?? settings.paletteSize;
    case 'event': return settings.eventPaletteSize ?? settings.paletteSize;
  }
}
