import React, { MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import BreakoutOverlay from './BreakoutOverlay';
import type { BreakoutGame } from '../utils/arcadeBreakout';
import * as THREE from 'three';
import { AppSettings, QueuedEmoteCluster } from '../types';
import { useUIStore, selectEmoteQueueVersion } from '../stores/uiStore';
import { ParticleSystem } from '../utils/physicsEngine';
import { AnimationController } from '../utils/animationController';
import { useEmoteLoader } from './hooks/useEmoteLoader';
import { useParticleSpawner } from './hooks/useParticleSpawner';
import { DEFAULT_SCREEN_PIXEL_SCALE, fitCanvasInStage, useCanvasSize } from './hooks/useCanvasSize';
import { useParticleRenderer, createParticleRendererBuffers, ParticleRendererRefs } from './hooks/useParticleRenderer';
import { ActiveCluster, AssetCacheEntry } from './hooks/types';
import { configureWebGPUColorPipeline, resolveRendererBackend } from './r3fRendererSupport';
import { InstancedParticles } from './r3f/InstancedParticles';
import { ParticlePoints } from './r3f/ParticlePoints';
import { PostProcessing } from './r3f/PostProcessing';

type Props = {
  settings: AppSettings;
  sidebarOpen?: boolean;
  emoteQueueRef: MutableRefObject<QueuedEmoteCluster[]>;
  onQueueProcessed: (item: QueuedEmoteCluster) => void;
  resetSceneReceiptsRef?: MutableRefObject<(() => void) | null>;
  systemRef?: MutableRefObject<ParticleSystem | null>;
  simulationCanvasRef?: MutableRefObject<HTMLCanvasElement | null>;
  breakout?: {
    id: number;
    game: BreakoutGame;
    hasCluster: (id: string) => boolean;
    onHit: (id: string) => void;
    onFinish: () => void;
  } | null;
};

type CameraSyncProps = {
  width: number;
  height: number;
};

type ParticleSceneProps = {
  settingsRef: MutableRefObject<AppSettings>;
  requestSizeRef: MutableRefObject<{ width: number; height: number }>;
  systemRef: MutableRefObject<ParticleSystem | null>;
  animationControllerRef: MutableRefObject<AnimationController | null>;
  activeClustersRef: MutableRefObject<Map<string, ActiveCluster>>;
  pendingMaxParticlesRef: MutableRefObject<number | null>;
  initializeSystem: (maxParticles: number) => void;
  maxParticles: number;
  bloomIntensity: number;
};

// WebGL Crash Protection Constants
const MAX_RENDERER_RETRIES = 5;
const INITIAL_RETRY_DELAY_MS = 200;
const MAX_RETRY_DELAY_MS = 3000;
const CONTEXT_LOSS_COOLDOWN_MS = 1500;
const CRASH_LOOP_WINDOW_MS = 10000;
const MAX_FAILURES_IN_WINDOW = 3;

// Render low-res and upscale with pixelated interpolation for the Noita aesthetic.
export const CANVAS_DOWNSAMPLE_FACTOR = DEFAULT_SCREEN_PIXEL_SCALE;

export function getDownsampledCanvasStyle(
  width: number,
  height: number,
  screenPixelScale = CANVAS_DOWNSAMPLE_FACTOR
) {
  return {
    width: `${width * screenPixelScale}px`,
    height: `${height * screenPixelScale}px`,
    imageRendering: 'pixelated' as const,
  };
}

export function initializeParticleRuntime(
  maxParticles: number,
  systemRef: MutableRefObject<ParticleSystem | null>,
  animationControllerRef: MutableRefObject<AnimationController | null>,
  activeClustersRef: MutableRefObject<Map<string, unknown>>
) {
  systemRef.current?.dispose();
  systemRef.current = new ParticleSystem(maxParticles);
  animationControllerRef.current = new AnimationController();
  activeClustersRef.current.clear();
}

function CameraSync({ width, height }: CameraSyncProps) {
  const get = useThree((state) => state.get);
  const camera = useThree((state) => state.camera);

  useEffect(() => {
    const currentCamera = get().camera;
    if (!(currentCamera instanceof THREE.OrthographicCamera)) {
      return;
    }
    const orthographicCamera = currentCamera;
    const halfW = width / 2;
    const halfH = height / 2;
    if (
      orthographicCamera.left === -halfW
      && orthographicCamera.right === halfW
      && orthographicCamera.top === halfH
      && orthographicCamera.bottom === -halfH
    ) {
      return;
    }
    orthographicCamera.left = -halfW;
    orthographicCamera.right = halfW;
    orthographicCamera.top = halfH;
    orthographicCamera.bottom = -halfH;
    orthographicCamera.updateProjectionMatrix();
  }, [get, camera, width, height]);

  return null;
}

function WebGLContextHandler({ onContextLoss }: { onContextLoss: (e?: Event) => void }) {
  const gl = useThree((state) => state.gl);

  useEffect(() => {
    const canvas = gl.domElement;
    if (!canvas) return;

    const handler = (e: Event) => {
      e.preventDefault();
      onContextLoss(e);
    };

    canvas.addEventListener('webglcontextlost', handler, { passive: false });
    canvas.addEventListener('webglcontextcreationerror', onContextLoss);

    return () => {
      canvas.removeEventListener('webglcontextlost', handler);
      canvas.removeEventListener('webglcontextcreationerror', onContextLoss);
    };
  }, [gl, onContextLoss]);

  return null;
}

function ParticleScene({
  settingsRef,
  requestSizeRef,
  systemRef,
  animationControllerRef,
  activeClustersRef,
  pendingMaxParticlesRef,
  initializeSystem,
  maxParticles,
  bloomIntensity,
}: ParticleSceneProps) {
  const gl = useThree((state) => state.gl);
  const isWebGPURenderer = Boolean((gl as { isWebGPURenderer?: boolean }).isWebGPURenderer);

  // Create refs for the renderer
  const squareMeshRef = useRef<THREE.InstancedMesh>(null);
  const circleMeshRef = useRef<THREE.InstancedMesh>(null);
  const trailPointsRef = useRef<THREE.Points | THREE.InstancedMesh>(null);
  const effectPointsRef = useRef<THREE.Points | THREE.InstancedMesh>(null);
  const glowPointsRef = useRef<THREE.Points | THREE.InstancedMesh>(null);
  const trailAttrsRef = useRef<{ pos: THREE.BufferAttribute; color: THREE.BufferAttribute; alpha: THREE.BufferAttribute; size: THREE.BufferAttribute } | null>(null);
  const effectAttrsRef = useRef<{ pos: THREE.BufferAttribute; color: THREE.BufferAttribute; alpha: THREE.BufferAttribute; size: THREE.BufferAttribute } | null>(null);
  const glowAttrsRef = useRef<{ pos: THREE.BufferAttribute; color: THREE.BufferAttribute; alpha: THREE.BufferAttribute; size: THREE.BufferAttribute } | null>(null);
  const effectColorCacheRef = useRef<Map<string, { r: number; g: number; b: number }>>(new Map());

  const refs: ParticleRendererRefs = {
    squareMeshRef,
    circleMeshRef,
    trailPointsRef,
    effectPointsRef,
    glowPointsRef,
    trailAttrsRef,
    effectAttrsRef,
    glowAttrsRef,
    effectColorCacheRef,
  };

  // Create buffers
  const buffers = useMemo(() => createParticleRendererBuffers(maxParticles), [maxParticles]);

  // Use the renderer hook
  useParticleRenderer(refs, buffers, {
    settingsRef,
    requestSizeRef,
    systemRef,
    animationControllerRef,
    activeClustersRef,
    pendingMaxParticlesRef,
    initializeSystem,
    maxParticles,
  });

  return (
    <>
      <InstancedParticles refs={refs} buffers={buffers} maxParticles={maxParticles} isWebGPURenderer={isWebGPURenderer} />
      <ParticlePoints refs={refs} buffers={buffers} isWebGPURenderer={isWebGPURenderer} />
      <PostProcessing isWebGPURenderer={isWebGPURenderer} bloomIntensity={bloomIntensity} />
    </>
  );
}

const R3FCanvas: React.FC<Props> = React.memo(({
  settings,
  sidebarOpen = false,
  emoteQueueRef,
  onQueueProcessed, 
  resetSceneReceiptsRef,
  systemRef: externalSystemRef,
  simulationCanvasRef: externalCanvasRef,
  breakout
}) => {
  const emoteQueueVersion = useUIStore(selectEmoteQueueVersion);
  const localSimulationCanvasRef = useRef<HTMLCanvasElement>(null);
  const simulationCanvasRef = externalCanvasRef || localSimulationCanvasRef;

  const settingsRef = useRef<AppSettings>(settings);
  const emoteQueueVersionRef = useRef(emoteQueueVersion);
  const [webGPUFailed, setWebGPUFailed] = useState(false);
  const [previousGPUPreference, setPreviousGPUPreference] = useState(settings.r3fPreferWebGPU);
  if (previousGPUPreference !== settings.r3fPreferWebGPU) {
    setPreviousGPUPreference(settings.r3fPreferWebGPU);
    setWebGPUFailed(false);
  }
  const hasWebGPU = typeof navigator !== 'undefined' && 'gpu' in navigator;
  const useWebGPU = !webGPUFailed && resolveRendererBackend(settings.r3fPreferWebGPU, hasWebGPU).useWebGPU;
  const canvasSize = useCanvasSize(
    settings.canvasWidth,
    settings.canvasHeight,
    settings.screenPixelScale,
  );
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageBounds, setStageBounds] = useState(() => ({
    width: typeof window === 'undefined' ? 800 : window.innerWidth,
    height: typeof window === 'undefined' ? 600 : window.innerHeight,
  }));
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => {
      const { width, height } = stage.getBoundingClientRect();
      setStageBounds(prev => prev.width === width && prev.height === height ? prev : { width, height });
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(stage);
    window.addEventListener('resize', measure, { passive: true });
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, []);
  const canvasSizeRef = useRef(canvasSize);
  const requestSizeRef = useRef<{ width: number; height: number }>(canvasSize);
  const isProcessingRef = useRef(false);
  const nextIdRef = useRef(0);

  const localSystemRef = useRef<ParticleSystem | null>(null);
  const systemRef: MutableRefObject<ParticleSystem | null> = externalSystemRef ?? localSystemRef;
  const systemRefRef = useRef(systemRef);
  useEffect(() => { systemRefRef.current = systemRef; }, [systemRef]);
  const animationControllerRef = useRef<AnimationController | null>(null);

  // Renderer Crash Protection & Context Loss State
  const failureTimestampsRef = useRef<number[]>([]);
  const retryCountRef = useRef(0);
  const retryBackoffTimerRef = useRef<number | null>(null);
  const contextLossTimerRef = useRef<number | null>(null);
  const isInCrashLoopRef = useRef(false);
  const canvasKeyRef = useRef(0);
  const hasContextLossRef = useRef(false);
  const [canvasKey, setCanvasKey] = useState(0);
  const [rendererDisabled, setRendererDisabled] = useState(false);
  
  const activeClustersRef = useRef<Map<string, ActiveCluster>>(new Map());
  const assetCacheRef = useRef<Map<string, AssetCacheEntry>>(new Map());
  const pendingMaxParticlesRef = useRef<number | null>(null);

  const initializeSystem = useCallback((maxParticles: number) => {
    initializeParticleRuntime(maxParticles, systemRefRef.current, animationControllerRef, activeClustersRef);
  }, []);

  const { workerRef, workerCallbacksRef, hiddenContainerRef, loadImg, imageCacheRef } = useEmoteLoader();

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    emoteQueueVersionRef.current = emoteQueueVersion;
  }, [emoteQueueVersion]);

  useEffect(() => {
    canvasSizeRef.current = canvasSize;
  }, [canvasSize]);

  // Expose debug state for runtime inspection via browser console
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as Record<string, unknown>).__DEBUG__ = {
      get system() { return systemRef.current; },
      get activeCount() { return systemRef.current?.activeCount ?? -1; },
      get maxParticles() { return systemRef.current?.maxParticles ?? -1; },
      get emoteQueueLength() { return emoteQueueRef.current.length; },
      get emoteQueueVersion() { return emoteQueueVersionRef.current; },
      get isProcessing() { return isProcessingRef.current; },
      get activeClusters() { return activeClustersRef.current.size; },
      get canvasSize() { return canvasSizeRef.current; },
      get settings() { return settingsRef.current; },
    };

    return () => {
      delete (window as unknown as Record<string, unknown>).__DEBUG__;
    };
  }, [emoteQueueRef, systemRef]);

  const createWebGPURenderer = useCallback(async (props: Record<string, unknown>) => {
    try {
      const webgpu = await import('three/webgpu');
      const renderer = new webgpu.WebGPURenderer({
        ...props,
        alpha: true,
        antialias: false,
        powerPreference: 'high-performance',
      } as never);
      await renderer.init();
      configureWebGPUColorPipeline(renderer);
      return renderer;
    } catch (error) {
      console.warn('[R3FCanvas] WebGPU init failed, falling back to WebGL.', error);
      setWebGPUFailed(true);
      return new THREE.WebGLRenderer({
        ...props,
        alpha: true,
        antialias: false,
        powerPreference: 'high-performance',
      } as THREE.WebGLRendererParameters);
    }
  }, []);

  // Crash Loop Detection & Renderer Failure Handler
  const handleRendererFailure = useCallback(() => {
    const now = performance.now();

    // Record failure timestamp
    failureTimestampsRef.current.push(now);

    // Trim failures outside detection window
    failureTimestampsRef.current = failureTimestampsRef.current.filter(
      t => now - t < CRASH_LOOP_WINDOW_MS
    );

    if (failureTimestampsRef.current.length >= MAX_FAILURES_IN_WINDOW) {
      isInCrashLoopRef.current = true;
      console.error(
        `[R3FCanvas] Crash loop detected (${failureTimestampsRef.current.length} failures in ${CRASH_LOOP_WINDOW_MS / 1000}s). Disabling 3D renderer.`
      );
      setRendererDisabled(true);
      return;
    }

    // Calculate exponential backoff delay
    const retryDelay = Math.min(
      INITIAL_RETRY_DELAY_MS * Math.pow(2, retryCountRef.current),
      MAX_RETRY_DELAY_MS
    );

    retryCountRef.current += 1;

    if (retryCountRef.current > MAX_RENDERER_RETRIES) {
      console.error('[R3FCanvas] Max renderer retries exceeded. Disabling renderer.');
      setRendererDisabled(true);
      return;
    }

    console.warn(
      `[R3FCanvas] Renderer failure, retrying in ${retryDelay}ms (attempt ${retryCountRef.current}/${MAX_RENDERER_RETRIES})`
    );

    // Schedule remount with backoff
    if (retryBackoffTimerRef.current) {
      window.clearTimeout(retryBackoffTimerRef.current);
    }

    retryBackoffTimerRef.current = window.setTimeout(() => {
      // Increment canvas key to force full Canvas remount
      canvasKeyRef.current += 1;
      setCanvasKey(canvasKeyRef.current);
      hasContextLossRef.current = false;
    }, retryDelay);
  }, []);

  // WebGL Context Loss Recovery Handler
  const handleContextLoss = useCallback((e?: Event) => {
    e?.preventDefault();

    if (hasContextLossRef.current) return;
    hasContextLossRef.current = true;

    console.warn('[R3FCanvas] WebGL context lost. Initiating recovery sequence.');

    initializeSystem(settingsRef.current.maxParticles);

    const timerId = window.setTimeout(() => {
      handleRendererFailure();
    }, CONTEXT_LOSS_COOLDOWN_MS);
    contextLossTimerRef.current = timerId;
  }, [handleRendererFailure, initializeSystem]);

  useEffect(() => {
    const system = systemRef.current;
    if (!system || (system.activeCount === 0 && system.reactionEffects.length === 0)) {
      initializeSystem(settings.maxParticles);
      pendingMaxParticlesRef.current = null;
      return;
    }

    pendingMaxParticlesRef.current = settings.maxParticles;
  }, [settings.maxParticles, initializeSystem, systemRef]);

  useEffect(() => {
    requestSizeRef.current = canvasSize;
    if (simulationCanvasRef.current) {
      simulationCanvasRef.current.width = canvasSize.width;
      simulationCanvasRef.current.height = canvasSize.height;
    }
  }, [canvasSize, simulationCanvasRef]);

  // Reset retry state on successful render
  useEffect(() => {
    if (!rendererDisabled && retryCountRef.current > 0) {
      const timer = window.setTimeout(() => {
        retryCountRef.current = 0;
        isInCrashLoopRef.current = false;
        failureTimestampsRef.current = [];
        console.info('[R3FCanvas] Renderer stable, reset retry counters.');
      }, 5000);

      return () => window.clearTimeout(timer);
    }
  }, [canvasKey, rendererDisabled]);

  // Cleanup timers and runtime on unmount or owner replacement
  useEffect(() => {
    const activeClusters = activeClustersRef.current;
    return () => {
      if (retryBackoffTimerRef.current) {
        window.clearTimeout(retryBackoffTimerRef.current);
      }
      if (contextLossTimerRef.current) {
        window.clearTimeout(contextLossTimerRef.current);
      }
      systemRef.current?.dispose();
      systemRef.current = null;
      activeClusters.clear();
    };
  }, [systemRef]);

  // Retire receipts synchronously with App's offline scene reset, before
  // the connector can deliver live messages or a pending spawn can resume.
  useEffect(() => {
    if (!resetSceneReceiptsRef) return;
    const reset = () => activeClustersRef.current.clear();
    resetSceneReceiptsRef.current = reset;
    return () => {
      if (resetSceneReceiptsRef.current === reset) resetSceneReceiptsRef.current = null;
    };
  }, [resetSceneReceiptsRef]);

  useParticleSpawner({
    emoteQueueRef,
    emoteQueueVersion,
    onQueueProcessed,
    loadImg,
    settingsRef,
    isProcessingRef,
    systemRef,
    animationControllerRef,
    canvasRef: simulationCanvasRef,
    workerRef,
    workerCallbacksRef,
    hiddenContainerRef,
    activeClustersRef,
    nextIdRef,
    assetCacheRef,
    imageCacheRef,
  });

  const width = canvasSize.width;
  const height = canvasSize.height;

  const cameraConfig = useMemo(
    () => ({
      position: [0, 0, 100] as [number, number, number],
      zoom: 1,
      near: 0.1,
      far: 1000,
      left: -width / 2,
      right: width / 2,
      top: height / 2,
      bottom: -height / 2,
    }),
    [width, height]
  );

  const containerStyle = useMemo(() => ({
    ...getDownsampledCanvasStyle(width, height, settings.screenPixelScale),
    ...fitCanvasInStage(width, height, stageBounds.width, stageBounds.height, settings.screenPixelScale),
  }), [width, height, stageBounds.width, stageBounds.height, settings.screenPixelScale]);

  const glConfig = useMemo(() => {
    if (useWebGPU) return createWebGPURenderer as never;
    return {
      alpha: true,
      antialias: false,
      powerPreference: 'high-performance' as const,
      failIfMajorPerformanceCaveat: false,
      preserveDrawingBuffer: false,
    };
  }, [useWebGPU, createWebGPURenderer]);

  if (rendererDisabled) {
    return (
      <>
        <div className="fixed inset-0 flex items-center justify-center pointer-events-none">
          <div className="bg-slate-900/80 px-4 py-2 rounded text-slate-300 text-sm">
            Renderer temporarily disabled after repeated failures. Refresh the page to re-enable.
          </div>
        </div>
        <canvas ref={simulationCanvasRef} className="hidden" aria-hidden="true" />
        <div
          ref={hiddenContainerRef}
          className="hidden-images pointer-events-none"
          aria-hidden="true"
          style={{
            position: 'fixed',
            left: '-9999px',
            top: '-9999px',
            width: '1px',
            height: '1px',
            opacity: 0,
          }}
        />
      </>
    );
  }

  return (
    <>
      <div
        ref={stageRef}
        className={`overlay-canvas-stage ${sidebarOpen ? 'overlay-canvas-stage--settings-open' : ''}`}
      >
        <div style={{ ...containerStyle, position: 'relative' }}>
          <Canvas
            key={`${canvasKey}-${useWebGPU ? 'webgpu' : 'webgl'}`}
            orthographic
            flat={useWebGPU}
            dpr={1}
            style={{ imageRendering: 'pixelated' }}
            camera={cameraConfig}
            gl={glConfig}
            onError={(error) => {
              console.error('[R3FCanvas] Renderer error:', error);
              handleRendererFailure();
            }}
          >
            <CameraSync width={width} height={height} />
            {!useWebGPU && <WebGLContextHandler onContextLoss={handleContextLoss} />}
            <ParticleScene
              settingsRef={settingsRef}
              requestSizeRef={requestSizeRef}
              systemRef={systemRef}
              animationControllerRef={animationControllerRef}
              activeClustersRef={activeClustersRef}
              pendingMaxParticlesRef={pendingMaxParticlesRef}
              initializeSystem={initializeSystem}
              maxParticles={settings.maxParticles}
              bloomIntensity={settings.bloomIntensity}
            />
          </Canvas>
          {breakout && (
            <BreakoutOverlay key={breakout.id} game={breakout.game}
              hasCluster={breakout.hasCluster} onHit={breakout.onHit}
              onFinish={breakout.onFinish} />
          )}
        </div>
      </div>

      <canvas ref={simulationCanvasRef} className="hidden" aria-hidden="true" />
      <div
        ref={hiddenContainerRef}
        className="hidden-images pointer-events-none"
        aria-hidden="true"
        style={{
          position: 'fixed',
          left: '-9999px',
          top: '-9999px',
          width: '1px',
          height: '1px',
          opacity: 0,
        }}
      />
    </>
  );
});

export default R3FCanvas;
