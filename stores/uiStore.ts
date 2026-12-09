import { create } from 'zustand';

const OVERLAY_UI_HIDDEN_KEY = 'noita_overlay_ui_hidden';

function loadOverlayHidden(): boolean {
  try {
    return localStorage.getItem(OVERLAY_UI_HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

interface UIState {
  emoteQueueVersion: number;
  overlayUiHidden: boolean;
  isPointerOnPage: boolean;
  incrementEmoteQueueVersion: () => void;
  setOverlayUiHidden: (hidden: boolean) => void;
  setIsPointerOnPage: (value: boolean) => void;
}

export const useUIStore = create<UIState>()((set) => ({
  emoteQueueVersion: 0,
  overlayUiHidden: loadOverlayHidden(),
  isPointerOnPage: false,
  incrementEmoteQueueVersion: () => set((state) => ({ emoteQueueVersion: state.emoteQueueVersion + 1 })),
  setOverlayUiHidden: (hidden) => {
    try {
      localStorage.setItem(OVERLAY_UI_HIDDEN_KEY, hidden ? '1' : '0');
    } catch {
      console.warn('[uiStore] localStorage unavailable — overlay UI hide preference will not persist across reloads.');
    }
    set({ overlayUiHidden: hidden });
  },
  setIsPointerOnPage: (value) => set({ isPointerOnPage: value }),
}));

// Selectors
export const selectEmoteQueueVersion = (s: UIState) => s.emoteQueueVersion;
