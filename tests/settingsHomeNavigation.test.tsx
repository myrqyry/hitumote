import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import SettingsPanel from '../components/SettingsPanel';
import { DEFAULT_SETTINGS } from '../constants';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('settings home navigation', () => {
  let container: HTMLDivElement;
  let root: Root;
  const onOpenChange = vi.fn();

  const click = (selector: string) => {
    const button = container.querySelector<HTMLButtonElement>(selector);
    expect(button).not.toBeNull();
    act(() => button?.click());
  };

  const finishCollapse = () => {
    const page = container.querySelector<HTMLElement>('.settings-view--closing .settings-detail');
    expect(page, 'Expected the selected page to remain mounted for its return animation').not.toBeNull();
    act(() => {
      // jsdom's React animation event mapping uses the prefixed native name.
      const event = new Event('webkitAnimationEnd', { bubbles: true });
      Object.defineProperty(event, 'animationName', { value: 'settings-tile-collapse' });
      page?.dispatchEvent(event);
    });
  };

  beforeEach(() => {
    localStorage.clear();
    onOpenChange.mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(
      <SettingsPanel
        settings={{ ...DEFAULT_SETTINGS, twitchChannel: 'test-channel' }}
        onSave={vi.fn()}
        onConnect={vi.fn()}
        onDisconnect={vi.fn()}
        onConnectPlatform={vi.fn()}
        onDisconnectPlatform={vi.fn()}
        isConnected={false}
        isReconnecting={false}
        connectionStatuses={{ twitch: 'disconnected', kick: 'disconnected' }}
        connectionErrors={{ twitch: null, kick: null }}
        initialOpen={true}
        isLoading={false}
        onOpenChange={onOpenChange}
      />
    ));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('starts on a six-category home grid, with permanent inline connection controls and no overlay', () => {
    const categories = container.querySelectorAll('[data-settings-category]');
    expect(categories).toHaveLength(6);
    expect(container.querySelector('[data-settings-home]')).not.toBeNull();
    expect(container.querySelector('.settings-home__intro, [data-settings-home-heading]')).toBeNull();
    expect(container.querySelector('.settings-home__grid')?.children).toHaveLength(6);
    expect(container.querySelector('.settings-view')).toBeNull(); // No invisible second page adding blank scroll.
    expect(container.querySelector('[aria-label="Twitch channel name"]')).not.toBeNull();
    expect(container.querySelector('[data-settings-category="connection"]')).toBeNull();
    expect(container.querySelector('[data-connection-bar]')).not.toBeNull();
    expect(container.querySelector('.settings-backdrop, [data-settings-backdrop]')).toBeNull();
    expect(container.querySelector('.settings-shell--open')).not.toBeNull();
    expect(onOpenChange).toHaveBeenCalledWith(true);
  });

  it('does not force keyboard focus onto a decorative home heading on initial render', () => {
    expect(container.querySelector('h3:focus, [data-settings-home-heading]:focus')).toBeNull();
    expect(container.contains(document.activeElement)).toBe(false);
  });

  it('collapses the selected category toward its original tile before restoring the home', () => {
    click('[data-settings-category="physics"]');

    const detail = container.querySelector<HTMLElement>('[data-settings-detail-expanded]');
    expect(detail).not.toBeNull();
    click('[aria-label="Close category"]');

    // A reverse transition must exist rather than unmounting the page instantly.
    const collapsing = container.querySelector<HTMLElement>('.settings-view--closing .settings-detail');
    expect(collapsing).toBe(detail);
    expect(container.querySelector('.settings-view--closing')).not.toBeNull();
    expect(collapsing?.querySelector('.settings-detail__collapse-face .settings-home__label')?.textContent).toBe('Physics');
    expect(collapsing?.querySelector('.settings-detail__collapse-face svg')).not.toBeNull();
    expect(container.querySelector('[data-settings-home]')).toBeNull();
    expect(container.querySelector('[aria-label="Twitch channel name"]')).not.toBeNull();

    finishCollapse();

    expect(container.querySelector('[data-settings-detail-expanded]')).toBeNull();
    expect(container.querySelectorAll('[data-settings-category]')).toHaveLength(6);
    expect(document.activeElement?.getAttribute('data-settings-category')).toBe('physics');
  });

  it('opens one category at a time and returns to the same home without closing the sidebar', () => {
    click('[data-settings-category="visuals"]');
    expect(container.querySelector('[data-settings-home]')).toBeNull();
    expect(container.querySelector('[data-settings-detail-expanded]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Close settings"]')).toBeNull();
    expect(container.textContent).toContain('Color Palette');
    expect(container.querySelector('[aria-label="Twitch channel name"]')).not.toBeNull();
    expect(container.textContent).not.toContain('Processed height in internal pixels');

    click('[aria-label="Close category"]');
    finishCollapse();
    expect(container.querySelectorAll('[data-settings-category]')).toHaveLength(6);
    expect(container.querySelector('.settings-shell--open')).not.toBeNull();

    click('[data-settings-category="emotes"]');
    expect(container.textContent).toContain('Processed height in internal pixels');
    expect(container.textContent).not.toContain('Color Palette');
  });

  it('keeps connection controls mounted and unchanged when entering and closing categories', () => {
    const channel = container.querySelector<HTMLInputElement>('[aria-label="Twitch channel name"]');
    expect(channel).not.toBeNull();
    click('[data-settings-category="physics"]');
    expect(container.querySelector('[aria-label="Twitch channel name"]')).toBe(channel);
    click('[aria-label="Close category"]');
    finishCollapse();
    expect(container.querySelector('[aria-label="Twitch channel name"]')).toBe(channel);
  });

  it('shows assembled and destructed style choices as accessible grid buttons', () => {
    click('[data-settings-category="physics"]');
    const assembly = container.querySelector('[data-motion-grid="assembly"]');
    const destruct = container.querySelector('[data-motion-grid="destruct"]');
    expect(assembly).not.toBeNull();
    expect(destruct).not.toBeNull();
    expect(assembly?.querySelectorAll('button[aria-pressed]')).toHaveLength(14);
    expect(destruct?.querySelectorAll('button[aria-pressed]')).toHaveLength(20);
    expect(assembly?.querySelector('[aria-pressed="true"]')).not.toBeNull();
    expect(destruct?.querySelector('[aria-pressed="true"]')).not.toBeNull();
    // Every advertised style must have a real icon, including the long labels.
    for (const grid of [assembly, destruct]) {
      for (const button of grid?.querySelectorAll<HTMLButtonElement>('button[aria-pressed]') ?? []) {
        const icon = button.querySelector('svg[aria-hidden="true"]');
        expect(icon, `Missing icon on ${button.textContent}`).not.toBeNull();
        expect(button.textContent?.trim()).not.toBe('');
      }
    }
    expect(container.querySelector('[aria-label="Close category"]')).not.toBeNull();
  });

  it('uses Escape to back out of a category before closing the sidebar', () => {
    click('[data-settings-category="physics"]');
    act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(container.querySelector('.settings-view--closing')).not.toBeNull();
    finishCollapse();
    expect(container.querySelector('[data-settings-home]')).not.toBeNull();
    expect(container.querySelector('.settings-shell--open')).not.toBeNull();

    act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(container.querySelector('.settings-shell--open')).toBeNull();
  });
});
