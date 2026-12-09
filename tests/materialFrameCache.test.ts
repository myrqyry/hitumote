import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { AdvancedMaterialMapper } from '../utils/advancedMaterialMapper';
import { generateMaterialMapFromLayers } from '../utils/particleSpawner';
import { isAlphaCovered } from '../utils/alphaCoverage';
import * as colorScience from '../utils/colorScience';
import * as materialDetection from '../utils/materialDetection';
import type { AppSettings } from '../types';

class TestImageData {
  constructor(public data: Uint8ClampedArray,public width:number,public height:number) {}
}
vi.stubGlobal('ImageData', TestImageData);

function fixture(w:number,h:number) {
  const colors = [[218,175,76],[76,114,218],[150,140,150],[128,128,128],[220,80,40],[20,190,60],[0,0,0]];
  const a=[0,5,10,51,100,200,201,255,255,255];
  const data=new Uint8ClampedArray(w*h*4);
  for(let i=0;i<w*h;i++) data.set([...colors[(i*7+Math.floor(i/w)*3+i%5)%colors.length],a[i%a.length]],i*4);
  return new ImageData(data,w,h);
}

describe('frame-local material classifier',()=>{
  it.each([8,16,32,42] as const)('preserves every result and frequency update for tier %i',paletteSize=>{
    const img=fixture(17,13);
    const settings={...DEFAULT_SETTINGS,paletteSize,transparencyThreshold:10};
    const mapper=new AdvancedMaterialMapper();
    const cached=mapper.createFrameClassifier(settings);
    const referenceFrequency=new Map<string,number>();
    const actualFrequency=new Map<string,number>();
    for(let y=0;y<img.height;y++)for(let x=0;x<img.width;x++){
      const expected=mapper.detectMaterialWithContext(img,x,y,img.width,img.height,settings,referenceFrequency);
      const actual=cached(img,x,y,img.width,img.height,actualFrequency);
      expect(actual).toEqual(expected);
      if(expected)referenceFrequency.set(expected.material,(referenceFrequency.get(expected.material)||0)+1);
      if(actual)actualFrequency.set(actual.material,(actualFrequency.get(actual.material)||0)+1);
    }
    expect(actualFrequency).toEqual(referenceFrequency);
  });

  it('computes Lab once per distinct queried RGB and never caches final decisions',()=>{
    const img=fixture(32,32);
    const settings={...DEFAULT_SETTINGS,transparencyThreshold:1};
    const mapper=new AdvancedMaterialMapper();
    const classify=mapper.createFrameClassifier(settings);
    const lab=vi.spyOn(colorScience,'rgbToLabValues');
    try {
      for(let y=0;y<img.height;y++)for(let x=0;x<img.width;x++)classify(img,x,y,img.width,img.height,new Map([['sand',x+1],['rock',y+1]]));
      expect(lab.mock.calls.length).toBeLessThanOrEqual(7);
    }finally{lab.mockRestore();}
  });

  it('uses the scoped classifier in real material-map generation and retains 1:1 occupancy',()=>{
    const img=fixture(24,24);
    const settings={...DEFAULT_SETTINGS,advancedMaterialDetection:true,transparencyThreshold:10} satisfies AppSettings;
    const mapper=new AdvancedMaterialMapper();
    const make=vi.spyOn(mapper,'createFrameClassifier');
    const ctx=vi.spyOn(HTMLCanvasElement.prototype as unknown as {getContext(type: string): CanvasRenderingContext2D | null},'getContext').mockReturnValue({clearRect:vi.fn(),imageSmoothingEnabled:false} as unknown as CanvasRenderingContext2D);
    try {
      const map=generateMaterialMapFromLayers(24,24,24,24,1,[],settings,mapper,()=> '#fff',false,img);
      expect(make).toHaveBeenCalledTimes(1);
      const frequency=new Map<string,number>();
      const expected=[];
      for(let y=0;y<24;y++)for(let x=0;x<24;x++){
        const i=(y*24+x)*4;
        if(!isAlphaCovered(img.data[i+3],x,y,settings.transparencyThreshold))continue;
        const result=mapper.detectMaterialWithContext(img,x,y,24,24,settings,frequency);
        if(!result)continue;
        frequency.set(result.material,(frequency.get(result.material)||0)+1);
        expected.push({localX:x,localY:y,color:'rgb('+img.data[i]+','+img.data[i+1]+','+img.data[i+2]+')',alpha:1,material:result.material,variant:result.variant});
      }
      expect(map?.particles).toEqual(expected);
    }finally{ctx.mockRestore();make.mockRestore();}
  });

  it('classifies each repeated RGB just once in basic mode without changing coverage',()=>{
    const img=fixture(24,24);
    const settings={...DEFAULT_SETTINGS,advancedMaterialDetection:false,transparencyThreshold:10} satisfies AppSettings;
    const ctx=vi.spyOn(HTMLCanvasElement.prototype as unknown as {getContext(type: string): CanvasRenderingContext2D | null},'getContext').mockReturnValue({clearRect:vi.fn(),imageSmoothingEnabled:false} as unknown as CanvasRenderingContext2D);
    const expected=[];
    for(let y=0;y<24;y++)for(let x=0;x<24;x++){
      const i=(y*24+x)*4;
      if(!isAlphaCovered(img.data[i+3],x,y,settings.transparencyThreshold))continue;
      const rgb=[img.data[i],img.data[i+1],img.data[i+2]] as const;
      const result=materialDetection.detectMaterial(...rgb,settings)!;
      expected.push({localX:x,localY:y,color:'rgb('+rgb.join(',')+')',alpha:1,material:result.material,variant:result.variant});
    }
    const spy=vi.spyOn(materialDetection,'detectMaterial');
    try{
      const map=generateMaterialMapFromLayers(24,24,24,24,1,[],settings,new AdvancedMaterialMapper(),()=> '#fff',false,img);
      expect(map?.particles).toEqual(expected);
      expect(spy.mock.calls.length).toBeLessThanOrEqual(7);
    }finally{spy.mockRestore();ctx.mockRestore();}
  });

  it('does not reuse color data across palette tiers or frame mutations',()=>{
    const mapper=new AdvancedMaterialMapper();
    const img=fixture(3,3);
    for(const paletteSize of [8,42,16] as const){
      const settings={...DEFAULT_SETTINGS,paletteSize,transparencyThreshold:1};
      const classify=mapper.createFrameClassifier(settings);
      img.data.set([0,0,255,255],0);
      expect(classify(img,0,0,3,3)).toEqual(mapper.detectMaterialWithContext(img,0,0,3,3,settings));
      img.data.set([255,0,0,255],0);
      expect(classify(img,0,0,3,3)).toEqual(mapper.detectMaterialWithContext(img,0,0,3,3,settings));
    }
  });
});
