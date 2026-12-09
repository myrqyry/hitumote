import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import type { QueuedEmoteCluster } from '../types';
import { MAX_MATERIAL_MOTION_LIFETIME_MS } from '../utils/materialMotion';
import {
  countRequiredParticles,
  trimProcessedAssetCache,
  getEmoteProcessingDimensions,
  getParticleCapacityState,
  getSpawnRetryKey,
  makeClusterKey,
  makeProcessingSignature,
  alignSpawnAnimationLifetime,
  beginClusterPlayback,
  normalizeEmoteDimensions,
  resolveProcessingPaletteSize,
  shouldDeferQueuedEmote,
} from '../components/hooks/useParticleSpawner';

const emote = (url: string): QueuedEmoteCluster['base'] =>
  ({ code: url, id: url, url, provider: '7tv', zeroWidth: false });

describe('makeClusterKey', () => {
  const cluster: QueuedEmoteCluster = {
    id: 'cluster-1',
    base: emote('https://cdn.example/base.png'),
    overlays: [
      emote('https://cdn.example/one.png'),
      emote('https://cdn.example/two.png'),
    ],
  };

  it('builds a stable cache key from the base and overlay urls', () => {
    expect(makeClusterKey(cluster)).toBe(
      JSON.stringify([cluster.base.url, cluster.overlays.map((overlay) => overlay.url), ''])
    );
  });

  it('includes processing state when provided', () => {
    expect(makeClusterKey(cluster, 'theme:rosy42|quant:16')).toBe(
      JSON.stringify([cluster.base.url, cluster.overlays.map((overlay) => overlay.url), 'theme:rosy42|quant:16'])
    );
  });
});

describe('boosted cached and fresh animation lifetime', () => {
  it('retimes actual phases without mutating the reusable cached source frames', () => {
    const settings = {...DEFAULT_SETTINGS,assemblyDuration:100};
    const original = {
      frames:[],
      isAnimated:false,
      phases:[
        {type:'assemble' as const,startTime:0,duration:100},
        {type:'sustain' as const,startTime:100,duration:1000},
        {type:'destruct' as const,startTime:1100,duration:500},
      ],
      totalDuration:1600,
    };
    const boost=alignSpawnAnimationLifetime(original,settings,1200);
    expect(boost?.phases).toEqual([
      {type:'assemble',startTime:0,duration:100},
      {type:'sustain',startTime:100,duration:1200},
      {type:'destruct',startTime:1300,duration:MAX_MATERIAL_MOTION_LIFETIME_MS},
    ]);
    expect(boost?.totalDuration).toBe(1300 + MAX_MATERIAL_MOTION_LIFETIME_MS);
    expect(original.phases[1].duration).toBe(1000);
    expect(alignSpawnAnimationLifetime(undefined,settings,1200)).toBeUndefined();
  });
});

describe('animation clock starts when particles actually spawn', () => {
  it('discards time already spent fetching and preprocessing animation frames', () => {
    const cluster = { startTime: 1000, isAnimated: true };
    // Asset preparation took five seconds, but no particles existed until now.
    beginClusterPlayback(cluster, 6000);
    expect(cluster.startTime).toBe(6000);
    // All frame phases must be relative to actual spawn, not time spent decoding.
    const phases = [{ type: 'assemble', startTime: 0, duration: 1000 },
      { type: 'sustain', startTime: 1000, duration: 2000 }];
    const elapsed = 6100 - cluster.startTime;
    expect(phases.find(phase => elapsed >= phase.startTime &&
      elapsed < phase.startTime + phase.duration)?.type).toBe('assemble');
  });
});

describe('unambiguous cluster identity', () => {
  it('distinguishes overlay boundaries even when old URL concatenation collides', () => {
    const base = emote('https://cdn.example/base');
    const one: QueuedEmoteCluster = { id: 'a', base, overlays: [
      emote('https://cdn.example/a'), emote('https://cdn.example/b'),
    ] };
    const two: QueuedEmoteCluster = { id: 'b', base, overlays: [
      emote('https://cdn.example/ahttps://cdn.example/b'),
    ] };
    // Both inputs produced exactly the same old key, despite different images.
    expect(one.base.url + one.overlays.map((o: {url:string})=>o.url).join(''))
      .toBe(two.base.url + two.overlays.map((o: {url:string})=>o.url).join(''));
    expect(makeClusterKey(one,'theme:rosy42')).not.toBe(makeClusterKey(two,'theme:rosy42'));
  });

  it('distinguishes signature boundaries from URLs', () => {
    const one: QueuedEmoteCluster = { id: 'a', base: emote('https://cdn.example/base::theme:red'), overlays: [] };
    const two: QueuedEmoteCluster = { id: 'b', base: emote('https://cdn.example/base'), overlays: [] };
    expect(makeClusterKey(one)).not.toBe(makeClusterKey(two,'theme:red'));
  });

  it('preserves the order of overlaid emotes', () => {
    const one: QueuedEmoteCluster = { id: 'a', base: emote('https://cdn.example/base'),
      overlays: [emote('https://cdn.example/a'),emote('https://cdn.example/b')] };
    const two: QueuedEmoteCluster = { id: 'b', base: emote('https://cdn.example/base'),
      overlays: [emote('https://cdn.example/b'),emote('https://cdn.example/a')] };
    expect(makeClusterKey(one)).not.toBe(makeClusterKey(two));
  });
});

