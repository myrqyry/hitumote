import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ConnectionStrip from '../components/settings/ConnectionStrip';
import type { ChatPlatform, ConnectionStatus } from '../types';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('connection header direct actions', () => {
  let host: HTMLDivElement;
  let root: Root;
  let statuses: Record<ChatPlatform, ConnectionStatus>;
  let channels: Record<ChatPlatform, string>;
  const connect = vi.fn();
  const disconnect = vi.fn();
  const change = vi.fn();

  const render = () => act(() => root.render(
    <ConnectionStrip
      twitchChannel={channels.twitch}
      kickChannel={channels.kick}
      statuses={statuses}
      errors={{ twitch: null, kick: null }}
      onChannel={change}
      onConnect={connect}
      onDisconnect={disconnect}
      onClose={vi.fn()}
      showClose={true}
    />
  ));

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    statuses = { twitch: 'disconnected', kick: 'disconnected' };
    channels = { twitch: 'first', kick: 'second' };
    connect.mockReset();
    disconnect.mockReset();
    change.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const button = (label: string) => {
    const element = host.querySelector<HTMLButtonElement>('[aria-label="' + label + '"]');
    expect(element).not.toBeNull();
    return element!;
  };

  it('embeds separate connect actions inside editable fields without checkboxes or Go Live', () => {
    render();
    expect(host.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
    expect(host.textContent).not.toContain('Go Live');
    expect(host.querySelectorAll('.settings-connection-strip__field button')).toHaveLength(2);

    act(() => button('Connect Twitch').click());
    expect(connect).toHaveBeenCalledExactlyOnceWith('twitch', 'first');
    expect(disconnect).not.toHaveBeenCalled();

    act(() => button('Connect Kick').click());
    expect(connect).toHaveBeenCalledWith('kick', 'second');
  });

  it('allows empty channels to be edited but never connects without a channel', () => {
    channels.kick = '   ';
    render();
    expect(host.querySelector<HTMLInputElement>('[aria-label="Kick channel name"]')?.disabled).toBe(false);
    expect(button('Connect Kick').disabled).toBe(true);
    expect(button('Connect Twitch').disabled).toBe(false);
  });

  it('displays independent disconnect and connecting/cancel states', () => {
    statuses.twitch = 'connected';
    statuses.kick = 'connecting';
    render();
    expect(button('Disconnect Twitch').disabled).toBe(false);
    expect(button('Cancel Kick connection').disabled).toBe(false);

    act(() => button('Disconnect Twitch').click());
    expect(disconnect).toHaveBeenCalledExactlyOnceWith('twitch');
    expect(connect).not.toHaveBeenCalled();

    act(() => button('Cancel Kick connection').click());
    expect(disconnect).toHaveBeenCalledWith('kick');

    statuses = { twitch: 'reconnecting', kick: 'error' };
    render();
    expect(button('Disconnect Twitch')).not.toBeNull();
    expect(button('Retry Kick')).not.toBeNull();
  });
});
