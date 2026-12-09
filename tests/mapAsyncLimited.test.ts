import { describe, expect, it } from 'vitest';
import { mapAsyncLimited } from '../utils/mapAsyncLimited';

describe('bounded frame processing',()=>{
  it('preserves frame order and never exceeds configured worker concurrency',async()=>{
    let active=0, peak=0;
    const results=await mapAsyncLimited([8,7,6,5,4,3,2,1],3,async(v)=>{
      active++;peak=Math.max(peak,active);
      await new Promise(r=>setTimeout(r,v));
      active--;return v*v;
    });
    expect(results).toEqual([64,49,36,25,16,9,4,1]);
    expect(peak).toBeLessThanOrEqual(3);
    expect(peak).toBeGreaterThan(1);
  });
  it('returns an empty array without creating work',async()=>{
    expect(await mapAsyncLimited([],3,async()=>{throw Error('unexpected')})).toEqual([]);
  });
  it('propagates a failed frame',async()=>{
    await expect(mapAsyncLimited([1,2,3],1,async n=>{
      if(n===2)throw Error('frame decode failed');
      return n;
    })).rejects.toThrow('frame decode failed');
  });
});
