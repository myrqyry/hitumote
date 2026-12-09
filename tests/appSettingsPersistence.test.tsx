import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import App from '../App';
import { useSettingsStore } from '../stores/settingsStore';
import { useUIStore } from '../stores/uiStore';
import { useConnectionStore } from '../stores/connectionStore';
import type { AppSettings, QueuedEmoteCluster, SandboxAction } from '../types';
import type { ParticleSystem } from '../utils/physicsEngine';
import { DEFAULT_SETTINGS } from '../constants';
import { loadSettings, SETTINGS_KEY } from '../utils/settingsPersistence';

const mockState = vi.hoisted(() => ({
  latestSettings: null as AppSettings | null,
  sandbox: null as ((action: SandboxAction) => boolean) | null,
  canvasProps: null as {systemRef:{current:ParticleSystem|null};emoteQueueRef:{current:QueuedEmoteCluster[]};onQueueProcessed:(item:QueuedEmoteCluster)=>void;resetSceneReceiptsRef?:{current:(()=>void)|null}} | null,
  twitchConnect: vi.fn(async (): Promise<(() => Promise<void>) | undefined> => undefined),
  kickConnect: vi.fn(async (): Promise<(() => Promise<void>) | undefined> => undefined),
  latestConnectPlatform: null as ((platform: 'twitch' | 'kick', channel: string, drafts?: Pick<AppSettings, 'twitchChannel' | 'kickChannel'>) => Promise<void>) | null,
  latestDisconnectPlatform: null as ((platform: 'twitch' | 'kick', drafts?: Pick<AppSettings, 'twitchChannel' | 'kickChannel'>) => Promise<void>) | null,
  latestShowTrigger: false,
  latestOnOpenChange: null as ((open: boolean) => void) | null,
}));

vi.mock('../components/SettingsPanel', () => ({
  default: ({
    settings, onSave, onConnectPlatform, onDisconnectPlatform, showTrigger, onOpenChange, onSandboxAction,
  }: {
    settings: AppSettings;
    onSandboxAction: (action: SandboxAction) => boolean;
    onSave: (settings: AppSettings) => void;
    onConnectPlatform: (platform: 'twitch' | 'kick', channel: string, drafts?: Pick<AppSettings, 'twitchChannel' | 'kickChannel'>) => Promise<void>;
    onDisconnectPlatform: (platform: 'twitch' | 'kick', drafts?: Pick<AppSettings, 'twitchChannel' | 'kickChannel'>) => Promise<void>;
    showTrigger: boolean;
    onOpenChange: (open: boolean) => void;
  }) => {
    mockState.latestSettings = settings;
    mockState.sandbox = onSandboxAction;
    mockState.latestConnectPlatform = onConnectPlatform;
    mockState.latestDisconnectPlatform = onDisconnectPlatform;
    mockState.latestShowTrigger = showTrigger;
    mockState.latestOnOpenChange = onOpenChange;

    return (
      <button
        type="button"
        onClick={() => onSave({
          ...settings,
          advancedMaterialDetection: false,
        })}
      >
        Save unsafe settings
      </button>
    );
  },
}));

vi.mock('../components/FPSMonitor', () => ({
  default: () => null,
}));

vi.mock('../components/ErrorBoundary', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../components/R3FCanvas', () => ({
  default: (props: typeof mockState.canvasProps) => {mockState.canvasProps=props;return null;},
}));

vi.mock('../services/twitchService', () => ({
  connectToChat: mockState.twitchConnect,
}));

vi.mock('../services/kickService', () => ({
  connectToKickChat: mockState.kickConnect,
}));

