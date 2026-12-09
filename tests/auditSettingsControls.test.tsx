import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import AccessSection from '../components/settings/sections/AccessSection';
import EmotesSection from '../components/settings/sections/EmotesSection';
import { DEFAULT_SETTINGS } from '../constants';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('settings controls recovery', () => {
  let container: HTMLDivElement;
  let root: Root;
  const change = vi.fn();

  beforeEach(() => {
    change.mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function enter(input: HTMLInputElement, value: string) {
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  function click(label: string) {
    const button = Array.from(container.querySelectorAll('button')).find(b => b.textContent === label);
    expect(button).toBeDefined();
    act(() => button!.click());
  }

  it('shows recovered thresholds by level and fills missing levels when edited', () => {
    act(() => root.render(<AccessSection localSettings={{ ...DEFAULT_SETTINGS, bitsBoostThresholds: [{ bits: 70, level: 2 }] }} onChange={change} />));
    const ranges = container.querySelectorAll<HTMLInputElement>('input[type=range]');
    expect(ranges[0].value).toBe('1');
    expect(ranges[1].value).toBe('70');
    enter(ranges[4], '1500');
    expect(change).toHaveBeenLastCalledWith('bitsBoostThresholds', [
      { bits: 1, level: 1 }, { bits: 70, level: 2 }, { bits: 100, level: 3 },
      { bits: 500, level: 4 }, { bits: 1500, level: 5 },
    ]);
  });

  it('rejects bad emote URLs and oversized values without discarding the draft', () => {
    act(() => root.render(<EmotesSection localSettings={DEFAULT_SETTINGS} onChange={change} />));
    click('Add Custom Emote');
    const code = container.querySelector<HTMLInputElement>('[aria-label="Emote code"]')!;
    const url = container.querySelector<HTMLInputElement>('[aria-label="Emote image URL"]')!;
    enter(code, 'test');
    enter(url, 'invalid-url');
    click('Add Emote');
    expect(change).not.toHaveBeenCalled();
    expect(container.querySelector('[role=alert]')).not.toBeNull();
    expect(code.value).toBe('test');
    enter(url, 'https://example.com/' + 'x'.repeat(20000));
    click('Add Emote');
    expect(change).not.toHaveBeenCalled();
    enter(url, 'https://example.com/emote.png');
    click('Add Emote');
    expect(change).toHaveBeenCalledWith('customEmotes', [{ code: 'test', url: 'https://example.com/emote.png' }]);
    expect(container.querySelector('[role=alert]')).toBeNull();
  });
});
