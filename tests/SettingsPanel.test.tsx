import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import SettingsPanel from '../components/SettingsPanel';
import { DEFAULT_SETTINGS } from '../constants';
import type { Root } from 'react-dom/client';
import type { AppSettings } from '../types';
import { getReactionDef, clearReactionOverrides, clearMaterialCustomizations } from '../utils/materialRegistry';
import { MATERIAL_CUSTOMIZATION_STORAGE_KEY } from '../utils/materialCustomization';

// React 19 uses this flag to silence act environment warnings in tests.
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('SettingsPanel', () => {
  let container: HTMLDivElement;
  let root: Root;
  let settings: AppSettings;
  const onSave = vi.fn();
  const onConnect = vi.fn();
  const onPreviewBreakout = vi.fn();
  const onSandboxAction = vi.fn(() => true);
  const onPreviewTrigger = vi.fn(() => true);

  const clickButtonByText = (text: string) => {
    const button = Array.from(container.querySelectorAll('button')).find((candidate) =>
      candidate.textContent?.includes(text)
    );

    expect(button).toBeDefined();

    act(() => {
      button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    settings = { ...DEFAULT_SETTINGS, twitchChannel: 'test-channel' };
    localStorage.clear();
    clearReactionOverrides();
    clearMaterialCustomizations();
    onSave.mockClear();
    onConnect.mockClear();
    onPreviewBreakout.mockClear();
    onSandboxAction.mockClear();
    onPreviewTrigger.mockClear();

    act(() => {
      root.render(
        <SettingsPanel
          settings={settings}
          onSave={onSave}
          onPreviewBreakout={onPreviewBreakout}
          onSandboxAction={onSandboxAction}
          onPreviewTrigger={onPreviewTrigger}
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
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    clearReactionOverrides();
    clearMaterialCustomizations();
  });

  it('runs local sandbox actions without saving settings or connecting to chat', () => {
    clickButtonByText('Triggers');
    clickButtonByText('Spawn Sample Emote');
    expect(onSandboxAction).toHaveBeenCalledWith({ type: 'emote', index: 0 });
    clickButtonByText('Drop Material');
    expect(onSandboxAction).toHaveBeenCalledWith({ type: 'material', material: 'water' });
    clickButtonByText('Test Explosion');
    expect(onSandboxAction).toHaveBeenCalledWith({ type: 'explosion' });
    expect(onSave).not.toHaveBeenCalled();
    expect(onConnect).not.toHaveBeenCalled();
  });

  it('previews the current trigger draft with the configured action', () => {
    clickButtonByText('Triggers');
    clickButtonByText('Add Trigger');
    clickButtonByText('command');
    clickButtonByText('Preview Trigger');
    expect(onPreviewTrigger).toHaveBeenCalledWith(expect.objectContaining({
      type: 'command', action: expect.objectContaining({ type: 'text', text: 'HYPE' }),
    }));
    expect(onConnect).not.toHaveBeenCalled();
  });

  it('applies staged reaction overrides independently of an engine restart', () => {
    clickButtonByText('Advanced');
    const apply = () => Array.from(container.querySelectorAll('button')).find(b=>b.textContent?.includes('Apply Overrides')) as HTMLButtonElement;
    expect(apply()?.disabled).toBe(true);
    const select=container.querySelector<HTMLSelectElement>('#reaction-source-result')!;
    expect(select).not.toBeNull();
    act(()=>{ select.value='gold'; select.dispatchEvent(new Event('change',{bubbles:true})); });
    clickButtonByText('Save Override');
    expect(getReactionDef('water','lava')?.elem1).toBe('rock');
    expect(localStorage.getItem(MATERIAL_CUSTOMIZATION_STORAGE_KEY)).toBeNull();
    expect(apply()?.disabled).toBe(false);
    clickButtonByText('Apply Overrides');
    expect(getReactionDef('water','lava')?.elem1).toBe('gold');
    expect(JSON.parse(localStorage.getItem(MATERIAL_CUSTOMIZATION_STORAGE_KEY)!).reactions[0].reaction.elem1).toBe('gold');
    expect(onSave).not.toHaveBeenCalled();
    expect(apply()?.disabled).toBe(true);
    clickButtonByText('Clear Override');
    expect(getReactionDef('water','lava')?.elem1).toBe('gold');
    clickButtonByText('Apply Overrides');
    expect(getReactionDef('water','lava')?.elem1).toBe('rock');
  });

  it('persists defaults immediately when resetting', () => {
    clickButtonByText('Advanced');
    clickButtonByText('Reset');

    expect(onSave).toHaveBeenCalledWith(DEFAULT_SETTINGS);
  });

  it('uses a full-height sliding sidebar without covering the preview with a backdrop', () => {
    const shell = container.querySelector('.settings-shell');
    expect(shell).not.toBeNull();
    expect(shell?.classList.contains('settings-shell--open')).toBe(true);
    expect(shell?.getAttribute('aria-hidden')).toBe('false');
    expect(container.querySelector('.settings-shell__panel')).not.toBeNull();
    act(() => {
      container.querySelector<HTMLButtonElement>('[aria-label="Close settings"]')?.click();
    });
    expect(shell?.classList.contains('settings-shell--open')).toBe(false);
    expect(shell?.getAttribute('aria-hidden')).toBe('true');
  });

  it('shows the compact top-level sections in the sidebar', () => {
    expect(container.querySelector('[data-connection-bar]')).not.toBeNull();
    expect(container.textContent).toContain('Emotes');
    expect(container.textContent).toContain('Physics');
    expect(container.textContent).toContain('Visuals');
    expect(container.textContent).toContain('Access');
    expect(container.textContent).toContain('Triggers');
    expect(container.textContent).toContain('Advanced');
    expect(container.textContent).not.toContain('Actions');
  });

  it('starts the actual Breakout preview without sending a chat command', () => {
    clickButtonByText('Triggers');
    clickButtonByText('Preview Breakout');
    expect(onPreviewBreakout).toHaveBeenCalledTimes(1);
    expect(onConnect).not.toHaveBeenCalled();
  });

  it('switches to the Emotes tab when clicked', () => {
    clickButtonByText('Emotes');

    expect(container.textContent).toContain('Emote Detail');
    expect(container.textContent).toContain('Max Copies per Message');
  });

  it('does not render invariant core flags body while collapsed', () => {
    clickButtonByText('Visuals');
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Close category"]')?.click());
    // Closing now plays the reverse tile animation before remounting the grid.
    const page = container.querySelector('.settings-view--closing .settings-detail');
    expect(page).not.toBeNull();
    act(() => {
      const event = new Event('webkitAnimationEnd', { bubbles: true });
      Object.defineProperty(event, 'animationName', { value: 'settings-tile-collapse' });
      page?.dispatchEvent(event);
    });
    clickButtonByText('Access');

    expect(container.textContent).not.toContain('7TV Overlay Layering');
  });

  it('keeps pixel tuning controls inside the visuals section', () => {
    clickButtonByText('Visuals');

    expect(container.textContent).toContain('Trail Length');
    expect(container.textContent).toContain('Color Palette');
    expect(container.textContent).toContain('Dithering');
    expect(container.textContent).not.toContain('Particle Shape');
  });

  it('uses a grid for assembly styles', () => {
    clickButtonByText('Physics');

    expect(container.querySelector('[data-motion-grid="assembly"]')).not.toBeNull();
  });

  it('shows ambient emission levels independently of bloom and reaction intensity', () => {
    clickButtonByText('Advanced');
    const select = container.querySelector<HTMLSelectElement>('#ambient-emission-level');
    expect(select).not.toBeNull();
    expect(Array.from(select?.options ?? []).map(option => option.value)).toEqual(['off', 'low', 'medium', 'high']);
    expect(select?.value).toBe('low');
    expect(container.textContent).toContain('tier 8 none');
  });

  it('hides advanced curves until expanded', () => {
    clickButtonByText('Advanced');

    expect(container.textContent).toContain('Remain Curves');
    expect(container.textContent).not.toContain('Fade Size Curve');
    expect(container.textContent).not.toContain('Remain Size');
  });

  it('returns to the category home after remount instead of reopening a stale section', () => {
    localStorage.setItem('noita-settings-panel-section', 'visuals');

    act(() => {
      root.unmount();
    });

    act(() => {
      root = createRoot(container);
      root.render(
        <SettingsPanel
          settings={settings}
          onSave={onSave}
          onPreviewBreakout={onPreviewBreakout}
          onSandboxAction={onSandboxAction}
          onPreviewTrigger={onPreviewTrigger}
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

    expect(container.querySelector('[data-settings-home]')).not.toBeNull();
    expect(container.querySelector('[data-settings-detail-heading]')).toBeNull();
  });

  it('closes the panel on Escape', () => {
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });

    expect(container.querySelector('.settings-shell--open')).toBeNull();
  });

  it('invokes the Twitch field connection with its channel draft', () => {
    settings = {
      ...settings,
      advancedMaterialDetection: false,
    };

    act(() => {
      root.render(
        <SettingsPanel
          settings={settings}
          onSave={onSave}
          onPreviewBreakout={onPreviewBreakout}
          onSandboxAction={onSandboxAction}
          onPreviewTrigger={onPreviewTrigger}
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

    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Connect Twitch"]')?.click());
    expect(onConnect).toHaveBeenCalledWith('twitch', 'test-channel', expect.objectContaining({ twitchChannel: 'test-channel' }));
  });

  it('keeps renderer controls under Advanced instead of a separate Renderer tab', () => {
    settings = {
      ...settings,
      advancedMaterialDetection: false,
    };

    act(() => {
      root.render(
        <SettingsPanel
          settings={settings}
          onSave={onSave}
          onPreviewBreakout={onPreviewBreakout}
          onSandboxAction={onSandboxAction}
          onPreviewTrigger={onPreviewTrigger}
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

    clickButtonByText('Advanced');

    expect(container.textContent).toContain('Canvas');
    expect(container.textContent).toContain('Width');
    expect(container.textContent).toContain('Height');
    expect(container.textContent).not.toContain('Renderer');
  });
});
