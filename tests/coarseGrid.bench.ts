import { bench, describe } from 'vitest';
import { trackCoarseSpan } from '../utils/coarseGrid';

let rng=123;
const rand=()=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng/4294967296;};
for(const [w,h,n,narrow] of [[160,90,64,true],[160,90,1024,false],[320,180,64,true],[320,180,8192,false],[960,540,1024,true],[960,540,8192,false]] as const){
  const indices=new Int32Array(n);
  for(let i=0;i<n;i++)indices[i]=Math.floor(rand()*(narrow?8:h))*w+Math.floor(rand()*w)+(narrow?Math.floor(h/2)*w:0);
  const fullHeads=new Int32Array(w*h).fill(-1),adaptiveHeads=new Int32Array(w*h).fill(-1);
  const fullNext=new Int32Array(n),adaptiveNext=new Int32Array(n);
  let lo=adaptiveHeads.length,hi=0;
  describe(`${w}x${h} coarse cells · ${n} movers · ${narrow?'narrow':'spread'}`,()=>{
    bench('full clear + insert',()=>{
      fullHeads.fill(-1);
      for(let i=0;i<n;i++){const k=indices[i];fullNext[i]=fullHeads[k];fullHeads[k]=i;}
    },{time:300,warmupTime:150});
    bench('adaptive clear + insert',()=>{
      if(hi>lo)adaptiveHeads.fill(-1,lo,hi);
      lo=adaptiveHeads.length;hi=0;
      const track=trackCoarseSpan(adaptiveHeads.length,n);
      if(track){
        for(let i=0;i<n;i++){
          const k=indices[i];adaptiveNext[i]=adaptiveHeads[k];adaptiveHeads[k]=i;
          if(k<lo)lo=k;if(k>=hi)hi=k+1;
        }
      }else{
        for(let i=0;i<n;i++){const k=indices[i];adaptiveNext[i]=adaptiveHeads[k];adaptiveHeads[k]=i;}
        if(n>0){lo=0;hi=adaptiveHeads.length;}
      }
    },{time:300,warmupTime:150});
  });
}
