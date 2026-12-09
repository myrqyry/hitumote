export function evictLru<K, V>(
  map: Map<K, V>,
  maxSize: number,
  onEvict?: (key: K, value: V) => void
): void {
  while (map.size >= maxSize) {
    const oldestKey = map.keys().next().value as K | undefined;
    if (!oldestKey) break;
    const value = map.get(oldestKey);
    map.delete(oldestKey);
    if (onEvict) onEvict(oldestKey, value!);
  }
}

/** Retain immutable assets under independent entry and estimated byte limits.
 * An oversized value may still be used by its caller; it is never retained here.
 */
export class WeightedLruCache<K, V> {
  private entries = new Map<K, { value: V; weight: number }>();
  private totalBytes = 0;

  constructor(
    private readonly maxEntries: number,
    private readonly maxBytes: number,
    private readonly weigh: (value: V) => number,
  ) {}

  get bytes(): number { return this.totalBytes; }
  get size(): number { return this.entries.size; }

  get(key: K): V | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: K, value: V): void {
    this.delete(key);
    const weight = this.weigh(value);
    if (!Number.isFinite(weight) || weight < 0 || weight > this.maxBytes || this.maxEntries < 1) return;
    while (this.entries.size >= this.maxEntries || this.totalBytes + weight > this.maxBytes) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      this.delete(oldest.value);
    }
    this.entries.set(key, { value, weight });
    this.totalBytes += weight;
  }

  delete(key: K): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key);
    this.totalBytes -= entry.weight;
  }
}
