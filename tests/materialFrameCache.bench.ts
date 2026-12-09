import { bench, describe } from 'vitest';
import { AdvancedMaterialMapper } from '../utils/advancedMaterialMapper';
import { DEFAULT_SETTINGS } from '../constants';

const settings={...DEFAULT_SETTINGS,advancedMaterialDetection:true};
const mapper=new AdvancedMaterialMapper();
for(const [size,unique] of [[32,16],[64,42],[128,42],[64,4096]]){
  let rng=123;
  const colors=Array.from({length:unique},()=>Array.from({length:3},()=>{
    rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng>>>24;
  }));
  const data=new Uint8ClampedArray(size*size*4);
  for(let i=0;i<size*size;i++) data.set([...colors[(i+Math.floor(i/size)*7)%unique],i%9===0?128:255],i*4);
  const image={data,width:size,height:size} as ImageData;
  describe(`${size}x${size}, ${unique} distinct RGB limit`,()=>{
    bench('uncached classifier',()=>{
      const frequencies=new Map<string,number>();
      for(let y=0;y<size;y++)for(let x=0;x<size;x++){
        const r=mapper.detectMaterialWithContext(image,x,y,size,size,settings,frequencies);
        if(r)frequencies.set(r.material,(frequencies.get(r.material)||0)+1);
      }
    },{time:300,warmupTime:150});
    bench('frame-local classifier',()=>{
      const frequencies=new Map<string,number>(), classify=mapper.createFrameClassifier(settings);
      for(let y=0;y<size;y++)for(let x=0;x<size;x++){
        const r=classify(image,x,y,size,size,frequencies);
        if(r)frequencies.set(r.material,(frequencies.get(r.material)||0)+1);
      }
    },{time:300,warmupTime:150});
  });
}
