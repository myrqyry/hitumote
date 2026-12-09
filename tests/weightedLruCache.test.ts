import { describe, expect, it } from 'vitest';
import { WeightedLruCache } from '../utils/lruCache';

describe('weighted LRU cache', () => {
  it('uses both byte and entry limits, promotes hits, and leaves borrowed assets intact', () => {
    const cache = new WeightedLruCache<string, Uint8Array>(3, 10, v => v.byteLength);
    const a = new Uint8Array([1, 2, 3, 4]);
    cache.set('a', a);
    cache.set('b', new Uint8Array(4));
    expect(cache.get('a')).toBe(a);
    cache.set('c', new Uint8Array(5));
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(a);
    expect(cache.bytes).toBe(9);
    cache.set('huge', new Uint8Array(11));
    expect(cache.get('huge')).toBeUndefined();
    expect(cache.bytes).toBe(9);
    cache.set('a', new Uint8Array(1));
    expect(cache.bytes).toBe(6);
    cache.set('d', new Uint8Array(0));
    cache.set('e', new Uint8Array(0));
    expect(cache.size).toBe(3);
    expect(cache.get('c')).toBeUndefined();
    expect(a[0]).toBe(1);
  });

  it('removes stale value when replacing it with an oversize asset', () => {
    const cache = new WeightedLruCache<string, number>(5, 5, v => v);
    cache.set('a', 1);
    cache.set('a', 10);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.bytes).toBe(0);
  });
});
