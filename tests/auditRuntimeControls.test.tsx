import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FPSMonitor from '../components/FPSMonitor';
import Toast from '../components/Toast';
import { CurvePresetSelector } from '../components/settings/SettingsControls';
import { CURVE_LINEAR_FADE } from '../utils/curveEvaluator';
import MaterialsSection from '../components/settings/sections/MaterialsSection';
import type { ComponentProps } from 'react';
import TriggersSection from '../components/settings/sections/TriggersSection';
import { DEFAULT_SETTINGS } from '../constants';
import type { EventTrigger } from '../types';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('runtime and customization controls', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('updates rolling FPS averages every ten valid samples even after the window fills', () => {
    let now = 0;
    let cb: FrameRequestCallback;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (next: FrameRequestCallback) => { cb = next; return 1; });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const frame = (elapsed: number) => act(() => { now += elapsed; cb(now); });
    act(() => root.render(<FPSMonitor enabled />));
    frame(0);
    expect(host.textContent).not.toContain('Infinity');
    for (let i = 0; i < 60; i++) frame(10);
    expect(host.textContent).toContain('avg: 100');
    frame(100);
    expect(host.textContent).toContain('avg: 100');
    for (let i = 0; i < 9; i++) frame(100);
    expect(host.textContent).toContain('avg: 85');
    act(() => root.render(<FPSMonitor enabled={false} />));
    now += 100000;
    act(() => root.render(<FPSMonitor enabled />));
    for (let i = 0; i < 10; i++) frame(20);
    expect(host.textContent).toContain('avg: 50');
  });

  it('cancels reduced-motion notification timers when unmounted', () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const close = vi.fn();
    act(() => root.render(<Toast message="old" duration={100} onClose={close} />));
    act(() => root.render(null));
    act(() => vi.advanceTimersByTime(200));
    expect(close).not.toHaveBeenCalled();
  });

  it('recognizes a curve with different handles as custom and does not offer an obsolete size preset', () => {
    const value = { points: [{ ...CURVE_LINEAR_FADE.points[0], handleOut: [0, 0.7] as [number, number] }, CURVE_LINEAR_FADE.points[1]] };
    act(() => root.render(<CurvePresetSelector label="Opacity" value={value} onChange={vi.fn()} />));
    const select = host.querySelector('select')!;
    expect(select.value).toBe('custom');
    expect(select.selectedOptions[0].textContent).toContain('Custom');
    expect(select.querySelector('[value="bounce_size"]')).toBeNull();
  });

  it('shows optional trigger inputs as controlled fields with the effective runtime defaults', () => {
    const trigger: EventTrigger = { id: 'imported', enabled: true, type: 'cheer', action: { type: 'text' } };
    const change = vi.fn();
    const settings = { ...DEFAULT_SETTINGS, eventTriggers: [trigger] };
    act(() => root.render(<TriggersSection localSettings={settings} onChange={change} />));
    const header = [...host.querySelectorAll('span')].find(el => el.textContent === 'cheer')!;
    act(() => header.click());
    expect(host.textContent).not.toContain('undefined+ bits');
    const input = host.querySelector<HTMLInputElement>('input[name="minBits"]')!;
    expect(input.value).toBe('');
    expect(host.querySelector<HTMLInputElement>('input[name="triggerText"]')!.value).toBe('');
    expect(host.querySelector('select')!.value).toBe('magnetic');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    act(() => {
      set.call(input, '100');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(change).toHaveBeenLastCalledWith('eventTriggers', [{...trigger, minBits: 100}]);
    act(() => root.render(<TriggersSection localSettings={{...settings, eventTriggers: [{...trigger, minBits: 100}]}} onChange={change} />));
    expect(errors.mock.calls.flat().join(' ')).not.toContain('uncontrolled');
    act(() => {
      set.call(input, '');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(change).toHaveBeenLastCalledWith('eventTriggers', [{...trigger, minBits: undefined}]);
  });

  it('uses inherited acid reactivity and displays staged material names', () => {
    const patch = vi.fn();
    const props: ComponentProps<typeof MaterialsSection> = {
      materialOptions: ['wood', 'water'], effectOptions: [],
      selectedMaterial: 'wood', selectedMaterialCustomization: { name: 'Timber' },
      reactionSource: 'wood', reactionTarget: 'water', reactionElem1: 'unchanged', reactionElem2: 'unchanged',
      reactionEffect1: '', reactionEffect2: '', customizationFileInputRef: { current: null },
      onSelectedMaterialChange: vi.fn(), onSelectedMaterialCustomizationChange: patch,
      onExport: vi.fn(), onImportClick: vi.fn(), onImport: async () => {},
      onReactionSourceChange: vi.fn(), onReactionTargetChange: vi.fn(), onReactionElem1Change: vi.fn(),
      onReactionElem2Change: vi.fn(), onReactionEffect1Change: vi.fn(), onReactionEffect2Change: vi.fn(),
      onSaveReactionOverride: vi.fn(), onClearReactionOverride: vi.fn(), hasPendingOverrides: true, onApplyOverrides: vi.fn(),
    };
    act(() => root.render(<MaterialsSection {...props} />));
    const toggle = host.querySelector('[aria-label="Toggle acid reactivity"]') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(host.querySelector('#material-select option[value="wood"]')!.textContent).toBe('Timber');
    act(() => toggle.click());
    expect(patch).toHaveBeenCalledWith({ acidReactive: false });
  });
});
