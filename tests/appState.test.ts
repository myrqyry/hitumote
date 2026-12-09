import { describe, expect, it } from 'vitest';
import {
  getCanvasDimensions,
  getIsLoading,
  canUseSandbox,
  resolveReconnectingStatus,
} from '../App';
import { DEFAULT_SETTINGS } from '../constants';

describe('App state helpers', () => {
  it('allows sandbox actions only when both platforms are disconnected', () => {
    expect(canUseSandbox({twitch:'disconnected',kick:'disconnected'})).toBe(true);
    for (const status of ['connecting','connected','reconnecting','error'] as const) {
      expect(canUseSandbox({twitch:'disconnected',kick:status})).toBe(false);
    }
  });

  it('marks reconnect completion as connected regardless of previous status', () => {
    expect(resolveReconnectingStatus(false)).toBe('connected');
    expect(resolveReconnectingStatus(true)).toBe('reconnecting');
  });

  it('shows loading while any enabled platform is connecting', () => {
    expect(getIsLoading({
      statuses: { twitch: 'connected', kick: 'connecting' },
      settings: { ...DEFAULT_SETTINGS, enableTwitch: true, enableKick: true },
    })).toBe(true);

    expect(getIsLoading({
      statuses: { twitch: 'connected', kick: 'connecting' },
      settings: { ...DEFAULT_SETTINGS, enableTwitch: true, enableKick: false },
    })).toBe(false);
  });

  it('uses internal viewport dimensions while an automatic-size simulation canvas is not ready', () => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const expected = { width: Math.ceil(viewport.width / 4), height: Math.ceil(viewport.height / 4) };
    const autoSettings = { ...DEFAULT_SETTINGS, canvasWidth: 0, canvasHeight: 0 };
    expect(getCanvasDimensions(null, autoSettings)).toEqual(expected);
    const canvas = document.createElement('canvas');
    canvas.width = 0;
    canvas.height = 0;
    expect(getCanvasDimensions(canvas, autoSettings)).toEqual(expected);
  });

  it('uses the configured pixel scale for automatic and explicit dimensions', () => {
    expect(getCanvasDimensions(null, {
      ...DEFAULT_SETTINGS, canvasWidth: 0, canvasHeight: 0, screenPixelScale: 2,
    })).toEqual({ width: Math.ceil(window.innerWidth / 2), height: Math.ceil(window.innerHeight / 2) });
    expect(getCanvasDimensions(null, {
      ...DEFAULT_SETTINGS, canvasWidth: 1920, canvasHeight: 1080, screenPixelScale: 8,
    })).toEqual({ width: 240, height: 135 });
  });

  it('falls back to configured dimensions when the simulation canvas is not ready', () => {
    const canvas = document.createElement('canvas');
    canvas.width = 0;
    canvas.height = 0;

    expect(getCanvasDimensions(canvas, {
      ...DEFAULT_SETTINGS,
      canvasWidth: 1920,
      canvasHeight: 1080,
    })).toEqual({ width: 480, height: 270 });
  });
});
