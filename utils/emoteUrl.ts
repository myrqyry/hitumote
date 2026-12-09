/**
 * BTTV's CDN does not consistently allow CORS image/canvas/fetch requests.
 * Vercel already serves the fixed /bttv-emote/:id/:size rewrite at our origin.
 * Only translate exact known BTTV asset URLs. Never proxy arbitrary hosts/paths.
 * This also covers emote URLs loaded from existing localStorage caches.
 */
export function toEmoteRequestUrl(url: string): string {
  if (import.meta.env.MODE === 'pages') {
    // Static hosts have no rewrite endpoint. Only restore known cached routes.
    const match = /^\/bttv-emote\/([a-f0-9]{24})\/(1x|2x|3x)(\.(?:gif|png|webp))?(\?[^#]*)?$/i.exec(url);
    return match ? `https://cdn.betterttv.net/emote/${match[1]}/${match[2]}${match[3] ?? ''}${match[4] ?? ''}` : url;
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
