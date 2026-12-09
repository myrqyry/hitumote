import { create } from 'zustand';
import type { ChatPlatform, ConnectionStatus } from '../types';

interface ConnectionState {
  connectionStatuses: Record<ChatPlatform, ConnectionStatus>;
  connectionErrors: Record<ChatPlatform, string | null>;
  setConnecting: (platform: ChatPlatform) => void;
  setConnected: (platform: ChatPlatform) => void;
  setDisconnected: (platform: ChatPlatform) => void;
  setReconnecting: (platform: ChatPlatform) => void;
  setError: (platform: ChatPlatform, error: string) => void;
  clearError: (platform: ChatPlatform) => void;
  disconnectAll: () => void;
}

function statusUpdater(
  prev: Record<ChatPlatform, ConnectionStatus>,
  platform: ChatPlatform,
  status: ConnectionStatus,
): Record<ChatPlatform, ConnectionStatus> {
  return { ...prev, [platform]: status };
}

function clearErrorField(
  prev: Record<ChatPlatform, string | null>,
  platform: ChatPlatform,
): Record<ChatPlatform, string | null> {
  return { ...prev, [platform]: null };
}

const INITIAL_STATUSES: Record<ChatPlatform, ConnectionStatus> = {
  twitch: 'disconnected',
  kick: 'disconnected',
};

const INITIAL_ERRORS: Record<ChatPlatform, null> = {
  twitch: null,
  kick: null,
};

export const useConnectionStore = create<ConnectionState>()((set) => ({
  connectionStatuses: { ...INITIAL_STATUSES },
  connectionErrors: { ...INITIAL_ERRORS },
  // Keep the last error visible while a retry is in progress; success or disconnect clears it.
  setConnecting: (platform) => set((state) => ({
    connectionStatuses: statusUpdater(state.connectionStatuses, platform, 'connecting'),
  })),
  setConnected: (platform) => set((state) => ({
    connectionStatuses: statusUpdater(state.connectionStatuses, platform, 'connected'),
    connectionErrors: clearErrorField(state.connectionErrors, platform),
  })),
  setDisconnected: (platform) => set((state) => ({
    connectionStatuses: statusUpdater(state.connectionStatuses, platform, 'disconnected'),
    connectionErrors: clearErrorField(state.connectionErrors, platform),
  })),
  setReconnecting: (platform) => set((state) => ({
    connectionStatuses: statusUpdater(state.connectionStatuses, platform, 'reconnecting'),
  })),
  setError: (platform, error) => set((state) => ({
    connectionStatuses: statusUpdater(state.connectionStatuses, platform, 'error'),
    connectionErrors: { ...state.connectionErrors, [platform]: error },
  })),
  clearError: (platform) => set((state) => ({
    connectionErrors: clearErrorField(state.connectionErrors, platform),
  })),
  disconnectAll: () => set({
    connectionStatuses: { ...INITIAL_STATUSES },
    connectionErrors: { ...INITIAL_ERRORS },
  }),
}));

// Selectors
export const selectTwitchStatus = (s: ConnectionState) => s.connectionStatuses.twitch;
export const selectKickStatus = (s: ConnectionState) => s.connectionStatuses.kick;
export const selectTwitchError = (s: ConnectionState) => s.connectionErrors.twitch;
export const selectKickError = (s: ConnectionState) => s.connectionErrors.kick;