vi.mock('../utils/materialCustomization', () => ({
  applyMaterialCustomizationState: vi.fn(),
  loadMaterialCustomizationState: vi.fn(() => null),
}));

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('App settings persistence', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    localStorage.clear();
    useUIStore.setState({ overlayUiHidden: false, isPointerOnPage: false });
    mockState.latestSettings = null;
    mockState.canvasProps = null;
    mockState.sandbox = null;
    mockState.twitchConnect.mockClear();
    mockState.latestConnectPlatform = null;
    mockState.latestDisconnectPlatform = null;
    mockState.latestShowTrigger = false;
    mockState.latestOnOpenChange = null;
    mockState.kickConnect.mockClear();
    useConnectionStore.getState().disconnectAll();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    localStorage.clear();
    mockState.latestSettings = null;
  });

  it('retires the offline sandbox once before connecting, preserving queued live items', async () => {
    useSettingsStore.setState({settings:{...DEFAULT_SETTINGS,twitchChannel:'',kickChannel:''}});
    await act(async()=>{root.render(<App/>);});
    const props=mockState.canvasProps!;
    const clear=vi.fn();
    const resetReceipts=vi.fn();
    props.resetSceneReceiptsRef!.current=resetReceipts;
    props.systemRef.current={clearActiveParticles:clear} as unknown as ParticleSystem;
    act(()=>{expect(mockState.sandbox!({type:'emote',index:0})).toBe(true);});
    const preview=props.emoteQueueRef.current[0];
    expect(preview.preview).toBe(true);
    const live:QueuedEmoteCluster={id:'live',base:{id:'preview-shared',code:'live',url:'/live.svg',provider:'custom',zeroWidth:false},overlays:[]};
    props.emoteQueueRef.current.push(live);
    await act(async()=>{await mockState.latestConnectPlatform!('twitch','first');});
    expect(clear).toHaveBeenCalledTimes(1);
    expect(props.emoteQueueRef.current).toEqual([live]);
    expect(resetReceipts).toHaveBeenCalledTimes(1);
    act(()=>props.onQueueProcessed(preview));
    expect(props.emoteQueueRef.current).toEqual([live]);
    expect(mockState.sandbox!({type:'emote',index:0})).toBe(false);
    await act(async()=>{await mockState.latestConnectPlatform!('kick','second');});
    expect(clear).toHaveBeenCalledTimes(1);
    expect(resetReceipts).toHaveBeenCalledTimes(1);
    expect(props.emoteQueueRef.current).toEqual([live]);
    act(()=>props.onQueueProcessed(live));
    expect(props.emoteQueueRef.current).toEqual([]);
  });

  it('reveals settings after a mobile screen tap, even after pointerleave, then hides when idle', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, twitchChannel: 'saved-channel' } });
    await act(async () => {
      root.render(<App />);
      await Promise.resolve();
    });
    expect(mockState.latestShowTrigger).toBe(false);

    vi.useFakeTimers();
    try {
      act(() => document.dispatchEvent(new Event('touchstart', { bubbles: true })));
      expect(mockState.latestShowTrigger).toBe(true);

      // Touch browsers dispatch pointerleave after the tap, unlike a hovering mouse.
      act(() => document.dispatchEvent(new Event('pointerleave', { bubbles: true })));
      expect(mockState.latestShowTrigger).toBe(true);

      act(() => vi.advanceTimersByTime(5900));
      expect(mockState.latestShowTrigger).toBe(true);
      act(() => vi.advanceTimersByTime(200));
      expect(mockState.latestShowTrigger).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('extends the temporary cog reveal with repeated taps', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, twitchChannel: 'saved-channel' } });
    await act(async () => {
      root.render(<App />);
      await Promise.resolve();
    });
    vi.useFakeTimers();
    try {
      act(() => document.dispatchEvent(new Event('touchstart', { bubbles: true })));
      act(() => vi.advanceTimersByTime(4000));
      act(() => document.dispatchEvent(new Event('touchstart', { bubbles: true })));
      act(() => vi.advanceTimersByTime(4000));
      expect(mockState.latestShowTrigger).toBe(true);
      act(() => vi.advanceTimersByTime(2100));
      expect(mockState.latestShowTrigger).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not show the settings cog while clean preview mode hides all controls', async () => {
    useUIStore.getState().setOverlayUiHidden(true);
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, twitchChannel: 'saved-channel' } });
    await act(async () => {
      root.render(<App />);
      await Promise.resolve();
    });
    act(() => document.dispatchEvent(new Event('touchstart', { bubbles: true })));
    expect(mockState.latestShowTrigger).toBe(false);
    expect(container.querySelector('[aria-label="Show controls"]')).not.toBeNull();
  });

  it('keeps mouse clicks from summoning the cog and clears the touch reveal when settings open', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, twitchChannel: 'saved-channel' } });
    await act(async () => {
      root.render(<App />);
      await Promise.resolve();
    });
    vi.useFakeTimers();
    try {
      act(() => document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
      expect(mockState.latestShowTrigger).toBe(false);

      act(() => document.dispatchEvent(new Event('touchstart', { bubbles: true })));
      expect(mockState.latestShowTrigger).toBe(true);
      act(() => mockState.latestOnOpenChange?.(true));
      expect(mockState.latestShowTrigger).toBe(false);

      act(() => document.dispatchEvent(new Event('touchstart', { bubbles: true })));
      expect(mockState.latestShowTrigger).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('connects and disconnects one platform while leaving the other connection alone', async () => {
    const twitchCleanup = vi.fn(async () => {});
    const kickCleanup = vi.fn(async () => {});
    mockState.twitchConnect.mockResolvedValue(twitchCleanup);
    mockState.kickConnect.mockResolvedValue(kickCleanup);
    useSettingsStore.setState({
      settings: { ...DEFAULT_SETTINGS, twitchChannel: '', kickChannel: '', enableTwitch: false, enableKick: false },
    });

    await act(async () => {
      root.render(<App />);
      await Promise.resolve();
    });

    expect(mockState.latestConnectPlatform).toBeTypeOf('function');
    await act(async () => {
      await mockState.latestConnectPlatform?.('kick', 'second', {
        twitchChannel: 'draft-first',
        kickChannel: 'second',
      });
    });
    useConnectionStore.getState().setConnected('kick');
    expect(useSettingsStore.getState().settings.twitchChannel).toBe('draft-first');

    await act(async () => {
      await mockState.latestConnectPlatform?.('twitch', 'first');
    });
    useConnectionStore.getState().setConnected('twitch');
    expect(mockState.twitchConnect).toHaveBeenCalledTimes(1);
    expect(mockState.kickConnect).toHaveBeenCalledTimes(1);

    await act(async () => {
      await mockState.latestDisconnectPlatform?.('twitch');
    });
    const current = useSettingsStore.getState().settings;
    expect(current.enableTwitch).toBe(false);
    expect(current.enableKick).toBe(true);
    expect(current.kickChannel).toBe('second');
    expect(useConnectionStore.getState().connectionStatuses.kick).toBe('connected');
    expect(twitchCleanup).toHaveBeenCalledOnce();
    expect(kickCleanup).not.toHaveBeenCalled();
  });

  it('lets a user recover controls even when the hidden preference was saved', async () => {
    useUIStore.getState().setOverlayUiHidden(true);
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, twitchChannel: '' } });

    await act(async () => {
      root.render(<App />);
      await Promise.resolve();
    });

    const restore = container.querySelector<HTMLButtonElement>('[aria-label="Show controls"]');
    expect(restore).not.toBeNull();
    expect(restore?.textContent).toContain('Shift+H');
    expect(localStorage.getItem('noita_overlay_ui_hidden')).toBe('1');

    act(() => restore?.click());

    expect(useUIStore.getState().overlayUiHidden).toBe(false);
    expect(localStorage.getItem('noita_overlay_ui_hidden')).toBe('0');
    expect(container.querySelector('[aria-label="Show controls"]')).toBeNull();
  });

  it('reveals an obvious restore affordance as soon as the pointer is on the page', async () => {
    useUIStore.getState().setOverlayUiHidden(true);
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, twitchChannel: '' } });
    await act(async () => {
      root.render(<App />);
      await Promise.resolve();
    });

    const restore = container.querySelector<HTMLButtonElement>('[aria-label="Show controls"]');
    expect(restore).not.toBeNull(); // keyboard focus still works when the cursor is away
    expect(restore?.classList.contains('overlay-controls-restore--visible')).toBe(false);
    act(() => document.dispatchEvent(new Event('pointermove', { bubbles: true })));
    expect(restore?.classList.contains('overlay-controls-restore--visible')).toBe(true);
  });

  it('keeps Shift+H as an immediate keyboard escape from clean preview', async () => {
    useUIStore.getState().setOverlayUiHidden(true);
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, twitchChannel: '' } });
    await act(async () => {
      root.render(<App />);
      await Promise.resolve();
    });

    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'H', shiftKey: true, bubbles: true })));

    expect(useUIStore.getState().overlayUiHidden).toBe(false);
    expect(localStorage.getItem('noita_overlay_ui_hidden')).toBe('0');
  });

  it('enforces core settings before saving them from the app shell', async () => {
    vi.useFakeTimers();
    const savedSettings: AppSettings = {
      ...DEFAULT_SETTINGS,
      emoteHeight: 32,
      physicsGravity: 0.4,
      physicsDrag: 0.1,
      sustainDuration: 4000,
      pileDuration: 3000,
      fadeDuration: 2000,
      maxParticles: 5000,
      transparencyThreshold: 32,
      destructForce: 1,
      animationSpeed: 1,
      collisionRepulsion: 1,
      particleShape: 'square',
      trailLength: 3,
      destructStyle: 'explode',
      assemblyStyle: 'instant',
      assemblyDuration: 1500,
      paletteSize: 16,
      canvasWidth: 0,
      canvasHeight: 0,

      maxDuplicateEmotes: 2,
      maxTotalDuplicateEmotes: 10,
      duplicateChargeEnabled: true,
      previewMode: false,
      showFPS: false,
      textCommandEnabled: true,
      textMagneticForce: 0.8,
      textVolatileMaterial: 'nitro',
      eventTriggers: [],
      theme: 'vanilla',
      ditheringMethod: 'none',
      advancedMaterialDetection: true,
      fadeSizeCurve: { points: [] },
      fadeOpacityCurve: { points: [] },
      velocityCurve: { points: [] },
      settingsVersion: DEFAULT_SETTINGS.settingsVersion,
      twitchChannel: 'livechannel',
      kickChannel: '',
      enableTwitch: true,
      enableKick: false,
      r3fPreferWebGPU: false,
    };

    localStorage.setItem('noita_overlay_settings', JSON.stringify(savedSettings));
    // Sync the eagerly-loaded store with the test's localStorage state
    act(() => {
      useSettingsStore.setState({ settings: savedSettings });
    });

    await act(async () => {
      root.render(<App />);
      await Promise.resolve();
    });

    expect(mockState.twitchConnect).toHaveBeenCalledTimes(1);

    const saveButton = container.querySelector('button');

    expect(saveButton?.textContent).toContain('Save unsafe settings');

    act(() => {
      saveButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(mockState.latestSettings).toMatchObject({
      advancedMaterialDetection: true,
    });

    await vi.advanceTimersByTimeAsync(1);

    expect(JSON.parse(localStorage.getItem('noita_overlay_settings') || '{}')).toMatchObject({
      advancedMaterialDetection: true,
    });

    expect(mockState.twitchConnect).toHaveBeenCalledTimes(1);

    vi.useRealTimers();
  });
});

