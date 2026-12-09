import { describe, expect, it, vi } from 'vitest';
import { kMeansQuantize, assignPixelsToCentroids, toLabPoint, quantizeBufferWithThemePalette, type ColorPoint } from '../utils/colorScience';
import { createWasmCore, getWasmCore, selectWasmQuantizer } from '../utils/wasmCore';

function fixture(n: number, seed = 123): ColorPoint[] {
  let state = seed >>> 0;
  const byte = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state >>> 24; };
  return Array.from({length:n}, (_, i) => ({r:byte(),g:byte(),b:byte(),a:i%9===0?32:255}));
}

describe('Rust quantization kernels', () => {
  it.each([8,16,32,42])('matches exact reference centroids and assignments at palette size %i', k => {
    const pixels = fixture(1024, k);
    const core = getWasmCore();
    expect(core).not.toBeNull();
    const expected = kMeansQuantize(pixels, k, 8);
    const actual = core!.cluster(pixels, k, 8, toLabPoint);
    expect(actual).toEqual(expected);
    expect(core!.assign(pixels, actual!, toLabPoint)).toEqual(assignPixelsToCentroids(pixels, expected));
  });

  it('preserves duplicate and alpha-only distinctions and first-index ties', () => {
    const pixels = [{r:10,g:20,b:30,a:255},{r:10,g:20,b:30,a:5},{r:10,g:20,b:30,a:255}];
    const core = getWasmCore()!;
    expect(core.cluster(pixels,42,5,toLabPoint)).toEqual(kMeansQuantize(pixels,42,5));
    const palette = [pixels[0],pixels[0],pixels[1]];
    expect(core.assign(pixels,palette,toLabPoint)).toEqual(assignPixelsToCentroids(pixels,palette));
  });

  it('handles repeated jobs and rejects inputs outside the bounded workspace', () => {
    const core = getWasmCore()!;
    expect(core.cluster(fixture(4096),42,2,toLabPoint)).toEqual(kMeansQuantize(fixture(4096),42,2));
    expect(core.cluster(fixture(64),8,2,toLabPoint)).toEqual(kMeansQuantize(fixture(64),8,2));
    expect(core.cluster(fixture(1),129,2,toLabPoint)).toBeNull();
  });

  it('keeps a missing or invalid Wasm module optional', () => {
    expect(createWasmCore('not a module')).toBeNull();
    vi.stubGlobal('WebAssembly', undefined);
    try { expect(createWasmCore('data:application/wasm;base64,AAAA')).toBeNull(); }
    finally { vi.unstubAllGlobals(); }
  });

  it('selects Rust only for substantial supported work and uses it in the default pipeline', () => {
    expect(selectWasmQuantizer(64, 8, 10)).toBeNull();
    expect(selectWasmQuantizer(256, 16, 10)).toBe(getWasmCore());
    expect(selectWasmQuantizer(65_537, 42, 10)).toBeNull();
    const core = getWasmCore()!;
    const cluster = vi.spyOn(core, 'cluster');
    const assign = vi.spyOn(core, 'assign');
    const source = new Uint8ClampedArray(fixture(1024).flatMap(p => [p.r,p.g,p.b,p.a]));
    const options = {numColors:42,maxIterations:10};
    try {
      const expected = quantizeBufferWithThemePalette(source,32,32,options,null);
      expect(quantizeBufferWithThemePalette(source,32,32,options)).toEqual(expected);
      expect(cluster).toHaveBeenCalledTimes(1);
      expect(assign).toHaveBeenCalledTimes(1);
      cluster.mockReturnValueOnce(null);
      assign.mockReturnValueOnce(null);
      expect(quantizeBufferWithThemePalette(source,32,32,options)).toEqual(expected);
      expect(cluster).toHaveBeenCalledTimes(2);
      expect(assign).toHaveBeenCalledTimes(2);
    } finally {cluster.mockRestore();assign.mockRestore();}
  });

  it.each(['none','bayer2x2','bayer2x2-h','bayer2x2-v','bayer2x2-d','bayer4x4','bayer8x8','floyd-steinberg','atkinson','sierra-lite'] as const)('preserves complete themed image output with %s', ditheringMethod => {
    const pixels = fixture(1024);
    const source = new Uint8ClampedArray(pixels.flatMap((p,i) => [p.r,p.g,p.b,i%13===0?0:p.a]));
    const options = {numColors:32,maxIterations:8,paletteColors:fixture(42,456),ditheringMethod};
    const baseline = quantizeBufferWithThemePalette(source,32,32,options,null);
    const actual = quantizeBufferWithThemePalette(source,32,32,options,getWasmCore());
    expect(actual).toEqual(baseline);
    expect(quantizeBufferWithThemePalette(source,32,32,options)).toEqual(baseline);
    for(let i=3;i<source.length;i+=4) expect(actual[i]).toBe(source[i]);
  });
});
