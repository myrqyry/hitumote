import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DEFAULT_SETTINGS } from '../constants';
import {
  makeClusterKey,
  makeProcessingSignature,
  useParticleSpawner,
} from '../components/hooks/useParticleSpawner';
import type { QueuedEmoteCluster } from '../types';
import { removeQueuedCluster } from '../utils/sandbox';
import type { ParticleSystem } from '../utils/physicsEngine';
import { MAX_MATERIAL_MOTION_LIFETIME_MS } from '../utils/materialMotion';

describe('queued emotes during renderer initialization', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('holds queued emotes while canvas/system are unavailable, then spawns exactly once', async () => {
    vi.useFakeTimers();
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    const url = 'https://cdn.example/emote.png';
    const cluster = {
      id: 'queued-1',
      base: { code:'hi',id:'hi',url,provider:'twitch',zeroWidth:false },
      overlays: [],
    } as never;
    const settings = { ...DEFAULT_SETTINGS };
    const materialMap = { width: 2, height: 2, particles: [{ id: 'pixel' }] };
    const system = {
      freeIndices: [0, 1, 2, 3],
      maxParticles: 4,
      reserveSpawnSpot: vi.fn(() => ({ x: 10, y: 20 })),
      addObstacle: vi.fn(),
      spawnFromMaterialMap: vi.fn(),
      removeObstacle: vi.fn(),
    } as unknown as ParticleSystem;
    const key = makeClusterKey(
      cluster,
      makeProcessingSignature(settings, settings.paletteSize),
    );
    const ctx = { getImageData: vi.fn() } as unknown as CanvasRenderingContext2D;
    const image = {width: 2, height: 2, data: new Uint8ClampedArray(16)} as ImageData;
    const processedCluster = {
      canvas: document.createElement('canvas'), ctx, layers: [],
      w: 2, h: 2, scale: 1, isAnimated: false,
      origW: 2, origH: 2, sampleScale: 1,
      staticPixelCache: image,
      startTime: 0, emoteUrl: url,
    };
    const args: Parameters<typeof useParticleSpawner>[0] = {
      emoteQueueRef: {current:[cluster]},
      emoteQueueVersion: 1,
      onQueueProcessed: vi.fn(),
      loadImg: vi.fn(),
      settingsRef: {current:settings},
      isProcessingRef: {current:false},
      systemRef: {current:null},
      animationControllerRef:{current:null},
      canvasRef:{current:null},
      workerRef:{current:null},
      workerCallbacksRef:{current:new Map()},
      hiddenContainerRef:{current:null},
      activeClustersRef:{current:new Map()},
      nextIdRef:{current:0},
      assetCacheRef:{current:new Map([[key, {
        img: document.createElement('img'),
        isAnimated: false,
        processedMaterialMap: materialMap as never,
        processedCluster,
      }]])},
      imageCacheRef:{current:new Map()},
    };
    args.onQueueProcessed = vi.fn(() => {
      args.emoteQueueRef.current.shift();
    });
    function Harness() {
      useParticleSpawner(args);
      return null;
    }
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async()=>{root.render(<Harness />);});
      expect(args.emoteQueueRef.current).toHaveLength(1);
      expect(args.onQueueProcessed).not.toHaveBeenCalled();
      await act(async()=>{vi.advanceTimersByTime(750);});
      expect(args.emoteQueueRef.current).toHaveLength(1);
      expect(args.onQueueProcessed).not.toHaveBeenCalled();

      args.canvasRef.current = document.createElement('canvas');
      await act(async()=>{vi.advanceTimersByTime(250);});
      expect(args.emoteQueueRef.current).toHaveLength(1);

      args.systemRef.current = system;
      await act(async()=>{vi.advanceTimersByTime(250);});
      expect(args.onQueueProcessed).toHaveBeenCalledTimes(1);
      expect(args.emoteQueueRef.current).toHaveLength(0);
      expect(system.reserveSpawnSpot).toHaveBeenCalledTimes(1);
      expect(system.spawnFromMaterialMap).toHaveBeenCalledTimes(1);
      // Spawn placement reservations must not become invisible physical shelves.
      expect(system.addObstacle).not.toHaveBeenCalled();
      expect(args.activeClustersRef.current.size).toBe(1);
      expect([...args.activeClustersRef.current.values()][0]).toMatchObject({
        emoteUrl: url, w: 2, h: 2, staticPixelCache: image,
      });
      expect(args.loadImg).not.toHaveBeenCalled();
      // The spawned cluster's frame-data cleanup timer must be canceled on
      // unmount, without touching the emitted particles.
      expect(vi.getTimerCount()).toBeGreaterThan(0);
    } finally {
      await act(async()=>{root.unmount();});
      expect(vi.getTimerCount()).toBe(0);
      container.remove();
      delete (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT;
    }
  });

  it.each([false, true])('reuses cached frames across providers and applies charge/limit (animated=%s)', async (animated) => {
    vi.useFakeTimers();
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    const url = 'https://shared.example/emote.png';
    const makeEmote = (id:string, provider:'twitch'|'kick'|'7tv') => ({
      id, base:{id,code:'Same',url,provider,zeroWidth:false as const},overlays:[],
    });
    const input = [makeEmote('a','twitch'),makeEmote('b','kick'),makeEmote('c','7tv')];
    const settings={...DEFAULT_SETTINGS,maxTotalDuplicateEmotes:2,duplicateChargeEnabled:true};
    const template = {
      canvas:document.createElement('canvas'),
      ctx:{getImageData:vi.fn()} as unknown as CanvasRenderingContext2D,
      layers:[],w:2,h:2,scale:1,isAnimated:animated,
      emoteUrl:url,origW:2,origH:2,sampleScale:1,
      staticPixelCache:{width:2,height:2,data:new Uint8ClampedArray(16)} as ImageData,
      animationData:{
        frames: animated ? [
          {data:{width:2,height:2,data:new Uint8ClampedArray(16)} as ImageData,timestamp:0,duration:100},
          {data:{width:2,height:2,data:new Uint8ClampedArray(16).fill(255)} as ImageData,timestamp:100,duration:100},
        ] : [],isAnimated:animated,
        phases:[
          {type:'assemble' as const,startTime:0,duration:settings.assemblyDuration},
          {type:'sustain' as const,startTime:settings.assemblyDuration,duration:settings.sustainDuration},
          {type:'destruct' as const,
            startTime:settings.assemblyDuration+settings.sustainDuration,
            duration:MAX_MATERIAL_MOTION_LIFETIME_MS},
        ],
        totalDuration:settings.assemblyDuration+settings.sustainDuration+MAX_MATERIAL_MOTION_LIFETIME_MS,
      },
    };
    const key=makeClusterKey(input[0],makeProcessingSignature(settings,settings.paletteSize));
    const system = {
      freeIndices:[0,1,2,3,4,5],maxParticles:6,
      reserveSpawnSpot:vi.fn(()=>({x:5,y:10})),
      addObstacle:vi.fn(),removeObstacle:vi.fn(),
      spawnFromMaterialMap:vi.fn(),
    } as unknown as ParticleSystem;
    const refs: Parameters<typeof useParticleSpawner>[0] = {
      emoteQueueRef:{current:input},
      emoteQueueVersion:1,
      onQueueProcessed:vi.fn(),
      loadImg:vi.fn(),
      settingsRef:{current:settings},isProcessingRef:{current:false},
      systemRef:{current:system},animationControllerRef:{current:null},
      canvasRef:{current:document.createElement('canvas')},
      workerRef:{current:null},workerCallbacksRef:{current:new Map()},
      hiddenContainerRef:{current:null},activeClustersRef:{current:new Map()},
      nextIdRef:{current:0},
      assetCacheRef:{current:new Map([[key,{
        img:document.createElement('img'),isAnimated:animated,
        processedMaterialMap:{width:2,height:2,isAnimated:animated,particles:[{localX:0,localY:0}]} as never,
        processedCluster:template,
      }]])},
      imageCacheRef:{current:new Map()},
    };
    const notified=vi.fn();
    function Harness() {
      const [version,setVersion]=useState(1);
      useParticleSpawner({...refs,emoteQueueVersion:version,onQueueProcessed:()=>{
        refs.emoteQueueRef.current.shift();
        notified();
        setVersion(v=>v+1);
      }});
      return null;
    }
    const root=createRoot(document.createElement('div'));
    try {
      await act(async()=>{root.render(<Harness />);});
      expect(notified).toHaveBeenCalledTimes(3);
      expect(refs.emoteQueueRef.current).toHaveLength(0);
      expect(system.spawnFromMaterialMap).toHaveBeenCalledTimes(2);
      expect(refs.activeClustersRef.current.size).toBe(2);
      expect(refs.loadImg).not.toHaveBeenCalled();
      if (animated) {
        expect((system.spawnFromMaterialMap as ReturnType<typeof vi.fn>).mock.calls[0][6]).toBe(template.animationData.frames[0].data);
        expect([...refs.activeClustersRef.current.values()][0].animationData?.frames).toBe(template.animationData.frames);
      }
      const durations=(system.spawnFromMaterialMap as ReturnType<typeof vi.fn>)
        .mock.calls.map(call=>call[3].sustainDuration);
      expect(durations[0]).toBeCloseTo(settings.sustainDuration);
      expect(durations[1]).toBeCloseTo(settings.sustainDuration*1.2);
      const live=[...refs.activeClustersRef.current.values()];
      expect(live.every(c=>c.emoteUrl===url)).toBe(true);
      expect(live.map(c=>c.animationData?.totalDuration)).toEqual([
        settings.assemblyDuration + settings.sustainDuration + MAX_MATERIAL_MOTION_LIFETIME_MS,
        settings.assemblyDuration + settings.sustainDuration*1.2 + MAX_MATERIAL_MOTION_LIFETIME_MS,
      ]);
      // The reusable asset receipt is unchanged by per-spawn charge.
      expect(template.animationData.phases[1].duration).toBe(settings.sustainDuration);
    } finally {
      await act(async()=>{root.unmount();});
      expect(vi.getTimerCount()).toBe(0);
      delete (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT;
    }
  });

  it('discards a delayed preview without consuming or retrying the replacement live request', async () => {
    const preview:QueuedEmoteCluster={id:'sandbox-1',preview:true,base:{id:'preview',code:'p',url:'/preview.svg',provider:'custom',zeroWidth:false},overlays:[]};
    const live:QueuedEmoteCluster={id:'live-1',base:{id:'live',code:'l',url:'/live.svg',provider:'custom',zeroWidth:false},overlays:[]};
    let finish!:(img:HTMLImageElement)=>void;
    const imagePromise=new Promise<HTMLImageElement>(r=>{finish=r;});
    const settings={...DEFAULT_SETTINGS,safeEmoteMode:true};
    const system={freeIndices:[0,1,2,3],maxParticles:4,reserveSpawnSpot:vi.fn(()=>({x:1,y:1})),spawnFromMaterialMap:vi.fn(),spawnParticlesFromLayers:vi.fn()} as unknown as ParticleSystem;
    const canvas=document.createElement('canvas');
    const img=document.createElement('img');
    const processed={canvas,ctx:{} as CanvasRenderingContext2D,layers:[],w:1,h:1,scale:1,isAnimated:false};
    const key=makeClusterKey(live,makeProcessingSignature(settings,settings.paletteSize));
    const refs:Parameters<typeof useParticleSpawner>[0]={
      emoteQueueRef:{current:[preview]},emoteQueueVersion:1,onQueueProcessed:vi.fn(),
      loadImg:vi.fn(()=>imagePromise),settingsRef:{current:settings},isProcessingRef:{current:false},
      systemRef:{current:system},animationControllerRef:{current:null},canvasRef:{current:canvas},
      workerRef:{current:null},workerCallbacksRef:{current:new Map()},hiddenContainerRef:{current:null},
      activeClustersRef:{current:new Map()},nextIdRef:{current:0},imageCacheRef:{current:new Map()},
      assetCacheRef:{current:new Map([[key,{img,isAnimated:false,processedCluster:processed,processedMaterialMap:{width:1,height:1,particles:[{}]} as never}]])},
    };
    const finished:QueuedEmoteCluster[]=[];
    function Harness(){
      const [version,setVersion]=useState(1);
      useParticleSpawner({...refs,emoteQueueVersion:version,onQueueProcessed:item=>{
        finished.push(item);removeQueuedCluster(refs.emoteQueueRef.current,item);setVersion(v=>v+1);
      }});
      return null;
    }
    const root=createRoot(document.createElement('div'));
    (globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
    try{
      await act(async()=>{root.render(<Harness/>);});
      expect(refs.loadImg).toHaveBeenCalledTimes(1);
      refs.emoteQueueRef.current=[live];
      await act(async()=>{finish(img);});
      expect(finished).toEqual([preview,live]);
      expect(refs.emoteQueueRef.current).toEqual([]);
      expect(system.reserveSpawnSpot).toHaveBeenCalledTimes(1);
      expect(system.spawnFromMaterialMap).toHaveBeenCalledTimes(1);
      expect(system.spawnParticlesFromLayers).not.toHaveBeenCalled();
      expect([...refs.activeClustersRef.current.values()][0].emoteUrl).toBe('/live.svg');
    }finally{await act(async()=>{root.unmount();});}
  });

  it('cancels a pending readiness retry when its canvas unmounts', async () => {
    vi.useFakeTimers();
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    const args: Parameters<typeof useParticleSpawner>[0] = {
      emoteQueueRef:{current:[{id:'pending'} as never]},
      emoteQueueVersion:1,
      onQueueProcessed:vi.fn(),loadImg:vi.fn(),
      settingsRef:{current:DEFAULT_SETTINGS},
      isProcessingRef:{current:false},
      systemRef:{current:null},animationControllerRef:{current:null},
      canvasRef:{current:null},workerRef:{current:null},
      workerCallbacksRef:{current:new Map()},hiddenContainerRef:{current:null},
      activeClustersRef:{current:new Map()},nextIdRef:{current:0},
      assetCacheRef:{current:new Map()},imageCacheRef:{current:new Map()},
    };
    function Harness(){useParticleSpawner(args);return null;}
    const el=document.createElement('div'); const root=createRoot(el);
    try {
      await act(async()=>{root.render(<Harness />);});
      expect(vi.getTimerCount()).toBeGreaterThan(0);
      await act(async()=>{root.unmount();});
      expect(vi.getTimerCount()).toBe(0);
      expect(args.emoteQueueRef.current).toHaveLength(1);
      expect(args.onQueueProcessed).not.toHaveBeenCalled();
    } finally {
      delete (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT;
    }
  });
});
