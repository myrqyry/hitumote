import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { getLoadedEmoteSource, useEmoteLoader } from '../components/hooks/useEmoteLoader';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const primary = 'https://example.com/emote.avif';
const alt = 'https://example.com/emote.webp';

class TestImage {
  static loaded: string[] = [];
  style: Record<string, string> = {};
  className = ''; decoding = ''; loading = ''; crossOrigin = '';
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  complete = false; naturalWidth = 0; naturalHeight = 0;
  private source = '';
  get src() { return this.source; }
  set src(value: string) {
    this.source = value;
    TestImage.loaded.push(value);
    if (value.startsWith('data:')) {
      setTimeout(() => {
        this.complete = true; this.naturalWidth = this.naturalHeight = 24;
        this.onload?.();
      }, 100);
    } else if (value.startsWith('blob:')) {
      // A stalled object-URL decoder never emits a load/error.
    } else if (value) {
      queueMicrotask(() => this.onerror?.());
    }
  }
}

describe('image loading failure recovery', () => {
  let root: Root;
  let loader: ReturnType<typeof useEmoteLoader>;
  function Harness() { loader = useEmoteLoader(); return null; }

  beforeEach(() => {
    vi.useFakeTimers();
    TestImage.loaded = [];
    vi.stubGlobal('Image', TestImage);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AAAA');
    root = createRoot(document.createElement('div'));
    act(() => root.render(<Harness />));
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('waits until the placeholder is drawable and clears rejected fetch timers', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    let loaded: HTMLImageElement | undefined;
    const pending = loader.loadImg(primary).then(img => { loaded = img; });
    await vi.advanceTimersByTimeAsync(0);
    expect(loaded).toBeUndefined();
    await vi.advanceTimersByTimeAsync(100);
    await pending;
    expect(loaded!.complete).toBe(true);
    expect(loaded!.naturalWidth).toBe(24);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('times out stalled blob decoding, revokes its URL and tries the alternate fetch candidate', async () => {
    const create = vi.fn().mockReturnValue('blob:stalled');
    const revoke = vi.fn();
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: create, revokeObjectURL: revoke }));
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      // Keep this network boundary deterministic: Node's Response.blob()
      // schedules host stream tasks outside the fake clock, differently across
      // Node versions. We are testing the image deadline, not body streaming.
      if (url === primary) return {
        ok: true,
        blob: async () => new Blob(['primary']),
      };
      return { ok: false, status: 404 };
    });
    vi.stubGlobal('fetch', fetchMock);
    const pending = loader.loadImg(primary, [alt]);
    await vi.advanceTimersByTimeAsync(0);
    expect(create).toHaveBeenCalledTimes(1);
    expect(TestImage.loaded).toContain('blob:stalled');
    await vi.advanceTimersByTimeAsync(4999);
    expect(revoke).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.map(c => c[0])).toEqual([primary]);
    await vi.advanceTimersByTimeAsync(1);
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:stalled');
    expect(fetchMock.mock.calls.map(c => c[0])).toEqual([primary, alt]);
    await vi.advanceTimersByTimeAsync(100);
    const result = await pending;
    expect(result.complete).toBe(true);
    expect(getLoadedEmoteSource(result, primary)).toContain('data:image/png');
    expect(vi.getTimerCount()).toBe(0);
  });
});
