import { describe, expect, it } from 'vitest';
import { diffuseHeatReference, type ThermalSnapshot, type ThermalParticle } from './reference';
import { loadThermalExperiment } from './wasm';
const thermal = loadThermalExperiment();

function fixture(count: number, cols: number, rows: number, sparse = false): ThermalSnapshot {
  const particles: ThermalParticle[] = Array.from({length:count*2},(_,i)=>({
    active:false,state:'fading',x:0,y:0,temperature:i%3===0?200:20,conductivity:(i%7)/8,
  }));
  const activeIndices: number[] = [];
  const grid=new Int32Array(cols*rows).fill(-1);
  for(let i=0;i<count;i++){
    const id=(count-i-1)*2;
    const p=particles[id];
    p.active=true;
    p.state=i%13===0?'sustain':i%7===0?'destruct':'settled';
    p.x=(i*(sparse?13:1))%cols;
    p.y=Math.floor(i*(sparse?13:1)/cols)%rows;
    activeIndices.push(id);
    if(p.state==='settled')grid[p.y*cols+p.x]=id;
    else if(p.state==='sustain')grid[p.y*cols+p.x]=id; // stale non-material slot
  }
  grid[cols*rows-1]=-5;
  grid[cols*rows-2]=1; // inactive slot
  return {particles,activeIndices,grid,cols,rows,pSize:1};
}

describe('Rust thermal diffusion',()=>{
  it.each([[100,16,16],[4096,128,96],[8000,320,180]])('exactly preserves ordered updates for %i active particles',(n,w,h)=>{
    const ref=fixture(n,w,h);
    const actual=fixture(n,w,h);
    const core=thermal;
    for(let tick=0;tick<5;tick++){
      diffuseHeatReference(ref);
      expect(core.diffuseHeat(actual)).toBe(true);
      expect(actual.particles.map(p=>p.temperature)).toEqual(ref.particles.map(p=>p.temperature));
    }
  });
  it('handles sparse occupancy and reused workspace without exposing stale temperatures',()=>{
    const core=thermal;
    expect(core.diffuseHeat(fixture(8000,320,180,true))).toBe(true);
    const ref=fixture(12,16,16);
    const actual=fixture(12,16,16);
    diffuseHeatReference(ref);
    expect(core.diffuseHeat(actual)).toBe(true);
    expect(actual.particles).toEqual(ref.particles);
  });
  it('rejects invalid shape without mutating host temperatures',()=>{
    const snap=fixture(12,16,16);
    const expected=snap.particles.map(p=>p.temperature);
    expect(thermal.diffuseHeat({...snap,rows:17})).toBe(false);
    expect(snap.particles.map(p=>p.temperature)).toEqual(expected);
  });
});
