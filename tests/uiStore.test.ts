import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUIStore } from '../stores/uiStore';

const OVERLAY_UI_HIDDEN_KEY = 'noita_overlay_ui_hidden';

describe('uiStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useUIStore.setState({
      emoteQueueVersion: 0,
      overlayUiHidden: false,
      isPointerOnPage: false,
    });
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('increments emoteQueueVersion on each call', () => {
    const start = useUIStore.getState().emoteQueueVersion;
    useUIStore.getState().incrementEmoteQueueVersion();
    useUIStore.getState().incrementEmoteQueueVersion();
    expect(useUIStore.getState().emoteQueueVersion).toBe(start + 2);
  });

  it('persists overlayUiHidden=true to localStorage', () => {
    useUIStore.getState().setOverlayUiHidden(true);
    expect(useUIStore.getState().overlayUiHidden).toBe(true);
    expect(localStorage.getItem(OVERLAY_UI_HIDDEN_KEY)).toBe('1');
  });

  it('persists overlayUiHidden=false to localStorage', () => {
    useUIStore.getState().setOverlayUiHidden(true);
    useUIStore.getState().setOverlayUiHidden(false);
    expect(useUIStore.getState().overlayUiHidden).toBe(false);
    expect(localStorage.getItem(OVERLAY_UI_HIDDEN_KEY)).toBe('0');
  });

  it.each(['1', '0', null])('hydrates overlayUiHidden from storage value %s on module initialization', async stored => {
    if (stored !== null) localStorage.setItem(OVERLAY_UI_HIDDEN_KEY, stored);
    vi.resetModules();
    const { useUIStore: fresh } = await import('../stores/uiStore');
    expect(fresh.getState().overlayUiHidden).toBe(stored === '1');
  });

  it('initializes safely when browser storage is inaccessible', async () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('denied', 'SecurityError'); });
    try {
      vi.resetModules();
      const { useUIStore: fresh } = await import('../stores/uiStore');
      expect(fresh.getState().overlayUiHidden).toBe(false);
    } finally { get.mockRestore(); }
  });

  it('toggles isPointerOnPage', () => {
    useUIStore.getState().setIsPointerOnPage(true);
    expect(useUIStore.getState().isPointerOnPage).toBe(true);
    useUIStore.getState().setIsPointerOnPage(false);
    expect(useUIStore.getState().isPointerOnPage).toBe(false);
  });
});
