import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface Header { key: string; value: string }
interface Rule { source: string; destination?: string; headers?: Header[] }
const config = JSON.parse(readFileSync('vercel.json', 'utf8')) as { rewrites: Rule[]; headers: Rule[] };

describe('Vercel BTTV proxy safeguards', () => {
  it('keeps the existing same-origin emote route', () => {
    expect(config.rewrites).toContainEqual({ source: '/bttv-emote/:id/:size', destination: 'https://cdn.betterttv.net/emote/:id/:size' });
  });

  it('enables rewrite caching and a bounded CDN cache lifetime', () => {
    const route = config.headers.find(rule => rule.source === '/bttv-emote/:id/:size');
    const headers = Object.fromEntries((route?.headers ?? []).map(({ key, value }) => [key.toLowerCase(), value]));
    expect(headers['x-vercel-enable-rewrite-caching']).toBe('1');
    expect(headers['cdn-cache-control']).toBe('public, max-age=86400');
    expect(headers['cache-control']).toBe('public, max-age=86400');
  });
});
