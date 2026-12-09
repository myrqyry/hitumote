import { beforeEach, describe, expect, it } from 'vitest';
import { useConnectionStore } from '../stores/connectionStore';

describe('connectionStore', () => {
  beforeEach(() => {
    useConnectionStore.setState({
      connectionStatuses: { twitch: 'disconnected', kick: 'disconnected' },
      connectionErrors: { twitch: null, kick: null },
    });
  });

  it('updates only the targeted platform status', () => {
    useConnectionStore.getState().setConnecting('twitch');
    expect(useConnectionStore.getState().connectionStatuses).toEqual({
      twitch: 'connecting',
      kick: 'disconnected',
    });
  });

  it('clears error when transitioning to connected', () => {
    useConnectionStore.getState().setError('kick', 'boom');
    expect(useConnectionStore.getState().connectionErrors.kick).toBe('boom');

    useConnectionStore.getState().setConnected('kick');
    expect(useConnectionStore.getState().connectionStatuses.kick).toBe('connected');
    expect(useConnectionStore.getState().connectionErrors.kick).toBeNull();
  });

  it('clears error when transitioning to disconnected', () => {
    useConnectionStore.getState().setError('twitch', 'boom');
    useConnectionStore.getState().setDisconnected('twitch');
    expect(useConnectionStore.getState().connectionErrors.twitch).toBeNull();
  });

  it('preserves error when transitioning to connecting or reconnecting (intentional)', () => {
    useConnectionStore.getState().setError('twitch', 'boom');

    useConnectionStore.getState().setConnecting('twitch');
    expect(useConnectionStore.getState().connectionErrors.twitch).toBe('boom');

    useConnectionStore.getState().setReconnecting('twitch');
    expect(useConnectionStore.getState().connectionErrors.twitch).toBe('boom');
  });

  it('records error message and sets status to error', () => {
    useConnectionStore.getState().setError('kick', 'rate limited');
    expect(useConnectionStore.getState().connectionStatuses.kick).toBe('error');
    expect(useConnectionStore.getState().connectionErrors.kick).toBe('rate limited');
  });

  it('clearError clears a single platform error without touching status', () => {
    useConnectionStore.getState().setError('kick', 'boom');
    const before = useConnectionStore.getState().connectionStatuses.kick;
    useConnectionStore.getState().clearError('kick');
    expect(useConnectionStore.getState().connectionErrors.kick).toBeNull();
    expect(useConnectionStore.getState().connectionStatuses.kick).toBe(before);
  });

  it('disconnectAll resets both platforms to disconnected with no errors', () => {
    useConnectionStore.getState().setError('twitch', 'a');
    useConnectionStore.getState().setError('kick', 'b');
    useConnectionStore.getState().disconnectAll();
    expect(useConnectionStore.getState().connectionStatuses).toEqual({
      twitch: 'disconnected',
      kick: 'disconnected',
    });
    expect(useConnectionStore.getState().connectionErrors).toEqual({
      twitch: null,
      kick: null,
    });
  });
});
