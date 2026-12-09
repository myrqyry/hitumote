import { describe, expect, it } from 'vitest';
import { buildEmoteLayers, makeClusterKey } from '../components/hooks/useParticleSpawner';
import type { Emote } from '../types';

const image = (w: number, h: number) => ({ naturalWidth: w, naturalHeight: h, width: w, height: h } as HTMLImageElement);
const emote = (id: string, provider: Emote['provider'] = 'bttv'): Emote => ({ id, code: id, url: 'https://example.com/' + id, provider, zeroWidth: true });
const santa = emote('58487cc6f52be01a7ee5f205');
const frame = emote('5849c9a4f52be01a7ee5f79d');

describe('zero-width overlay composition', () => {
  it('expands the canvas for a hat and left padding and preserves full pixel bounds', () => {
    const result = buildEmoteLayers(image(40, 40), [image(40, 40)], [santa]);
    expect([result.maxW, result.maxH]).toEqual([46, 54]);
    expect(result.layers.map(({x,y,w,h}) => [x,y,w,h])).toEqual([[6,14,40,40],[0,0,40,40]]);
  });
  it('combines padding across overlays without cropping, preserves layer order', () => {
    const result = buildEmoteLayers(image(40, 40), [image(40, 40), image(50, 50)], [santa, frame]);
    expect([result.maxW, result.maxH]).toEqual([59, 67]);
    expect(result.layers.map(({x,y,w,h}) => [x,y,w,h])).toEqual([[11,19,40,40],[5,5,40,40],[6,14,50,50]]);
  });
  it('does not apply BTTV flags to an unrelated provider reusing the ID and URL', () => {
    const other = { ...santa, provider: '7tv' as const };
    const result = buildEmoteLayers(image(40, 40), [image(40, 40)], [other]);
    expect([result.maxW, result.maxH]).toEqual([40, 40]);
    const base = emote('base');
    expect(makeClusterKey({id:'a',base,overlays:[santa]})).not.toBe(makeClusterKey({id:'a',base,overlays:[other]}));
  });
});
