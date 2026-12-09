import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import SettingsPanel from '../components/SettingsPanel';
import { DEFAULT_SETTINGS } from '../constants';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('settings menu redesign', () => {
  let container: HTMLDivElement;
  let root: Root;
  const onSave = vi.fn();
  const onConnect = vi.fn();

  const renderPanel = () => {
    act(() => {
      root.render(
        <SettingsPanel
          settings={{ ...DEFAULT_SETTINGS, twitchChannel: 'test-channel' }}
          onSave={onSave}
          onConnect={onConnect}
          onDisconnect={vi.fn()}
          onConnectPlatform={onConnect}
          onDisconnectPlatform={vi.fn()}
          isConnected={false}
          isReconnecting={false}
          connectionStatuses={{ twitch: 'disconnected', kick: 'disconnected' }}
          connectionErrors={{ twitch: null, kick: null }}
          initialOpen={true}
          isLoading={false}
        />
      );
    });
  };

  const clickButton = (text: string) => {
    const button = Array.from(container.querySelectorAll('button')).find((node) =>
      node.textContent?.includes(text)
    );
    expect(button).toBeDefined();
    act(() => button?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  };

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    onSave.mockReset();
    onConnect.mockReset();
    localStorage.clear();
    renderPanel();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  it('keeps connection edits as a local draft until the user connects', () => {
    const input = container.querySelector<HTMLInputElement>('[aria-label="Twitch channel name"]');
    expect(input).not.toBeNull();

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )?.set;
      setter?.call(input, 'xqc');
      input?.dispatchEvent(new Event('input', { bubbles: true }));
    });

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(onSave).not.toHaveBeenCalled();
    expect(onConnect).not.toHaveBeenCalled();

    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Connect Twitch"]')?.click());
    expect(onConnect).toHaveBeenCalledWith('twitch', 'xqc', expect.objectContaining({ twitchChannel: 'xqc' }));
  });

  it('shows each platform and its own connection action without enable checkboxes', () => {
    expect(container.querySelectorAll('[data-connection-bar] input[type="checkbox"]')).toHaveLength(0);
    expect(container.querySelector('[aria-label="Twitch channel name"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Kick channel name"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Connect Twitch"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Connect Kick"]')).not.toBeNull();
    expect(container.textContent).not.toContain('Go Live');
  });

  it('uses six top-level category tiles without a connection category', () => {
    const topLabels = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[data-settings-category]')
    ).map((button) => button.textContent?.trim());

    expect(topLabels).toEqual([
      expect.stringContaining('Emotes'),
      expect.stringContaining('Physics'),
      expect.stringContaining('Visuals'),
      expect.stringContaining('Access'),
      expect.stringContaining('Triggers'),
      expect.stringContaining('Advanced'),
    ]);
  });

  it('moves complex material and curve editors under Advanced', () => {
    clickButton('Advanced');

    expect(container.textContent).toContain('Material Overrides');
    expect(container.textContent).toContain('Remain Curves');
    expect(container.textContent).toContain('Prefer WebGPU');
    expect(container.textContent).not.toContain('Animation Sampling');
    expect(container.textContent).not.toContain('Advanced Material Detection');
    expect(container.textContent).not.toContain('Holiday Hats');
  });

  it('lets the user choose the screen pixel scale independently of processed emote height', () => {
    clickButton('Emotes');

    expect(container.textContent).toContain('Screen Pixel Scale');
    expect(container.textContent).toContain('Processed height in internal pixels');
    expect(container.textContent).not.toContain('×4 on screen');
  });

  it('hides custom emote controls until requested', () => {
    clickButton('Emotes');

    expect(container.textContent).not.toContain('Image URL');
    clickButton('Add Custom Emote');
    expect(container.textContent).toContain('Image URL');
  });

  it('removes redundant preview background and particle-shape controls from normal visuals', () => {
    clickButton('Visuals');

    expect(container.textContent).not.toContain('Preview Background');
    expect(container.textContent).not.toContain('Particle Shape');
  });

  it('does not expose a global destruct-time control because breakup lifetime is material-driven', () => {
    clickButton('Physics');

    expect(container.textContent).not.toContain('Destruct Time');
  });

  it('exposes all five Bits Boost thresholds', () => {
    clickButton('Access');

    expect(container.textContent).toContain('500 bit level');
    expect(container.textContent).toContain('1000 bit level');
  });

  it('shows trail cost in the visuals hint instead of hiding the renderer budget', () => {
    clickButton('Visuals');

    expect(container.textContent).toContain('48,000');
    expect(container.textContent).toContain('50,000');
  });

  it('renders a color preview for every theme choice', () => {
    clickButton('Visuals');

    const previews = container.querySelectorAll('[data-theme-preview]');
    expect(previews.length).toBeGreaterThanOrEqual(12);
  });
});