describe('makeProcessingSignature', () => {
  it('changes when palette or visual processing settings change', () => {
    const base = makeProcessingSignature(DEFAULT_SETTINGS, 16, 16);
    const supporter = makeProcessingSignature(DEFAULT_SETTINGS, 42, 42);
    const alternateTheme = makeProcessingSignature({ ...DEFAULT_SETTINGS, theme: 'vanilla' }, 16, 16);

    expect(base).not.toBe(supporter);
    expect(base).not.toBe(alternateTheme);
  });

  it('distinguishes quantization and material palette sizes', () => {
    expect(makeProcessingSignature(DEFAULT_SETTINGS, 16, 42))
      .not.toBe(makeProcessingSignature(DEFAULT_SETTINGS, 16, 16));
  });

  it('does not encode removed animation-sampling state in the processing signature', () => {
    expect(makeProcessingSignature(DEFAULT_SETTINGS, 16, 16))
      .not.toContain('animSample');
  });
});

describe('resolveProcessingPaletteSize', () => {
  it('uses a bits/event override for both quantization and material mapping', () => {
    expect(resolveProcessingPaletteSize(8, 42)).toBe(42);
    expect(resolveProcessingPaletteSize(16, undefined)).toBe(16);
  });
});

describe('particle capacity helpers', () => {
  it('classifies ready, waiting, and impossible spawns', () => {
    expect(getParticleCapacityState(500, 1000, 400)).toBe('ready');
    expect(getParticleCapacityState(200, 1000, 400)).toBe('wait');
    expect(getParticleCapacityState(1000, 1000, 1200)).toBe('oversized');
  });

  it('counts particles using the same ordered alpha coverage as material mapping', () => {
    const imageData = {
      data: new Uint8ClampedArray([
        1, 2, 3, 0,
        4, 5, 6, 10,
        7, 8, 9, 255,
      ]),
      width: 3,
      height: 1,
    } as ImageData;

    expect(countRequiredParticles(imageData, 10)).toBe(1);
  });
});

describe('getSpawnRetryKey', () => {
  it('uses the unique queued cluster id instead of the shared emote URL key', () => {
    expect(getSpawnRetryKey({ id: 'cluster-42' } as never)).toBe('cluster-42');
  });
});

describe('getEmoteProcessingDimensions', () => {
  it('keeps quantized pixels at the target resolution for 1:1 particle mapping', () => {
    expect(getEmoteProcessingDimensions(24, 18)).toEqual({ width: 24, height: 18, sampleScale: 1 });
  });
});

describe('shouldDeferQueuedEmote', () => {
  it('defers when the system or canvas is missing', () => {
    expect(shouldDeferQueuedEmote(false, true)).toBe(true);
    expect(shouldDeferQueuedEmote(true, false)).toBe(true);
  });

  it('does not defer when both are ready', () => {
    expect(shouldDeferQueuedEmote(true, true)).toBe(false);
  });
});

describe('normalizeEmoteDimensions', () => {
  it('scales height to target, preserving aspect ratio', () => {
    // 24×12: height is 12, so scale = 42/12 = 3.5
    expect(normalizeEmoteDimensions(24, 12, 42)).toEqual({ scale: 3.5, width: 84, height: 42 });
    // Square emote: both axes hit the same target
    expect(normalizeEmoteDimensions(28, 28, 24)).toEqual({ scale: 24/28, width: 24, height: 24 });
  });

  it('uses native when target height is 0', () => {
    expect(normalizeEmoteDimensions(24, 12, 0)).toEqual({ scale: 1, width: 24, height: 12 });
  });

  it('caps oversized emotes when using native mode', () => {
    expect(normalizeEmoteDimensions(512, 256, 0)).toEqual({ scale: 0.5, width: 256, height: 128 });
  });
});

describe('processed asset cache budget', () => {
  it('evicts least-recently-used processed receipts without invalidating active frame references', () => {
    const makeEntry = () => ({
      img: document.createElement('img'), isAnimated: true,
      processedMaterialMap: {width: 2, height: 2, particles: []},
      processedCluster: {w: 2, h: 2, animationData: {frames:[{data:{data:new Uint8ClampedArray(64)}}]}},
    });
    const a = makeEntry(); const b = makeEntry();
    const retained = a.processedCluster.animationData.frames[0].data;
    const recent = b.processedCluster;
    const cache = new Map([['old',a],['new',b]]);
    trimProcessedAssetCache(cache as never, 120);
    expect(cache.get('old')?.processedCluster).toBeUndefined();
    expect(cache.get('new')?.processedCluster).toBe(recent);
    expect(retained.data.byteLength).toBe(64);
  });
});
