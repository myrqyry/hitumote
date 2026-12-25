import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import ErrorBoundary from './components/ErrorBoundary';
import { downscaleCanvasDimension } from './components/hooks/useCanvasSize';
import { createArcadePreviewEmotes } from './utils/arcadePreviewEmotes';
import { createBreakoutGame, BreakoutGame } from './utils/arcadeBreakout';
import EyeRegular from '@mingcute/react/core-regular/eye';
import { connectToChat as connectToTwitchChat } from './services/twitchService';
import { connectToKickChat } from './services/kickService';
import { 
  AppSettings, 
  ChatPlatform, 
  ConnectionStatus, 
  QueuedEmoteCluster,
  Emote,
  TextCommand,
  EventTrigger, SandboxAction
} from './types';
import { canUseSandbox, removePreviewClusters, removeQueuedCluster } from './utils/sandbox';
export { canUseSandbox } from './utils/sandbox';
import { createPhysicsRuntime } from './utils/physicsFacade';
import { estimateTextSpawnX } from './utils/textBitmaps';

import { createLogger } from './utils/logger';
import { enforceCoreSettings } from './utils/enforcedSettings';
import { applyMaterialCustomizationState, loadMaterialCustomizationState } from './utils/materialCustomization';
import { useSettingsStore } from './stores/settingsStore';
import {
  useConnectionStore,
  selectTwitchStatus,
  selectKickStatus,
  selectTwitchError,
  selectKickError,
} from './stores/connectionStore';
import { useUIStore } from './stores/uiStore';
import { bindSynapseLight, type SynapseStatus } from './utils/synapseBrowser';

const log = createLogger('App');

const SettingsPanel = lazy(() => import('./components/SettingsPanel'));
const FPSMonitor = lazy(() => import('./components/FPSMonitor'));
const R3FCanvas = lazy(() => import('./components/R3FCanvas'));
const QUEUE_OVERLOAD_THRESHOLD = 100;
const QUEUE_TARGET_SIZE = 50;
const URL_STATS_ENABLED = getUrlStatsEnabled();

function getUrlSearchParams(): URLSearchParams | null {
  if (typeof window === 'undefined') return null;
  try {
    return new URLSearchParams(window.location.search);
  } catch {
    return null;
  }
}

function getUrlStatsEnabled(): boolean {
  const params = getUrlSearchParams();
  return params?.get('stats') === 'true';
}

export function resolveReconnectingStatus(reconnecting: boolean): ConnectionStatus {
  return reconnecting ? 'reconnecting' : 'connected';
}

export function getIsLoading({
  statuses,
  settings,
}: {
  statuses: Record<ChatPlatform, ConnectionStatus>;
  settings: AppSettings;
}): boolean {
  return (settings.enableTwitch && statuses.twitch === 'connecting')
    || (settings.enableKick && statuses.kick === 'connecting');
}

export function getCanvasDimensions(canvas: HTMLCanvasElement | null, settings: AppSettings): { width: number; height: number } {
  // Use the same internal coordinate scale as the simulation canvas.
  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1;
  const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 1;
  return {
    width: canvas && canvas.width > 0 ? canvas.width : downscaleCanvasDimension(settings.canvasWidth > 0 ? settings.canvasWidth : viewportWidth, settings.screenPixelScale),
    height: canvas && canvas.height > 0 ? canvas.height : downscaleCanvasDimension(settings.canvasHeight > 0 ? settings.canvasHeight : viewportHeight, settings.screenPixelScale),
  };
}