describe('loadSettings URL channel override', () => {
  const originalLocation = window.location;

  function stubLocationSearch(search: string): void {
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { search },
    });
  }

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: originalLocation,
    });
  });

  it('overrides twitchChannel on saved settings when ?channel= is present', () => {
    const saved: AppSettings = {
      ...DEFAULT_SETTINGS,
      twitchChannel: 'livechannel',
      kickChannel: 'kickchan',
      emoteHeight: 32,
    };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(saved));
    stubLocationSearch('?channel=urlchan');

    const result = loadSettings();

    expect(result.twitchChannel).toBe('urlchan');
    expect(result.kickChannel).toBe('kickchan');
    expect(result.emoteHeight).toBe(32);
  });

  it('leaves current-version saved settings untouched when no URL param is present', () => {
    const saved: AppSettings = {
      ...DEFAULT_SETTINGS,
      twitchChannel: 'livechannel',
      emoteHeight: 32,
      r3fPreferWebGPU: false,
    };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(saved));
    stubLocationSearch('');

    const result = loadSettings();

    expect(result.twitchChannel).toBe('livechannel');
    expect(result.emoteHeight).toBe(32);
    expect(result.r3fPreferWebGPU).toBe(false);
  });

  it('applies the override on the version-mismatch merge path and rewrites obsolete keys', () => {
    const stale = {
      ...DEFAULT_SETTINGS,
      twitchChannel: 'oldchan',
      r3fPreferWebGPU: false,
      destructDuration: 60_000,
      settingsVersion: DEFAULT_SETTINGS.settingsVersion - 1,
    };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(stale));
    stubLocationSearch('?channels=urlchan');

    const result = loadSettings();
    const persisted = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');

    expect(result.twitchChannel).toBe('urlchan');
    expect(result.settingsVersion).toBe(DEFAULT_SETTINGS.settingsVersion);
    expect(result.r3fPreferWebGPU).toBe(true);
    expect(persisted.r3fPreferWebGPU).toBe(true);
    expect('destructDuration' in result).toBe(false);
    expect('destructDuration' in persisted).toBe(false);
  });

  it('applies the override on empty storage', () => {
    stubLocationSearch('?channel=urlchan');

    const result = loadSettings();

    expect(result.twitchChannel).toBe('urlchan');
    expect(result.maxParticles).toBe(DEFAULT_SETTINGS.maxParticles);
  });

  it('applies the override on corrupt saved settings', () => {
    localStorage.setItem(SETTINGS_KEY, '{not-json');
    stubLocationSearch('?channel=urlchan');

    const result = loadSettings();

    expect(result.twitchChannel).toBe('urlchan');
    expect(localStorage.getItem(SETTINGS_KEY)).toBeNull();
  });
});
