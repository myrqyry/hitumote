import { describe, it, expect, vi } from 'vitest';
import { applyPaletteDithering, nearestPaletteColor, rgbToLabValues, labDistance } from '../utils/colorScience';

// Assert visible output from the production dither path, not a copied matrix.
const orderedCases = [
  ['bayer2x2', ['01','10']],
  ['bayer2x2-h', ['11','00']],
  ['bayer2x2-v', ['01','01']],
  ['bayer2x2-d', ['10','01']],
  ['bayer4x4', ['0101','1010','0101','1010']],
  ['bayer8x8', ['01010101','10101010','01010101','10101010','01010101','10101010','01010101','10101010']],
] as const;

describe('production ordered dithering', () => {
  it.each(orderedCases)('%s produces the expected repeating pixel pattern', (method, tile) => {
    const width = tile[0].length * 2;
    const height = tile.length * 2;
    const source = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < source.length; i += 4) source.set([118,118,118,255], i);
    const original = source.slice();
    const palette = [{r:0,g:0,b:0,a:255}, {r:255,g:255,b:255,a:255}];
    const result = applyPaletteDithering(source, width, height, palette, method);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const expected = tile[y % tile.length][x % tile[0].length] === '1' ? 255 : 0;
        expect(Array.from(result.slice((y * width + x) * 4, (y * width + x) * 4 + 4))).toEqual([expected,expected,expected,255]);
      }
    }
    expect(source).toEqual(original);
  });

  it.each(orderedCases)('%s preserves transparent RGB and alpha coverage', method => {
    const source = new Uint8ClampedArray([8,17,29,0,118,118,118,128,118,118,118,255,9,11,13,4]);
    const palette = [{r:0,g:0,b:0,a:255}, {r:255,g:255,b:255,a:255}];
    const result = applyPaletteDithering(source, 2, 2, palette, method);
    expect([...result.slice(0,4)]).toEqual([8,17,29,0]);
    expect([...result.slice(12,16)]).toEqual([9,11,13,4]);
    expect([result[3],result[7],result[11],result[15]]).toEqual([0,128,255,4]);
  });
});

describe('palette dithering', () => {
    it('diffuses quantization error into neighboring pixels', () => {
        const source = new Uint8ClampedArray([
            120, 120, 120, 255,
            120, 120, 120, 255,
        ]);
        const palette = [
            { r: 0, g: 0, b: 0, a: 255 },
            { r: 255, g: 255, b: 255, a: 255 },
        ];

        const result = applyPaletteDithering(source, 2, 1, palette, 'floyd-steinberg');

        expect(Array.from(result)).toEqual([
            255, 255, 255, 255,
            0, 0, 0, 255,
        ]);
    });
});

describe('palette matcher', () => {
  it('preserves exact nearest-color choices including alpha and first-match ties', () => {
    const palette = Array.from({length:42}, (_,i)=>({r:(i*71)%256,g:(i*43)%256,b:(i*113)%256,a:(i*17)%256}));
    for(let i=0;i<256;i++){
      const point={r:i,g:(i*13)%256,b:(i*23)%256,a:(i*31)%256};
      const lab=rgbToLabValues(point.r,point.g,point.b);
      let best=palette[0];let distance=Infinity;
      for(const c of palette){
        const d=labDistance(lab,rgbToLabValues(c.r,c.g,c.b));
        const alpha=0.1*(point.a-c.a);
        const score=Math.sqrt(d*d+alpha*alpha);
        if(score<distance){distance=score;best=c;}
      }
      expect(nearestPaletteColor(point.r,point.g,point.b,point.a,palette)).toEqual(best);
    }
  });
  it('precomputes palette conversion rather than repeating it per pixel', () => {
    const palette=Array.from({length:42},(_,i)=>({r:i*6,g:200-i,b:150+i,a:255}));
    const source=new Uint8ClampedArray(32*32*4).fill(128);
    const pow=vi.spyOn(Math,'pow');
    try {
      applyPaletteDithering(source,32,32,palette,'floyd-steinberg');
      expect(pow.mock.calls.length).toBeLessThan(15_000);
    } finally {pow.mockRestore();}
  });
});