export const StatusIndicators = React.memo(({
  overlayUiHidden,
  suppressIdle = false,
  isConnected,
  isLoading,
  isReconnecting,
  connectionErrors,
}: {
  overlayUiHidden: boolean;
  suppressIdle?: boolean;
  isConnected: boolean;
  isLoading: boolean;
  isReconnecting: boolean;
  connectionErrors: Record<ChatPlatform, string | null>;
}) => (
  <>
    {!overlayUiHidden && !suppressIdle && !isConnected && !isLoading && (
      <div className="overlay-idle-state">
        <h1 className="overlay-idle-title">Hitumote</h1>
        <p className="overlay-idle-subtitle">Open settings and lock onto a channel.</p>
      </div>
    )}

    {!overlayUiHidden && connectionErrors.twitch && (
      <div className="overlay-status-chip overlay-status-chip-error" role="alert">
          <p>⚠️ Twitch: {connectionErrors.twitch}</p>
      </div>
    )}

    {!overlayUiHidden && connectionErrors.kick && (
      <div className="overlay-status-chip overlay-status-chip-error" role="alert">
          <p>⚠️ Kick: {connectionErrors.kick}</p>
      </div>
    )}

    {!overlayUiHidden && isLoading && (
      <div className="overlay-loading-state" role="status" aria-live="polite">
          <div className="overlay-spinner"></div>
          <p className="overlay-loading-text">Connecting to chat…</p>
      </div>
    )}

    {!overlayUiHidden && isReconnecting && (
      <div className="overlay-status-chip overlay-status-chip-warn" role="status" aria-live="polite">
        <div className="overlay-status-spinner"></div>
        <span>Reconnecting to chat…</span>
      </div>
    )}

  </>
));

