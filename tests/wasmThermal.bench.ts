import { bench, describe } from 'vitest';
import { diffuseHeatReference, type ThermalSnapshot, type ThermalParticle } from '../crates/noita-core/experiments/thermal/reference';
import { loadThermalExperiment } from '../crates/noita-core/experiments/thermal/wasm';

const core = loadThermalExperiment();
function fixture(count: number, cols: number, rows: number, spread: number, held = false): ThermalSnapshot {
  const particles: ThermalParticle[] = Array.from({length:Math.max(16000,count)},(_,i)=>({
    active:i<count,state:held&&i%3!==0?'sustain':i%7===0?'destruct':'settled',
    x:i*spread%cols,y:Math.floor(i*spread/cols)%rows,temperature:i%3===0?200:20,conductivity:(i%7)/8,
  }));
  const activeIndices=Array.from({length:count},(_,i)=>i);
  const grid=new Int32Array(cols*rows).fill(-1);
  for(const i of activeIndices)if(particles[i].state==='settled')grid[particles[i].y*cols+particles[i].x]=i;
  return {particles,activeIndices,grid,cols,rows,pSize:1};
}
for(const [label,n,w,h,spread,held] of [
  ['small dense',256,320,180,1,false],
  ['medium dense',2048,320,180,1,false],
  ['large dense',8192,320,180,1,false],
  ['large sparse',8192,640,360,13,false],
  ['large mixed presentation',8192,320,180,1,true],
  ['maximum dense',50000,640,360,1,false],
] as const){
  const a=fixture(n,w,h,spread,held), b=fixture(n,w,h,spread,held);
  describe(label,()=>{
    bench('TypeScript',()=>diffuseHeatReference(a),{time:350,warmupTime:150});
    bench('Rust/Wasm incl pack/copy',()=>{if(!core.diffuseHeat(b))throw Error('failed');},{time:350,warmupTime:150});
  });
}
