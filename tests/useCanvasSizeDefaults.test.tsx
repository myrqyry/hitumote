import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useCanvasSize } from '../components/hooks/useCanvasSize';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('viewport-following first-run canvas', () => {
  let root: Root | undefined;
  let host: HTMLDivElement | undefined;
  afterEach(() => {
    if (root) act(() => root?.unmount());
    host?.remove();
    root = undefined;
    host = undefined;
    vi.unstubAllGlobals();
  });

  it('tracks OBS browser viewport resizes at 4x downsample', () => {
    vi.stubGlobal('innerWidth', 1920);
    vi.stubGlobal('innerHeight', 1080);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const Probe = ({ width = 0, height = 0 }: { width?: number; height?: number }) => {
      const size = useCanvasSize(width, height);
      return <output data-testid="size">{size.width}x{size.height}</output>;
    };
    act(() => root?.render(<Probe />));
    expect(host.textContent).toBe('480x270');
    vi.stubGlobal('innerWidth', 1280);
    vi.stubGlobal('innerHeight', 720);
    act(() => window.dispatchEvent(new Event('resize')));
    expect(host.textContent).toBe('320x180');
    act(() => root?.render(<Probe width={640} height={480} />));
    expect(host.textContent).toBe('160x120');
    vi.stubGlobal('innerWidth', 2560);
    act(() => window.dispatchEvent(new Event('resize')));
    expect(host.textContent).toBe('160x120');
  });
});