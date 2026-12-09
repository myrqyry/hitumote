import { bench, describe, vi } from 'vitest';
import { getWasmCore } from '../utils/wasmCore';
import { outlineExpansion, erode } from '../utils/pixelOE';
import { pixelOEToTarget } from '../utils/pixelOEResize';

class TestImageData {
  constructor(public data: Uint8ClampedArray,public width:number,public height:number) {}
}
vi.stubGlobal('ImageData', TestImageData);
const core=getWasmCore();
if(!core) throw new Error('Wasm unavailable for benchmark');
for(const size of [32,64,128,192]){
  let state=123;
  const data=Uint8ClampedArray.from({length:size*size*4},(_,i)=>{
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    return i%4===3?255:state>>>24;
  });
  const src=new ImageData(data,size,size);
  const options={erodeIters:1,dilateIters:1,patchSize:8};
  describe(`PixelOE ${size}x${size}`,()=>{
    bench('TypeScript outline',()=>{outlineExpansion(src,options,null);},{time:400,warmupTime:150});
    bench('Rust/Wasm outline',()=>{outlineExpansion(src,options,core);},{time:400,warmupTime:150});
    bench('TypeScript square erode',()=>{erode(src,1,null);},{time:400,warmupTime:150});
    bench('Rust/Wasm square erode',()=>{erode(src,1,core);},{time:400,warmupTime:150});
    bench('TypeScript reduction',()=>{pixelOEToTarget(src,size/4,size/4,null);},{time:400,warmupTime:150});
    bench('Rust/Wasm reduction',()=>{pixelOEToTarget(src,size/4,size/4,core);},{time:400,warmupTime:150});
  });
}
