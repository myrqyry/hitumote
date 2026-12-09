import type { MutableRefObject } from 'react';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { DEFAULT_SETTINGS } from '../constants';
import { useConnectionStore } from '../stores/connectionStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useUIStore } from '../stores/uiStore';
import type { AppSettings } from '../types';

const fetchChannelEmotesMock = vi.hoisted(() => vi.fn(async () => ({})));
const extractEmotesFromMessageMock = vi.hoisted(() => vi.fn(() => []));
const clusterSegmentsMock = vi.hoisted(() => vi.fn());

vi.mock('../services/emoteService', () => ({
  fetchChannelEmotes: fetchChannelEmotesMock,
  extractEmotesFromMessage: extractEmotesFromMessageMock,
  CACHE_DURATION_MS: 300000,
  buildCustomEmoteSet: (customEmotes?: { code: string; url: string }[]) =>
    Object.fromEntries(
      (customEmotes ?? [])
        .filter((e) => e.code && e.url)
        .map((e) => [e.code, { code: e.code, id: `custom:${e.code}`, url: e.url, zeroWidth: false, provider: 'custom' }]),
    ),
}));

vi.mock('../services/chat/twitchMessageAdapter', () => ({
  normalizeTwitchMessage: vi.fn((channel: string, _tags: unknown, message: string) => ({
    platform: 'twitch',
    channel,
    text: message,
    user: {
      login: 'user',
      displayName: 'user',
      badges: {},
    },
    emoteRanges: {},
    bits: 0,
    rawTags: {},
  })),
}));

vi.mock('../services/chat/kickMessageAdapter', () => ({
  extractKickNativeEmoteSet: vi.fn(() => ({})),
  normalizeKickSocketMessage: vi.fn(() => ({
    platform: 'kick',
    channel: 'channel',
    text: 'hello',
    user: {
      login: 'user',
      displayName: 'user',
      badges: {},
    },
    emoteRanges: {},
    bits: 0,
    rawTags: {},
  })),
}));

vi.mock('../services/chat/clusterSegments', () => ({
  clusterSegments: clusterSegmentsMock,
}));

const appConnectMock = vi.hoisted(() => ({
  latestConnect: null as ((settings: AppSettings) => Promise<void>) | null,
  latestSave: null as ((settings: AppSettings) => Promise<void>) | null,
}));

vi.mock('../components/SettingsPanel', () => ({
  default: (props: {
    onConnect: (settings: AppSettings) => Promise<void>;
    onSave: (settings: AppSettings) => Promise<void>;
  }) => {
    appConnectMock.latestConnect = props.onConnect;
    appConnectMock.latestSave = props.onSave;
    return null;
  },
}));

vi.mock('../components/FPSMonitor', () => ({
  default: () => null,
}));

vi.mock('../components/R3FCanvas', () => ({
  default: () => null,
}));

vi.mock('../components/ErrorBoundary', () => ({
  default: ({ children }: { children: unknown }) => children,
}));

vi.mock('../utils/materialCustomization', () => ({
  applyMaterialCustomizationState: vi.fn(),
  loadMaterialCustomizationState: vi.fn(() => null),
}));

class MockTmiClient {
  static options: unknown[] = [];
  static connectMock = vi.fn(() => new Promise<never>(() => {}));
  static instances: MockTmiClient[] = [];

  on = vi.fn();
  removeAllListeners = vi.fn();
  disconnect = vi.fn(async () => {});

  connect = MockTmiClient.connectMock;

  constructor(options: unknown) {
    MockTmiClient.options.push(options);
    MockTmiClient.instances.push(this);
  }
}

vi.mock('tmi.js', () => ({
  Client: MockTmiClient,
}));

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: MockWebSocket[] = [];

  readyState = MockWebSocket.CONNECTING;
  listeners: Record<string, Array<(event: unknown) => void>> = {
    open: [],
    message: [],
    close: [],
    error: [],
  };

  constructor(public url: string) {
    MockWebSocket.instances.push(this);
  }

  addEventListener(event: string, cb: (event: unknown) => void) {
    this.listeners[event] ??= [];
    this.listeners[event].push(cb);
  }

  send = vi.fn();

  close = vi.fn(() => {
    this.readyState = MockWebSocket.CLOSED;
    this.dispatch('close', {});
  });

  dispatch(event: string, payload: unknown) {
    if (event === 'open') {
      this.readyState = MockWebSocket.OPEN;
    }

    for (const cb of this.listeners[event] ?? []) {
      cb(payload);
    }
  }
}

const settingsRef = { current: DEFAULT_SETTINGS } as MutableRefObject<AppSettings>;

describe('connection services', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ id: 456, chatroom: { id: 123 } }),
    } as Response);
    fetchChannelEmotesMock.mockClear();
    fetchChannelEmotesMock.mockImplementation(async () => ({}));
    MockTmiClient.connectMock.mockReset();
    MockTmiClient.options = [];
    MockTmiClient.instances = [];
    MockWebSocket.instances = [];
    // Properly override WebSocket globally
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('rejects Twitch connect when the initial socket never resolves', async () => {
    MockTmiClient.connectMock.mockImplementation(() => new Promise<never>(() => {}));
    const { connectToChat } = await import('../services/twitchService');

    const connectPromise = connectToChat('channel', vi.fn(), vi.fn(), vi.fn(), settingsRef);
    const rejection = expect(connectPromise).rejects.toThrow('Failed to connect: Connection timed out');
    await vi.advanceTimersByTimeAsync(15000);
    await rejection;
  });

  it('normalizes Twitch channel casing before connecting and fetching emotes', async () => {
    MockTmiClient.connectMock.mockResolvedValue(undefined as never);
    const { connectToChat } = await import('../services/twitchService');

    const cleanup = await connectToChat('ForSen', vi.fn(), vi.fn(), vi.fn(), settingsRef);

    expect(fetchChannelEmotesMock).toHaveBeenCalledWith('forsen', false, undefined);
    expect(MockTmiClient.options[0]).toEqual(expect.objectContaining({
      channels: ['forsen'],
    }));
    await cleanup?.();
  });


});

