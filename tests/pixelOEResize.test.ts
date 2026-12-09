import { describe, expect, it, vi } from 'vitest';
import { pixelOEToTarget } from '../utils/pixelOEResize';

class TestImageData {
  public readonly data: Uint8ClampedArray;
  public readonly width: number;
  public readonly height: number;
  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data; this.width = width; this.height = height;
  }
}
vi.stubGlobal('ImageData', TestImageData);
function pixels(width: number, height: number, at: (x: number,y: number) => number[]) {
  const bytes = new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++){
    bytes.set(at(x,y), (y*width+x)*4);
  }
  return new ImageData(bytes,width,height);
}
describe('PixelOE source-to-particle reduction',()=>{
  it('does not recolor a native-size emote that needs no downscale',()=>{
    const native = pixels(2,2,(x,y)=>x===y?[255,0,0,255]:[0,0,255,255]);
    const out=pixelOEToTarget(native,2,2);
    expect(Array.from(out.data)).toEqual(Array.from(native.data));
  });
  it('produces a target-sized buffer with one pixel per output particle',()=>{
    const source=pixels(24,24,(x)=>x<12?[200,10,10,255]:[10,30,200,255]);
    const out=pixelOEToTarget(source,6,6);
    expect([out.width,out.height,out.data.length]).toEqual([6,6,144]);
    expect(out.data[3]).toBe(255);
    expect(out.data[5*4+3]).toBe(255);
    expect(out.data[0]).toBeGreaterThan(out.data[2]);
    expect(out.data[5*4+2]).toBeGreaterThan(out.data[5*4]);
  });
  it('preserves transparent borders instead of making every source patch opaque',()=>{
    const source=pixels(24,24,(x,y)=>
      x>=8&&x<16&&y>=8&&y<16?[200,70,90,255]:[0,0,0,0]);
    const out=pixelOEToTarget(source,6,6);
    expect(out.data[3]).toBe(0);
    expect(out.data[(5*6+5)*4+3]).toBe(0);
    expect(Array.from(out.data).filter((_,i)=>i%4===3 && out.data[i]>20).length).toBeGreaterThan(0);
  });
  it('preserves semitransparent uniform RGBA, not just colors',()=>{
    const source=pixels(8,8,()=>[100,80,60,128]);
    const out=pixelOEToTarget(source,2,2);
    for(let i=0;i<out.data.length;i+=4){
      expect(Array.from(out.data.slice(i,i+4))).toEqual([100,80,60,128]);
    }
  });
});
