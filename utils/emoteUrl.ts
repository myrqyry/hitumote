import { getEmotePixelProxyUrl } from '@myrqyry/chatbus/browser';

/**
 * BTTV's CDN does not consistently allow CORS image/canvas/fetch requests.
 * Vercel already serves the fixed /bttv-emote/:id/:size rewrite at our origin.
 * Only translate exact known BTTV asset URLs. Never proxy arbitrary hosts/paths.
 * This also covers emote URLs loaded from existing localStorage caches.
 */
export function toEmoteRequestUrl(url: string): string {
  if (import.meta.env.MODE === 'pages') {
    // Convert legacy cached rewrite URLs back to canonical CDN URLs before
    // opting into the shared, restricted pixel-readable service.
    const cached = /^\/bttv-emote\/([a-f0-9]{24})\/(1x|2x|3x)(\.(?:gif|png|webp))?(\?[^#]*)?$/i.exec(url);
    const source = cached ? `https://cdn.betterttv.net/emote/${cached[1]}/${cached[2]}${cached[3] ?? ''}${cached[4] ?? ''}` : url;
    // Other providers already support direct pixel access. Keep them direct.
    if (!/^https:\/\/cdn\.betterttv\.net\/emote\/[a-f0-9]{24}\/(?:1x|2x|3x)(?:\.(?:gif|png|webp))?(?:\?[^#]*)?$/i.test(source)) return url;
    return getEmotePixelProxyUrl(source) ?? url;
  }
  if (!url.startsWith('https://cdn.betterttv.net/')) return url;
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== 'cdn.betterttv.net' ||
        parsed.username || parsed.password || parsed.port) return url;
    const match = /^\/emote\/([a-f0-9]{24})\/(1x|2x|3x)(\.(?:gif|png|webp))?$/i.exec(parsed.pathname);
    if (!match) return url;
    return `/bttv-emote/${match[1]}/${match[2]}${match[3] ?? ''}${parsed.search}`;
  } catch {
    return url;
  }
}
