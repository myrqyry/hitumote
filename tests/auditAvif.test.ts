import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchDetailed = vi.hoisted(() => vi.fn());
vi.mock('@myrqyry/chatbus', () => ({ fetchChannelEmotesDetailed: fetchDetailed }));
const webp = 'https://cdn.7tv.app/emote/test/1x.webp';
const gif = 'https://cdn.betterttv.net/emote/test/1x.gif';

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  sessionStorage.clear();
  fetchDetailed.mockResolvedValue({emotes:{
    Seven:{id:'seven',code:'Seven',url:webp,provider:'7tv',zeroWidth:false,altUrls:['https://cdn.7tv.app/emote/test/2x.webp']},
    Bee:{id:'bee',code:'Bee',url:gif,provider:'bttv',zeroWidth:false},
  }});
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('AVIF adaptation through provider discovery', () => {
  it('reprobes previously cached false support after changing the invalid probe asset', async () => {
    sessionStorage.setItem('avif_supported','0');
    const seen: string[] = [];
    vi.stubGlobal('Image', class {
      onload?: () => void;
      onerror?: () => void;
      set src(s:string) { seen.push(s); queueMicrotask(() => this.onload?.()); }
    });
    const { fetchChannelEmotes, AVIF_PROBE_DATA_URI } = await import('../services/emoteService');
    const emotes = await fetchChannelEmotes('avif-supported');
    expect(seen).toEqual([AVIF_PROBE_DATA_URI]);
    expect(emotes.Seven.url).toBe(webp.replace('.webp','.avif'));
    expect(emotes.Seven.altUrls).toEqual([webp,'https://cdn.7tv.app/emote/test/2x.webp']);
    expect(emotes.Bee.url).toBe(gif);
    expect(sessionStorage.getItem('avif_supported_v2')).toBe('1');
  });

  it('keeps the provider format when the actual feature probe errors', async () => {
    vi.stubGlobal('Image', class {
      onload?: () => void;
      onerror?: () => void;
      set src(_s:string) { queueMicrotask(() => this.onerror?.()); }
    });
    const { fetchChannelEmotes } = await import('../services/emoteService');
    const emotes = await fetchChannelEmotes('avif-unsupported');
    expect(emotes.Seven.url).toBe(webp);
    expect(emotes.Bee.url).toBe(gif);
    expect(sessionStorage.getItem('avif_supported_v2')).toBe('0');
  });
});
