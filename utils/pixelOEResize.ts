/**
 * PixelOE-style source-to-target pixelization for browser emotes.
 *
 * The adapted algorithm uses Noita's existing PixelOE outline expansion
 * BEFORE contrast-aware patch reduction. Output stays at native particle
 * resolution; the palette/physics steps must not resample it again.
 *
 * PixelOE: https://github.com/KohakuBlueleaf/PixelOE (Apache-2.0).
 * This browser adaptation has NOT been numerically parity-tested against
 * the Python/Slang PixelOE package.
 */
import { outlineExpansion } from './pixelOE';
import type { WasmImageKernels } from './wasmCore';
import { labToRgbValues, median, rgbToLabValues, selectPixelLuminanceByContrast } from './colorScience';

const MAX_PROCESS_EDGE = 192;

/** Nearest pre-resize bounds the expensive contrast-aware outline expansion.
 * No enlargement is done here; the returned image retains original colors/alpha.
 */
function limitSourceResolution(input: ImageData, targetWidth: number, targetHeight: number): ImageData {
  // Keep sufficient source pixels when a user chooses an unusually large
  // particle size, while bounding worst-case work for huge custom assets.
  const maxEdge = Math.min(384, Math.max(MAX_PROCESS_EDGE, 2 * Math.max(targetWidth, targetHeight)));
  const longest = Math.max(input.width, input.height);
  if (longest <= maxEdge) return input;
  const factor = maxEdge / longest;
  const width = Math.max(1, Math.round(input.width * factor));
  const height = Math.max(1, Math.round(input.height * factor));
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const sx = Math.min(input.width-1, Math.floor((x+0.5) * input.width / width));
    const sy = Math.min(input.height-1, Math.floor((y+0.5) * input.height / height));
    const src = (sy * input.width + sx) * 4;
    out.set(input.data.subarray(src, src+4), (y*width+x)*4);
  }
  return new ImageData(out, width, height);
}

function nearestToTarget(source: ImageData, width: number, height: number): ImageData {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y=0; y<height; y++) for(let x=0; x<width; x++) {
    const sx=Math.min(source.width-1,Math.floor((x+0.5)*source.width/width));
    const sy=Math.min(source.height-1,Math.floor((y+0.5)*source.height/height));
    const si=(sy*source.width+sx)*4;
    out.set(source.data.subarray(si,si+4),(y*width+x)*4);
  }
  return new ImageData(out,width,height);
}

/** Return exactly one RGBA pixel per target particle, with transparency preserved. */
export function pixelOEToTarget(source: ImageData, targetWidth: number, targetHeight: number, accelerator?: WasmImageKernels | null): ImageData {
  const width = Math.max(1,Math.round(targetWidth));
  const height = Math.max(1,Math.round(targetHeight));
  if (source.width===width && source.height===height) {
    return new ImageData(new Uint8ClampedArray(source.data),width,height);
  }
  if (source.width<width || source.height<height) {
    return nearestToTarget(source,width,height);
  }
  const src=limitSourceResolution(source,width,height);
  const reduction=Math.min(src.width/width,src.height/height);
  // Source is too close to final size for the morphology to help; honor
  // already-small original emote art instead of inventing extra outlines.
  const expanded = reduction>=2
    ? outlineExpansion(src,{erodeIters:1,dilateIters:1,patchSize:8},accelerator)
    : src;
  const out=new Uint8ClampedArray(width*height*4);
  for(let ty=0;ty<height;ty++){
    const y0=Math.floor(ty*src.height/height);
    const y1=Math.max(y0+1,Math.floor((ty+1)*src.height/height));
    for(let tx=0;tx<width;tx++){
      const x0=Math.floor(tx*src.width/width);
      const x1=Math.max(x0+1,Math.floor((tx+1)*src.width/width));
      const l:number[]=[],a:number[]=[],b:number[]=[];
      let sumAlpha=0;
      let sameColor=true;
      let firstR=-1,firstG=-1,firstB=-1;
      for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++){
        const i=(y*src.width+x)*4;
        const originalAlpha=src.data[i+3];
        sumAlpha+=originalAlpha;
        if(originalAlpha===0) continue;
        const r=expanded.data[i],g=expanded.data[i+1],bl=expanded.data[i+2];
        if(firstR<0){firstR=r;firstG=g;firstB=bl;}
        else if(r!==firstR||g!==firstG||bl!==firstB) sameColor=false;
        const lab=rgbToLabValues(r,g,bl);
        l.push(lab[0]);a.push(lab[1]);b.push(lab[2]);
      }
      const o=(ty*width+tx)*4;
      out[o+3]=Math.round(sumAlpha/((x1-x0)*(y1-y0)));
      if(l.length===0)continue;
      if(sameColor){
        out[o]=firstR;out[o+1]=firstG;out[o+2]=firstB;
      }else{
        const [r,g,bl]=labToRgbValues(selectPixelLuminanceByContrast(l),median(a),median(b));
        out[o]=Math.round(r);out[o+1]=Math.round(g);out[o+2]=Math.round(bl);
      }
    }
  }
  return new ImageData(out,width,height);
}