function App() {
  const synapseRoot = useRef<HTMLDivElement>(null);
  const [synapseStatus, setSynapseStatus] = useState<SynapseStatus>('waiting');
  useEffect(() => {
    const root = synapseRoot.current;
    if (root) return bindSynapseLight(root, window, setSynapseStatus);
  }, []);
  const settings = useSettingsStore((state) => state.settings);
  const setSettings = useSettingsStore((state) => state.setSettings);
  const incrementEmoteQueueVersion = useUIStore((state) => state.incrementEmoteQueueVersion);
  const { overlayUiHidden, setOverlayUiHidden, isPointerOnPage, setIsPointerOnPage } = useUIStore(
    useShallow((state) => ({
      overlayUiHidden: state.overlayUiHidden,
      setOverlayUiHidden: state.setOverlayUiHidden,
      isPointerOnPage: state.isPointerOnPage,
      setIsPointerOnPage: state.setIsPointerOnPage,
    }))
  );
  const twitchStatus = useConnectionStore(selectTwitchStatus);
  const kickStatus = useConnectionStore(selectKickStatus);
  const twitchError = useConnectionStore(selectTwitchError);
  const kickError = useConnectionStore(selectKickError);
  const {
    setConnecting,
    setConnected,
    setDisconnected,
    setReconnecting,
    setError,
    clearError,
    disconnectAll,
  } = useConnectionStore(
    useShallow((state) => ({
      setConnecting: state.setConnecting,
      setConnected: state.setConnected,
      setDisconnected: state.setDisconnected,
      setReconnecting: state.setReconnecting,
      setError: state.setError,
      clearError: state.clearError,
      disconnectAll: state.disconnectAll,
    }))
  );
  const connectionStatuses = { twitch: twitchStatus, kick: kickStatus };
  const connectionErrors = { twitch: twitchError, kick: kickError };
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sandboxActive, setSandboxActive] = useState(false);
  const sandboxTouchedRef = useRef(false);
  const resetSceneReceiptsRef = useRef<(() => void) | null>(null);
  const markSandboxActive = useCallback(() => {
    sandboxTouchedRef.current = true;
    setSandboxActive(true);
  }, [setSandboxActive]);
  const [touchTriggerVisible, setTouchTriggerVisible] = useState(false);
  const emoteQueueRef = useRef<QueuedEmoteCluster[]>([]);
  const recentArcadeEmotesRef = useRef<Emote[]>([]);
  const [arcadeRound, setArcadeRound] = useState<{ id: number; game: BreakoutGame } | null>(null);
  const arcadeCooldownRef = useRef(0);
  const previewSequenceRef = useRef(0);
  const arcadeRoundRef = useRef<{ id: number; game: BreakoutGame } | null>(null);
  const lastQueueWarningAtRef = useRef(0);
  const [{ systemRef, physics }] = useState(createPhysicsRuntime);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const isConnected = (connectionStatuses.twitch === 'connected' || connectionStatuses.twitch === 'reconnecting')
    || (connectionStatuses.kick === 'connected' || connectionStatuses.kick === 'reconnecting');
  const isReconnecting = connectionStatuses.twitch === 'reconnecting' || connectionStatuses.kick === 'reconnecting';
  const isLoading = getIsLoading({ statuses: connectionStatuses, settings });
  const showFps = settings.showFPS || URL_STATS_ENABLED;

  // Create a ref to hold current settings to avoid stale closures
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const overlayUiHiddenRef = useRef(overlayUiHidden);
  useEffect(() => {
    overlayUiHiddenRef.current = overlayUiHidden;
  }, [overlayUiHidden]);

  const cleanupRef = useRef<Partial<Record<ChatPlatform, () => Promise<void>>>>({});
  const platformGenRef = useRef<Partial<Record<ChatPlatform, number>>>({});

  useEffect(() => {
    return () => {
      Object.values(cleanupRef.current).forEach((cleanup) => {
        cleanup?.().catch(() => {});
      });
      cleanupRef.current = {};
    };
  }, []);

  useEffect(() => {
    applyMaterialCustomizationState(loadMaterialCustomizationState());
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.shiftKey || event.key.toLowerCase() !== 'h') {
        return;
      }
      event.preventDefault();
      const next = !overlayUiHiddenRef.current;
      overlayUiHiddenRef.current = next;
      setOverlayUiHidden(next);
      if (next) setTouchTriggerVisible(false);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setOverlayUiHidden]);

  // Track cursor presence to auto-hide the settings button for OBS streaming.
  // The SettingsPanel itself stays mounted so the debounced save can complete.
  useEffect(() => {
    const handlePointerEnter = () => setIsPointerOnPage(true);
    const handlePointerLeave = () => setIsPointerOnPage(false);
    // A page loaded with the pointer already inside may never fire pointerenter.
    // The first movement must still reveal the recovery control.
    const handlePointerMove = () => {
      if (!useUIStore.getState().isPointerOnPage) setIsPointerOnPage(true);
    };

    document.addEventListener('pointerenter', handlePointerEnter);
    document.addEventListener('pointerleave', handlePointerLeave);
    document.addEventListener('pointermove', handlePointerMove, { passive: true });

    return () => {
      document.removeEventListener('pointerenter', handlePointerEnter);
      document.removeEventListener('pointerleave', handlePointerLeave);
      document.removeEventListener('pointermove', handlePointerMove);
    };
  }, [setIsPointerOnPage]);

  // Touchscreens have no persistent hover. A tap should reveal the cog long
  // enough for a second tap to open settings, even after pointerleave fires.
  // Let it disappear again so an idle OBS/browser preview stays clean.
  useEffect(() => {
    let hideTimer: number | null = null;
    if (settingsOpen || overlayUiHidden) return;

    const revealOnTouch = () => {
      setTouchTriggerVisible(true);
      if (hideTimer !== null) window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => {
        hideTimer = null;
        setTouchTriggerVisible(false);
      }, 6000);
    };
    document.addEventListener('touchstart', revealOnTouch, { passive: true });
    return () => {
      document.removeEventListener('touchstart', revealOnTouch);
      if (hideTimer !== null) window.clearTimeout(hideTimer);
    };
  }, [settingsOpen, overlayUiHidden]);

  const queueVersionFrameRef = useRef<number | null>(null);
  const scheduleQueueVersionBump = useCallback(() => {
    if (queueVersionFrameRef.current !== null) {
      return;
    }
    queueVersionFrameRef.current = window.requestAnimationFrame(() => {
      queueVersionFrameRef.current = null;
      incrementEmoteQueueVersion();
    });
  }, [incrementEmoteQueueVersion]);

  useEffect(() => {
    return () => {
      if (queueVersionFrameRef.current !== null) {
        window.cancelAnimationFrame(queueVersionFrameRef.current);
      }
    };
  }, []);

  const handleQueueCluster = useCallback((cluster: QueuedEmoteCluster) => {
    if (!cluster.preview && !cluster.id.startsWith('sandbox-') && !cluster.base.id.startsWith('preview-') && !recentArcadeEmotesRef.current.some(e => e.id === cluster.base.id)) {
      recentArcadeEmotesRef.current = [...recentArcadeEmotesRef.current.slice(-19), cluster.base];
    }
    const q = emoteQueueRef.current;
    if (q.length > QUEUE_OVERLOAD_THRESHOLD) {
      const dropped = q.length - QUEUE_TARGET_SIZE;
      q.splice(0, dropped);
      // Report queue pressure in diagnostics, never to stream viewers.
      const now = Date.now();
      if (now - lastQueueWarningAtRef.current > 3000) {
        lastQueueWarningAtRef.current = now;
        log.warn('Emote queue overloaded; dropped old entries', { dropped });
      }
    }
    q.push(cluster);
    scheduleQueueVersionBump();
  }, [scheduleQueueVersionBump]);

  const handleTextCommand = useCallback((cmd: TextCommand) => {
    if (!physics.isReady()) return;

    const canvas = canvasRef.current;
    const { width: w, height: h } = getCanvasDimensions(canvas, settingsRef.current);

    const x = estimateTextSpawnX(
      cmd.text, w
    );
    const y = h * (0.2 + Math.random() * 0.4);

    physics.spawnText(cmd.text, x, y, cmd.style, settingsRef.current, `text_${Date.now()}`);
  }, [physics]);

  const startBreakout = useCallback((preview: boolean) => {
    const now = Date.now();
    if (!preview && now < arcadeCooldownRef.current) return;
    if (!preview) arcadeCooldownRef.current = now + 35000;
    const recent = recentArcadeEmotesRef.current;
    const custom: Emote[] = settingsRef.current.customEmotes.map(e => ({ ...e, id: e.code, zeroWidth: false, provider: 'custom' as const }));
    const emotes = preview ? createArcadePreviewEmotes() : recent.length ? recent : custom.length ? custom : createArcadePreviewEmotes();
    const { width, height } = getCanvasDimensions(canvasRef.current, settingsRef.current);
    const targets = emotes.slice(0, 3);
    const keys = targets.map((_, index) => `arcade-${now}-${index}`);
    const game = createBreakoutGame(width, height, keys);
    // A new round releases any surviving previous targets and removes queued
    // ones so repeated previews cannot produce orphaned intact formations.
    for (const old of arcadeRoundRef.current?.game.targets ?? []) {
      physics.destructCluster(old.emoteKey, settingsRef.current);
    }
    const previousKeys = new Set(arcadeRoundRef.current?.game.targets.map(t => t.emoteKey) ?? []);
    emoteQueueRef.current = emoteQueueRef.current.filter(cluster => !previousKeys.has(cluster.id));
    for (let index = 0; index < game.targets.length; index++) {
      const target = game.targets[index];
      handleQueueCluster({ id: target.emoteKey, base: targets[index], overlays: [],
        preview, arcade: { x: target.x, y: target.y, size: target.h } });
    }
    const round = { id: now, game };
    arcadeRoundRef.current = round;
    setArcadeRound(round);
  }, [handleQueueCluster, physics, setArcadeRound]);

  const handleCustomTrigger = useCallback((trigger: EventTrigger, preview = false): boolean => {
    if (!physics.isReady()) return false;
    if (preview && !canUseSandbox(useConnectionStore.getState().connectionStatuses)) return false;
    if (preview && (trigger.action.type === 'clear' || trigger.action.type === 'breakout') && emoteQueueRef.current.length > 0) return false;

    const { action } = trigger;
    const canvas = canvasRef.current;
    const { width: w, height: h } = getCanvasDimensions(canvas, settingsRef.current);

    switch (action.type) {
      case 'breakout': {
        startBreakout(preview);
        return true;
      }
      case 'text':
        if (action.text) {
          const x = estimateTextSpawnX(
            action.text, w
          );
          const y = h * (0.2 + Math.random() * 0.4);

          return physics.spawnText(
            action.text,
            x, y,
            action.textStyle || 'magnetic',
            { ...settingsRef.current, textVolatileMaterial: action.material || settingsRef.current.textVolatileMaterial },
            preview ? `preview-trigger-${++previewSequenceRef.current}` : `trigger_${trigger.id}`
          );
        }
        return false;

      case 'explosion': {
        const ex = w * (0.2 + Math.random() * 0.6);
        const ey = h * (0.3 + Math.random() * 0.4);
        const force = action.force || settingsRef.current.destructForce;

        return physics.applyExplosion(ex, ey, force, settingsRef.current);
      }

      case 'vortex': {
        const vx = w / 2;
        const vy = h / 2;
        const vForce = action.force || settingsRef.current.physicsDrag * 3.0;

        return physics.applyVortex(vx, vy, vForce);
      }

      case 'clear': {
        if (preview) {
          arcadeRoundRef.current = null;
          setArcadeRound(null);
        }
        return physics.clear();
      }
      default: {
        const _exhaustive: never = action.type;
        log.warn('Unknown trigger action type', _exhaustive);
        return false;
      }
    }
  }, [physics, startBreakout, setArcadeRound]);

  const handleSandboxAction = useCallback((action: SandboxAction): boolean => {
    if (!canUseSandbox(useConnectionStore.getState().connectionStatuses) || !physics.isReady()) return false;
    if (action.type === 'emote') {
      const base = createArcadePreviewEmotes()[action.index];
      if (!base || emoteQueueRef.current.length >= 3) return false;
      handleQueueCluster({ id: `sandbox-${++previewSequenceRef.current}`, preview: true, base, overlays: [] });
      markSandboxActive();
      return true;
    }
    if (action.type === 'material') {
      const current = settingsRef.current;
      const { width, height } = getCanvasDimensions(canvasRef.current, current);
      const w = Math.min(8, width);
      const h = Math.min(8, height);
      // Try a bounded number of positions to let different materials interact.
      for (const fraction of [0.5, 0.35, 0.65, 0.2, 0.8]) {
        const x = Math.round((width - w) * fraction);
        const y = Math.round((height - h) * 0.2);
        if (physics.dropMaterial(action.material, x, y, w, h, current) > 0) {
          markSandboxActive();
          return true;
        }
      }
      return false;
    }
    const accepted = handleCustomTrigger({ id: 'sandbox', enabled: true, type: 'command', action: { type: action.type } }, true);
    if (accepted) markSandboxActive();
    return accepted;
  }, [handleQueueCluster, handleCustomTrigger, physics, markSandboxActive]);

  const handleArcadeHit = useCallback((clusterId: string) => {
    physics.destructCluster(clusterId, settingsRef.current);
  }, [physics]);

  const handleArcadeFinish = useCallback(() => {
    const round = arcadeRoundRef.current;
    if (round) {
      for (const target of round.game.targets) {
        physics.destructCluster(target.emoteKey, settingsRef.current);
      }
      const keys = new Set(round.game.targets.map(t => t.emoteKey));
      emoteQueueRef.current = emoteQueueRef.current.filter(cluster => !keys.has(cluster.id));
    }
    arcadeRoundRef.current = null;
    setArcadeRound(null);
  }, [physics, setArcadeRound]);

  const exitSandbox = useCallback(() => {
    const removed = removePreviewClusters(emoteQueueRef.current);
    if (sandboxTouchedRef.current) {
      // The disconnected sandbox shares material chemistry and effects with
      // the scene, so retire that scene as a whole before admitting live chat.
      sandboxTouchedRef.current = false;
      physics.clear();
      arcadeRoundRef.current = null;
      setArcadeRound(null);
      resetSceneReceiptsRef.current?.();
      setSandboxActive(false);
    }
    if (removed) scheduleQueueVersionBump();
  }, [physics, scheduleQueueVersionBump, setArcadeRound, setSandboxActive]);

  const connectPlatform = useCallback(async (platform: ChatPlatform, channel: string) => {
    const normalizedChannel = channel.trim();
    const myGen = (platformGenRef.current[platform] ?? 0) + 1;
    platformGenRef.current[platform] = myGen;
    let superseded = false;

    if (cleanupRef.current[platform]) {
      try {
        await cleanupRef.current[platform]?.();
      } catch (error) {
        log.warn(`Previous ${platform} connection cleanup failed`, error);
      } finally {
        if (platformGenRef.current[platform] === myGen) {
          delete cleanupRef.current[platform];
        }
      }
    }

    if (!normalizedChannel) {
      if (platformGenRef.current[platform] === myGen) {
        delete cleanupRef.current[platform];
        setDisconnected(platform);
        clearError(platform);
      }
      return;
    }

    if (platformGenRef.current[platform] !== myGen) {
      return;
    }

    const abortController = new AbortController();

    // Mark any in-flight attempt for this platform as superseded and abortable.
    cleanupRef.current[platform] = async () => {
      superseded = true;
      abortController.abort();
    };

    exitSandbox();
    setConnecting(platform);
    clearError(platform);

    try {
      const connector = platform === 'kick' ? connectToKickChat : connectToTwitchChat;

      const cleanup = await connector(
          normalizedChannel,
          handleQueueCluster,
          handleTextCommand,
          handleCustomTrigger,
          settingsRef,
          (reconnecting) => {
            if (reconnecting) {
              setReconnecting(platform);
            } else {
              setConnected(platform);
            }
          },
          () => {
            setConnected(platform);
          },
          (reason) => {
            log.warn(`${platform} disconnected`, reason);
            setDisconnected(platform);
            clearError(platform);
          },
          abortController.signal
        );

      if (superseded || abortController.signal.aborted) {
        cleanup?.();
        if (platformGenRef.current[platform] === myGen) {
          delete cleanupRef.current[platform];
        }
        return;
      }

      if (cleanup && platformGenRef.current[platform] === myGen) {
        cleanupRef.current[platform] = cleanup;
      }
    } catch (error) {
      if (superseded || (error instanceof DOMException && error.name === 'AbortError' && abortController.signal.aborted)) {
        if (platformGenRef.current[platform] === myGen) {
          delete cleanupRef.current[platform];
        }
        return;
      }
      log.error(`${platform} connection failed`, error);
      setError(platform, error instanceof Error ? error.message : `Failed to connect to ${platform}`);
    }
  }, [
    setConnecting,
    setConnected,
    setDisconnected,
    setReconnecting,
    setError,
    clearError,
    handleQueueCluster,
    handleTextCommand,
    handleCustomTrigger,
    exitSandbox,
  ]);

  const disconnectPlatform = useCallback(async (platform: ChatPlatform) => {
    if (cleanupRef.current[platform]) {
      try {
        await cleanupRef.current[platform]?.();
      } catch (error) {
        log.warn(`${platform} disconnect cleanup failed`, error);
      } finally {
        delete cleanupRef.current[platform];
      }
    }

    setDisconnected(platform);
    clearError(platform);
  }, [setDisconnected, clearError]);

  const handleConnect = useCallback(async (nextSettings: AppSettings) => {
    const normalizedSettings = enforceCoreSettings(nextSettings);
    settingsRef.current = normalizedSettings;
    setSettings(normalizedSettings);

    const tasks: Promise<void>[] = [];

    if (normalizedSettings.enableTwitch) {
      tasks.push(connectPlatform('twitch', normalizedSettings.twitchChannel));
    } else {
      tasks.push(disconnectPlatform('twitch'));
    }

    if (normalizedSettings.enableKick) {
      tasks.push(connectPlatform('kick', normalizedSettings.kickChannel));
    } else {
      tasks.push(disconnectPlatform('kick'));
    }

    await Promise.all(tasks);
  }, [connectPlatform, disconnectPlatform, setSettings]);

  // Field buttons control only the selected transport. Never restart or
  // disconnect the other provider when a channel is connected independently.
  const handleConnectPlatform = useCallback(async (platform: ChatPlatform, channel: string, drafts?: Pick<AppSettings, 'twitchChannel' | 'kickChannel'>) => {
    const channelKey = platform === 'twitch' ? 'twitchChannel' : 'kickChannel';
    const enabledKey = platform === 'twitch' ? 'enableTwitch' : 'enableKick';
    const normalizedChannel = channel.trim();
    if (!normalizedChannel) return;
    const next = enforceCoreSettings({
      ...settingsRef.current,
      ...drafts,
      [channelKey]: normalizedChannel,
      [enabledKey]: true,
    });
    settingsRef.current = next;
    setSettings(next);
    await connectPlatform(platform, normalizedChannel);
  }, [connectPlatform, setSettings]);

  const handleDisconnectPlatform = useCallback(async (platform: ChatPlatform, drafts?: Pick<AppSettings, 'twitchChannel' | 'kickChannel'>) => {
    // Abort a pending connect as well as an active stream.
    await disconnectPlatform(platform);
    const enabledKey = platform === 'twitch' ? 'enableTwitch' : 'enableKick';
    const next = enforceCoreSettings({ ...settingsRef.current, ...drafts, [enabledKey]: false });
    settingsRef.current = next;
    setSettings(next);
  }, [disconnectPlatform, setSettings]);

  const handleSaveSettings = useCallback(async (newSettings: AppSettings) => {
    const normalizedSettings = enforceCoreSettings(newSettings);
    settingsRef.current = normalizedSettings;
    setSettings(normalizedSettings);

    // Generic settings saves never alter live chat connections. Channel names
    // and platform toggles are drafts until the user explicitly connects.
  }, [setSettings]);

  const handleQueueItemProcessed = useCallback((item: QueuedEmoteCluster) => {
    removeQueuedCluster(emoteQueueRef.current, item);
    scheduleQueueVersionBump();
  }, [scheduleQueueVersionBump]);

  const handleDisconnect = useCallback(async () => {
    await Promise.all([
      disconnectPlatform('twitch'),
      disconnectPlatform('kick'),
    ]);
    disconnectAll();
  }, [disconnectPlatform, disconnectAll]);

  // One-shot: auto-connect on first mount if initial settings contain a channel,
  // including a Twitch channel supplied through the URL override.
  // hasAutoConnectedRef prevents re-triggering on settings changes or re-renders.
  // If settings are cleared and re-entered without a remount, auto-connect won't fire again by design.
  const hasAutoConnectedRef = useRef(false);

  useEffect(() => {
    const currentSettings = settingsRef.current;
    const hasAnySavedChannel = !!(currentSettings.twitchChannel.trim() || currentSettings.kickChannel.trim());
    if (!hasAutoConnectedRef.current && hasAnySavedChannel) {
      hasAutoConnectedRef.current = true;
      handleConnect(currentSettings);
    }
  }, [handleConnect]);



  return (
    <div ref={synapseRoot} className={`w-full h-full relative ${settings.previewMode ? 'bg-black' : 'bg-transparent'}`}>
      <a
        href="#settings-panel-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[999] focus:rounded focus:bg-black focus:px-3 focus:py-2 focus:text-white focus:outline-none focus:ring-2 focus:ring-primary-400"
      >
        Skip to settings
      </a>
      <ErrorBoundary>
        <Suspense fallback={null}>
          <R3FCanvas
            settings={settings}
            sidebarOpen={settingsOpen}
            emoteQueueRef={emoteQueueRef}
            onQueueProcessed={handleQueueItemProcessed}
            resetSceneReceiptsRef={resetSceneReceiptsRef}
            systemRef={systemRef}
            simulationCanvasRef={canvasRef}
            breakout={arcadeRound ? {
              id: arcadeRound.id, game: arcadeRound.game,
              hasCluster: physics.hasCluster, onHit: handleArcadeHit,
              onFinish: handleArcadeFinish,
            } : null}
          />
        </Suspense>
      </ErrorBoundary>

      {/* Subtle indicator when Safe Emote Mode is active — helps during sharing/demos */}
      {settings.safeEmoteMode && !overlayUiHidden && (
        <div className="fixed bottom-2 right-2 z-50 px-2 py-0.5 text-[10px] rounded bg-black/60 text-white/70 font-mono tracking-tight pointer-events-none">
          Safe Emote Mode
        </div>
      )}

      {/* Never leave a clean stream preview without a recoverable settings control.
          Pointer/focus reveals this small button; it stays out of OBS when idle. */}
      {overlayUiHidden && (
        <button
          type="button"
          aria-label="Show controls"
          aria-keyshortcuts="Shift+H"
          title="Show controls (Shift+H)"
          className={`overlay-controls-restore ${isPointerOnPage ? 'overlay-controls-restore--visible' : ''}`}
          onClick={() => setOverlayUiHidden(false)}
        >
          <EyeRegular size={18} aria-hidden="true" />
          <span>Show controls</span>
          <kbd>Shift+H</kbd>
        </button>
      )}

      <ErrorBoundary>
        <Suspense fallback={null}>
          <SettingsPanel
            settings={settings}
            synapseStatus={synapseStatus}
            onSave={handleSaveSettings}
            onPreviewBreakout={() => {
              if (handleCustomTrigger({ id: 'preview-breakout', enabled: true, type: 'command', action: { type: 'breakout' } }, true)) markSandboxActive();
            }}
            onSandboxAction={handleSandboxAction}
            onPreviewTrigger={trigger => {
              const accepted = handleCustomTrigger(trigger, true);
              if (accepted) markSandboxActive();
              return accepted;
            }}
            onConnect={handleConnect}
            onDisconnect={handleDisconnect}
            onConnectPlatform={handleConnectPlatform}
            onDisconnectPlatform={handleDisconnectPlatform}
            isConnected={isConnected}
            isReconnecting={isReconnecting}
            connectionStatuses={connectionStatuses}
            connectionErrors={connectionErrors}
            initialOpen={!settings.twitchChannel.trim() && !settings.kickChannel.trim()}
            isLoading={isLoading}
            showTrigger={isPointerOnPage || touchTriggerVisible}
            hidden={overlayUiHidden}
            onOpenChange={open => {
              setSettingsOpen(open);
              if (open) setTouchTriggerVisible(false);
            }}
          />
        </Suspense>
      </ErrorBoundary>


      <ErrorBoundary>
        <Suspense fallback={null}>
          <FPSMonitor enabled={showFps && !overlayUiHidden} />
        </Suspense>
      </ErrorBoundary>

      <StatusIndicators
        overlayUiHidden={overlayUiHidden || !!arcadeRound}
        suppressIdle={sandboxActive && canUseSandbox(connectionStatuses)}
        isConnected={isConnected}
        isLoading={isLoading}
        isReconnecting={isReconnecting}
        connectionErrors={connectionErrors}
      />

    </div>
  );
}

export default App;