describe('App connect guard', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    localStorage.clear();
    appConnectMock.latestConnect = null;
    appConnectMock.latestSave = null;
    fetchChannelEmotesMock.mockClear();
    MockTmiClient.connectMock.mockReset();
    MockTmiClient.instances = [];
    MockWebSocket.instances = [];
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    localStorage.clear();
    appConnectMock.latestConnect = null;
    appConnectMock.latestSave = null;
    useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
    useConnectionStore.setState({
      connectionStatuses: { twitch: 'disconnected', kick: 'disconnected' },
      connectionErrors: { twitch: null, kick: null },
    });
    useUIStore.setState({ emoteQueueVersion: 0, overlayUiHidden: false, isPointerOnPage: false });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setupOverlap() {
    const fetchDeferreds: Array<{ resolve: () => void }> = [];
    const connectControls: Array<() => void> = [];

    fetchChannelEmotesMock.mockImplementation(() => {
      let resolveFn!: (value: object) => void;
      const promise = new Promise<object>((resolve) => { resolveFn = resolve; });
      fetchDeferreds.push({ resolve: () => resolveFn({}) });
      return promise;
    });
    MockTmiClient.connectMock.mockImplementation(() => new Promise<never>((resolve) => {
      connectControls.push(resolve as unknown as () => void);
    }));

    useSettingsStore.setState({
      settings: { ...DEFAULT_SETTINGS, twitchChannel: 'chan', enableTwitch: true, enableKick: false },
    });

    return { fetchDeferreds, connectControls };
  }

  it('does not reconnect chat when generic settings save contains a channel draft', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, enableTwitch: true, enableKick: false } });

    await act(async () => {
      root.render(createElement(App));
    });
    await act(async () => {});

    expect(appConnectMock.latestSave).toBeTypeOf('function');
    expect(fetchChannelEmotesMock).not.toHaveBeenCalled();

    await act(async () => {
      await appConnectMock.latestSave?.({
        ...DEFAULT_SETTINGS,
        twitchChannel: 'xqc',
        enableTwitch: true,
        enableKick: false,
      });
    });

    expect(fetchChannelEmotesMock).not.toHaveBeenCalled();
  });

  it('does not let a stale reconnect attempt delete a newer attempt cleanup slot', async () => {
    const { fetchDeferreds, connectControls } = setupOverlap();

    await act(async () => {
      root.render(createElement(App));
    });
    await act(async () => {});

    expect(appConnectMock.latestConnect).toBeTypeOf('function');
    expect(fetchDeferreds).toHaveLength(1);

    act(() => {
      void appConnectMock.latestConnect?.({ ...DEFAULT_SETTINGS, twitchChannel: 'chan2', enableTwitch: true, enableKick: false });
    });
    await act(async () => {});

    expect(fetchDeferreds).toHaveLength(2);

    await act(async () => {
      fetchDeferreds[1].resolve();
    });
    await act(async () => {});

    expect(connectControls).toHaveLength(1);
    await act(async () => {
      connectControls[0]();
    });
    await act(async () => {});

    await act(async () => {
      fetchDeferreds[0].resolve();
    });
    await act(async () => {});

    act(() => {
      root.unmount();
    });
    await act(async () => {});

    expect(MockTmiClient.instances).toHaveLength(1);
    expect(MockTmiClient.instances[0].removeAllListeners).toHaveBeenCalledTimes(1);
    expect(MockTmiClient.instances[0].disconnect).toHaveBeenCalledTimes(1);
  });

  it('runs the newest attempt cleanup exactly once on unmount', async () => {
    const { fetchDeferreds, connectControls } = setupOverlap();

    await act(async () => {
      root.render(createElement(App));
    });
    await act(async () => {});

    expect(fetchDeferreds).toHaveLength(1);

    await act(async () => {
      fetchDeferreds[0].resolve();
    });
    await act(async () => {});

    expect(connectControls).toHaveLength(1);
    await act(async () => {
      connectControls[0]();
    });
    await act(async () => {});

    act(() => {
      void appConnectMock.latestConnect?.({ ...DEFAULT_SETTINGS, twitchChannel: 'chan2', enableTwitch: true, enableKick: false });
    });
    await act(async () => {});

    expect(fetchDeferreds).toHaveLength(2);
    await act(async () => {
      fetchDeferreds[1].resolve();
    });
    await act(async () => {});

    expect(connectControls).toHaveLength(2);
    await act(async () => {
      connectControls[1]();
    });
    await act(async () => {});

    act(() => {
      root.unmount();
    });
    await act(async () => {});

    expect(MockTmiClient.instances).toHaveLength(2);
    const [older, newer] = MockTmiClient.instances;
    expect(older.removeAllListeners).toHaveBeenCalledTimes(1);
    expect(older.disconnect).toHaveBeenCalledTimes(1);
    expect(newer.removeAllListeners).toHaveBeenCalledTimes(1);
    expect(newer.disconnect).toHaveBeenCalledTimes(1);
  });
});
