import { bench, describe } from 'vitest';
import { quantizeBufferWithThemePalette } from '../utils/colorScience';
import { getWasmCore } from '../utils/wasmCore';

const accelerator = getWasmCore();
if (!accelerator) throw new Error('Wasm backend unavailable for benchmark');
for (const [size, numColors] of [[8,8],[16,16],[32,42],[64,42],[128,42]]) {
  let state = 123;
  const source = Uint8ClampedArray.from({length:size*size*4}, (_,i) => {
    state = (Math.imul(state,1664525)+1013904223)>>>0;
    return i%4===3?255:state>>>24;
  });
  const options = {numColors,maxIterations:10};
  describe(`${size}x${size}, ${numColors} colors`, () => {
    bench('TypeScript', () => { quantizeBufferWithThemePalette(source,size,size,options,null); }, {time:400,warmupTime:150});
    bench('Rust/Wasm including packing', () => { quantizeBufferWithThemePalette(source,size,size,options,accelerator); }, {time:400,warmupTime:150});
  });
}
