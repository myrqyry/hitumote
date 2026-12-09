import { describe, expect, it, vi } from 'vitest';
import { getWasmCore, selectWasmImageKernels } from '../utils/wasmCore';
import { outlineExpansion, erode, dilate } from '../utils/pixelOE';
import { pixelOEToTarget } from '../utils/pixelOEResize';

class TestImageData {
  constructor(public data: Uint8ClampedArray,public width:number,public height:number) {}
}
vi.stubGlobal('ImageData', TestImageData);

function fixture(w: number,h: number) {
  let state=831;
  const bytes=Uint8ClampedArray.from({length:w*h*4},(_,i)=>{
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    return i%4===3 && i%7===0 ? 0 : state>>>24;
  });
  // jsdom has no native ImageData constructor.
  return new ImageData(bytes,w,h);
}

describe('Rust PixelOE kernels', () => {
  it.each([[1,1],[1,17],[17,1],[17,19],[64,64],[96,73]])('matches reference outline expansion on %ix%i RGBA', (w,h) => {
    const src=fixture(w,h);
    const core=getWasmCore()!;
    const options={erodeIters:1,dilateIters:1,patchSize:8};
    expect(outlineExpansion(src,options,core).data).toEqual(outlineExpansion(src,options,null).data);
  });
  it.each([1,2,4])('matches square morphology for %i iterations', iterations => {
    const src=fixture(65,37);
    const core=getWasmCore()!;
    expect(erode(src,iterations,core).data).toEqual(erode(src,iterations,null).data);
    expect(dilate(src,iterations,core).data).toEqual(dilate(src,iterations,null).data);
  });
  it('preserves reduced particle grid and input RGBA', () => {
    const src=fixture(96,80);
    const original=new Uint8ClampedArray(src.data);
    const ref=pixelOEToTarget(src,24,20,null);
    const actual=pixelOEToTarget(src,24,20,getWasmCore()!);
    expect(actual.data).toEqual(ref.data);
    expect(actual.data.length).toBe(24*20*4);
    expect(src.data).toEqual(original);
  });
  it('selects sufficiently large jobs and falls back independently on failed operations', () => {
    const src=fixture(64,64);
    const options={erodeIters:1,dilateIters:1,patchSize:8};
    const core=getWasmCore()!;
    const expected=outlineExpansion(src,options,null);
    expect(selectWasmImageKernels(100)).toBeNull();
    expect(selectWasmImageKernels(1024)).toBe(core);
    const contrast=vi.spyOn(core,'contrast');
    const morph=vi.spyOn(core,'morph');
    try {
      expect(outlineExpansion(src,options).data).toEqual(expected.data);
      expect(contrast).toHaveBeenCalledTimes(1);
      expect(morph).toHaveBeenCalledTimes(5);
      contrast.mockReturnValue(null);
      morph.mockReturnValue(null);
      expect(outlineExpansion(src,options).data).toEqual(expected.data);
    } finally {contrast.mockRestore();morph.mockRestore();}
  });
});
