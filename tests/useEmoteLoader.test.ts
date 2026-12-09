import { afterEach, describe, expect, it, vi } from 'vitest';
import React, { useEffect } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import {
  applyHiddenImageStyles,
  configureImageLoading,
  getLoadedEmoteSource,
  useEmoteLoader,
} from '../components/hooks/useEmoteLoader';

class MockWorker {
  static instances: MockWorker[] = [];
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() {
    MockWorker.instances.push(this);
  }
}

function Harness({ onApi }: { onApi: (api: ReturnType<typeof useEmoteLoader>) => void }) {
  const api = useEmoteLoader();
  useEffect(() => {
    onApi(api);
  }, [api, onApi]);
  return null;
}

describe('animation source identity', () => {
  it('never uses a revoked image object URL as the animation source', () => {
    const img = document.createElement('img');
    img.src = 'blob:https://example.com/revoked';
    expect(getLoadedEmoteSource(img, 'https://cdn.example/emote.webp')).toBe('https://cdn.example/emote.webp');
  });


});

describe('applyHiddenImageStyles', () => {
  it('keeps preload images hidden without forcing 1px sizing', () => {
    const img = document.createElement('img');

    applyHiddenImageStyles(img);

    expect(img.className).toBe('anim-source-img');
    expect(img.style.position).toBe('absolute');
    expect(img.style.top).toBe('0px');
    expect(img.style.left).toBe('0px');
    expect(img.style.width).toBe('auto');
    expect(img.style.height).toBe('auto');
    expect(img.style.opacity).toBe('0');
    expect(img.style.pointerEvents).toBe('none');
    expect(img.style.display).toBe('block');
  });

  it('enables eager async decoding for emote images', () => {
    const img = document.createElement('img');

    configureImageLoading(img);

    expect(img.decoding).toBe('async');
    expect(img.loading).toBe('eager');
  });
});

describe('useEmoteLoader worker crash recovery', () => {
  afterEach(() => {
    MockWorker.instances = [];
    vi.unstubAllGlobals();
  });

  it('terminates and nulls the dead worker on error so future jobs use the main thread', async () => {
    vi.stubGlobal('Worker', MockWorker);
    vi.stubGlobal('OffscreenCanvas', class {});
    vi.stubGlobal('createImageBitmap', () => Promise.resolve());

    let api: ReturnType<typeof useEmoteLoader> | null = null;
    const container = document.createElement('div');
    const root = createRoot(container);
    await act(async () => {
      root.render(React.createElement(Harness, { onApi: (a) => { api = a; } }));
    });

    const worker = MockWorker.instances[0];
    expect(api!.workerRef.current).toBe(worker);

    const rejectSpy = vi.fn();
    api!.workerCallbacksRef.current.set('job-1', { resolve: vi.fn(), reject: rejectSpy });

    act(() => {
      worker.onerror?.(new ErrorEvent('error'));
    });

    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(api!.workerRef.current).toBeNull();
    expect(api!.workerCallbacksRef.current.size).toBe(0);
    expect(rejectSpy).toHaveBeenCalledTimes(1);

    root.unmount();
  });
});
