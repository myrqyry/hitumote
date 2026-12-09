import type { Emote } from '../types';

/** Bundled preview assets; no channel connection or external CDN required. */
export function createArcadePreviewEmotes(): Emote[] {
  return ['smile', 'frog', 'blush'].map(name => ({
    code: `preview-${name}`,
    id: `preview-${name}`,
    url: `${import.meta.env.BASE_URL}arcade-preview/${name}.svg`,
    provider: 'custom',
    zeroWidth: false,
  }));
}
