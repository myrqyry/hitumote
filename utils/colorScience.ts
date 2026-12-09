// Shared color science utilities used by main-thread code and Web Workers.
// Safe to import from worker entry files — Vite bundles shared deps into the worker chunk.
import { clampByte } from './mathUtils';
import { selectWasmQuantizer, type WasmQuantizer } from './wasmCore';

export function rgbToLabValues(r: number, g: number, b: number): [number, number, number] {
  let rNorm = r / 255;
  let gNorm = g / 255;
  let bNorm = b / 255;

  rNorm = rNorm > 0.04045 ? Math.pow((rNorm + 0.055) / 1.055, 2.4) : rNorm / 12.92;
  gNorm = gNorm > 0.04045 ? Math.pow((gNorm + 0.055) / 1.055, 2.4) : gNorm / 12.92;
  bNorm = bNorm > 0.04045 ? Math.pow((bNorm + 0.055) / 1.055, 2.4) : bNorm / 12.92;

  const x = rNorm * 0.4124 + gNorm * 0.3576 + bNorm * 0.1805;
  const y = rNorm * 0.2126 + gNorm * 0.7152 + bNorm * 0.0722;
  const z = rNorm * 0.0193 + gNorm * 0.1192 + bNorm * 0.9505;

  const xNorm = x / 0.95047;
  const yNorm = y / 1.00000;
  const zNorm = z / 1.08883;

  const f = (t: number): number => t > 0.008856 ? Math.pow(t, 1 / 3) : (7.787 * t) + (16 / 116);

  const l = (116 * f(yNorm)) - 16;
  const a = 500 * (f(xNorm) - f(yNorm));
  const bb = 200 * (f(yNorm) - f(zNorm));

  return [l, a, bb];
}

export function labToRgbValues(l: number, a: number, b: number): [number, number, number] {
  const fy = (l + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - b / 200;

  const fInv = (t: number): number => {
    const t3 = t * t * t;
    return t3 > 0.008856 ? t3 : (t - 16 / 116) / 7.787;
  };

  const x = 0.95047 * fInv(fx);
  const y = 1.00000 * fInv(fy);
  const z = 1.08883 * fInv(fz);

  let rLin = x * 3.2406 + y * -1.5372 + z * -0.4986;
  let gLin = x * -0.9689 + y * 1.8758 + z * 0.0415;
  let bLin = x * 0.0557 + y * -0.2040 + z * 1.0570;

  const gamma = (u: number): number => {
    const clamped = Math.max(0, u);
    return clamped > 0.0031308
      ? 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055
      : 12.92 * clamped;
  };

  rLin = gamma(rLin);
  gLin = gamma(gLin);
  bLin = gamma(bLin);

  return [
    clampByte(rLin * 255),
    clampByte(gLin * 255),
    clampByte(bLin * 255),
  ];
}

export function labDistance(lab1: [number, number, number], lab2: [number, number, number]): number {
  const [l1, a1, b1] = lab1;
  const [l2, a2, b2] = lab2;
  const deltaL = l1 - l2;
  const deltaA = a1 - a2;
  const deltaB = b1 - b2;
  return Math.sqrt(deltaL * deltaL + deltaA * deltaA + deltaB * deltaB);
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function selectPixelLuminanceByContrast(luminances: number[]): number {
  if (luminances.length === 0) return 0;
  const med = median(luminances);
  const mean = luminances.reduce((sum, v) => sum + v, 0) / luminances.length;
  const max = Math.max(...luminances);
  const min = Math.min(...luminances);

  if (med < mean && (max - med) > (med - min)) return min;
  if (med > mean && (max - med) < (med - min)) return max;
  return luminances[Math.floor(luminances.length / 2)];
}

export function cleanDownscaleAndColorMapInPlace(
  raw: Uint8ClampedArray,
  width: number,
  height: number,
  patchSize: number,
): void {
  const size = Math.max(2, Math.floor(patchSize));

  for (let by = 0; by < height; by += size) {
    for (let bx = 0; bx < width; bx += size) {
      const lPatch: number[] = [];
      const aPatch: number[] = [];
      const bPatch: number[] = [];
      const alphaPatch: number[] = [];

      for (let y = by; y < Math.min(by + size, height); y++) {
        for (let x = bx; x < Math.min(bx + size, width); x++) {
          const idx = (y * width + x) * 4;
          const alpha = raw[idx + 3];
          if (alpha <= 10) continue;
          const [l, a, b] = rgbToLabValues(raw[idx], raw[idx + 1], raw[idx + 2]);
          lPatch.push(l);
          aPatch.push(a);
          bPatch.push(b);
          alphaPatch.push(alpha);
        }
      }

      if (lPatch.length === 0) continue;

      const selectedL = selectPixelLuminanceByContrast(lPatch);
      const medianA = median(aPatch);
      const medianB = median(bPatch);
      const [r, g, b] = labToRgbValues(selectedL, medianA, medianB);
      const alpha = Math.round(median(alphaPatch));

      for (let y = by; y < Math.min(by + size, height); y++) {
        for (let x = bx; x < Math.min(bx + size, width); x++) {
          const idx = (y * width + x) * 4;
          if (raw[idx + 3] <= 10) continue;
          raw[idx] = r;
          raw[idx + 1] = g;
          raw[idx + 2] = b;
          raw[idx + 3] = Math.max(raw[idx + 3], alpha);
        }
      }
    }
  }
}

export function cleanDownscaleAndColorMap(imageData: ImageData, patchSize = 2): ImageData {
  const out = new Uint8ClampedArray(imageData.data);
  cleanDownscaleAndColorMapInPlace(out, imageData.width, imageData.height, patchSize);
  return new ImageData(out, imageData.width, imageData.height);
}

export interface ColorPoint {
  r: number;
  g: number;
  b: number;
  a: number;
}

export type DitheringMethod = 'floyd-steinberg' | 'atkinson' | 'sierra-lite' | 'bayer2x2' | 'bayer2x2-h' | 'bayer2x2-v' | 'bayer2x2-d' | 'bayer4x4' | 'bayer8x8' | 'none';

export interface LabColorPoint extends ColorPoint {
  l: number;
  labA: number;
  labB: number;
}

export function toLabPoint(p: ColorPoint): LabColorPoint {
  const [l, labA, labB] = rgbToLabValues(p.r, p.g, p.b);
  return { ...p, l, labA, labB };
}

function labPointDist(a: LabColorPoint, b: LabColorPoint): number {
  const deltaL = a.l - b.l;
  const deltaA = a.labA - b.labA;
  const deltaB = a.labB - b.labB;
  const labSq = deltaL * deltaL + deltaA * deltaA + deltaB * deltaB;
  const alphaDiff = 0.1 * (a.a - b.a);
  return Math.sqrt(labSq + alphaDiff * alphaDiff);
}

export function kMeansQuantize(
  pixels: ColorPoint[],
  numColors: number,
  maxIterations: number
): ColorPoint[] {
  if (pixels.length === 0 || numColors <= 0) return [];

  const labPixels: LabColorPoint[] = pixels.map(toLabPoint);
  // Seed from the actual image colors, not a diagonal interpolation of
  // per-channel RGB minima/maxima. That old diagonal could omit an entire
  // saturated hue (e.g. a blue accent) even with a sufficient palette size.
  // Start near the image's Lab center and then pick farthest real pixels,
  // distributing seeds across the occupied colors without randomness.
  let meanL = 0;
  let meanA = 0;
  let meanB = 0;
  for (const pixel of labPixels) {
    meanL += pixel.l;
    meanA += pixel.labA;
    meanB += pixel.labB;
  }
  meanL /= labPixels.length;
  meanA /= labPixels.length;
  meanB /= labPixels.length;

  let firstIndex = 0;
  let closestToMean = Infinity;
  for (let i = 0; i < labPixels.length; i++) {
    const pixel = labPixels[i];
    const d = (pixel.l - meanL) ** 2
      + (pixel.labA - meanA) ** 2
      + (pixel.labB - meanB) ** 2;
    if (d < closestToMean) {
      closestToMean = d;
      firstIndex = i;
    }
  }

  const centroids: ColorPoint[] = [{ ...pixels[firstIndex] }];
  const nearestSeedDistanceSq = new Float64Array(labPixels.length);
  nearestSeedDistanceSq.fill(Infinity);
  while (centroids.length < numColors) {
    const newest = toLabPoint(centroids[centroids.length - 1]);
    let farthestIndex = -1;
    let largestNearestDistanceSq = 0;
    for (let i = 0; i < labPixels.length; i++) {
      const pixel = labPixels[i];
      const d = (pixel.l - newest.l) ** 2
        + (pixel.labA - newest.labA) ** 2
        + (pixel.labB - newest.labB) ** 2
        + (0.1 * (pixel.a - newest.a)) ** 2;
      nearestSeedDistanceSq[i] = Math.min(nearestSeedDistanceSq[i], d);
      if (nearestSeedDistanceSq[i] > largestNearestDistanceSq) {
        largestNearestDistanceSq = nearestSeedDistanceSq[i];
        farthestIndex = i;
      }
    }
    // When requested colors exceed distinct input colors, stop rather than
    // seeding duplicate centroids that steal assignments from real colors.
    if (farthestIndex === -1 || largestNearestDistanceSq < 1e-8) break;
    centroids.push({ ...pixels[farthestIndex] });
  }

  const assignments = new Int32Array(labPixels.length);

  for (let iter = 0; iter < maxIterations; iter++) {
    const labCentroids = centroids.map(toLabPoint);

    for (let i = 0; i < labPixels.length; i++) {
      let minD = Infinity;
      let best = 0;
      for (let c = 0; c < labCentroids.length; c++) {
        const d = labPointDist(labPixels[i], labCentroids[c]);
        if (d < minD) {
          minD = d;
          best = c;
        }
      }
      assignments[i] = best;
    }

    const sums = centroids.map(() => ({ r: 0, g: 0, b: 0, a: 0, count: 0 }));
    for (let i = 0; i < labPixels.length; i++) {
      const c = assignments[i];
      sums[c].r += labPixels[i].r;
      sums[c].g += labPixels[i].g;
      sums[c].b += labPixels[i].b;
      sums[c].a += labPixels[i].a;
      sums[c].count++;
    }

    for (let c = 0; c < centroids.length; c++) {
      if (sums[c].count > 0) {
        centroids[c].r = sums[c].r / sums[c].count;
        centroids[c].g = sums[c].g / sums[c].count;
        centroids[c].b = sums[c].b / sums[c].count;
        centroids[c].a = sums[c].a / sums[c].count;
      }
    }
  }

  return centroids;
}

export function assignPixelsToCentroids(
  pixels: ColorPoint[],
  centroids: ColorPoint[]
): ColorPoint[] {
  const labPixels = pixels.map(toLabPoint);
  const labCentroids = centroids.map(toLabPoint);
  const result: ColorPoint[] = [];
  for (let i = 0; i < labPixels.length; i++) {
    let minD = Infinity;
    let best = 0;
    for (let c = 0; c < labCentroids.length; c++) {
      const d = labPointDist(labPixels[i], labCentroids[c]);
      if (d < minD) {
        minD = d;
        best = c;
      }
    }
    result.push({
      r: Math.round(labCentroids[best].r),
      g: Math.round(labCentroids[best].g),
      b: Math.round(labCentroids[best].b),
      a: Math.round(labCentroids[best].a),
    });
  }
  return result;
}

export interface QuantizeBufferOptions {
  numColors?: number;
  maxIterations?: number;
  ditheringMethod?: DitheringMethod;
  /** When set, k-means centroids are mapped to this palette BEFORE assign/dither. */
  paletteColors?: ColorPoint[];
  /** Alpha > this is treated as visible (worker path). Default 5. */
  alphaThreshold?: number;
}

/**
 * Shared emote quantize pipeline used by emoteProcessor.worker and quantizationWorker:
 * extract visible pixels → k-means → (optional theme map) → assign → write → (optional dither).
 */
export function quantizeBufferWithThemePalette(
  imageData: Uint8ClampedArray,
  width: number,
  height: number,
  options: QuantizeBufferOptions = {},
  accelerator?: WasmQuantizer | null,
): Uint8ClampedArray {
  const {
    numColors = 16,
    maxIterations = 10,
    ditheringMethod = 'none',
    paletteColors,
    alphaThreshold = 5,
  } = options;

  const visiblePixels: ColorPoint[] = [];
  const visibleIndices: number[] = [];
  for (let i = 0; i < imageData.length; i += 4) {
    if (imageData[i + 3] > alphaThreshold) {
      visiblePixels.push({
        r: imageData[i],
        g: imageData[i + 1],
        b: imageData[i + 2],
        a: imageData[i + 3],
      });
      visibleIndices.push(i);
    }
  }

  const raw = new Uint8ClampedArray(imageData);
  if (visiblePixels.length === 0) return raw;

  // Undefined selects automatically; explicit null is the reference/fallback.
  const backend = accelerator === undefined
    ? selectWasmQuantizer(visiblePixels.length, numColors, maxIterations) : accelerator;
  const centroids = backend?.cluster(visiblePixels, numColors, maxIterations, toLabPoint)
    ?? kMeansQuantize(visiblePixels, numColors, maxIterations);
  if (centroids.length === 0) return raw;

  const matchTheme = paletteColors?.length ? createPaletteMatcher(paletteColors) : null;
  const workingPalette: ColorPoint[] =
    matchTheme
      ? centroids.map((c) => {
          const mapped = matchTheme(c.r, c.g, c.b, c.a);
          return { r: mapped.r, g: mapped.g, b: mapped.b, a: mapped.a };
        })
      : centroids.map((c) => ({
          r: Math.round(c.r),
          g: Math.round(c.g),
          b: Math.round(c.b),
          a: Math.round(c.a),
        }));

  if (ditheringMethod !== 'none') {
    // Quantized RGB values have already discarded the residual needed for
    // ordered/error-diffusion dithering. Dither the *source* using the same
    // selected palette, not the already-quantized result.
    return applyPaletteDithering(imageData, width, height, workingPalette, ditheringMethod);
  }

  const quantized = backend?.assign(visiblePixels, workingPalette, toLabPoint)
    ?? assignPixelsToCentroids(visiblePixels, workingPalette);
  for (let j = 0; j < visibleIndices.length; j++) {
    const i = visibleIndices[j];
    raw[i] = quantized[j].r;
    raw[i + 1] = quantized[j].g;
    raw[i + 2] = quantized[j].b;
  }

  return raw;
}

const bayer2x2 = [
  [0, 2],
  [3, 1],
];
const bayer2x2H = [
  [3, 3],
  [1, 0],
];
const bayer2x2V = [
  [1, 3],
  [0, 3],
];
const bayer2x2D = [
  [3, 0],
  [0, 2],
];
const bayer4x4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];
const bayer8x8 = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
];

function createPaletteMatcher(palette: ColorPoint[]) {
  const labPalette = palette.map(toLabPoint);
  return (r: number, g: number, b: number, a: number): ColorPoint => {
    const point = toLabPoint({ r, g, b, a });
    let best = labPalette[0];
    let bestDistance = Infinity;
    for (const color of labPalette) {
      const dl = point.l - color.l;
      const da = point.labA - color.labA;
      const db = point.labB - color.labB;
      const alpha = 0.1 * (a - color.a);
      // Preserve the original score (including floating-point tie behavior).
      const lab = Math.sqrt(dl * dl + da * da + db * db);
      const distance = Math.sqrt(lab * lab + alpha * alpha);
      if (distance < bestDistance) {
        best = color;
        bestDistance = distance;
      }
    }
    return { r: Math.round(best.r), g: Math.round(best.g), b: Math.round(best.b), a: Math.round(best.a) };
  };
}

export function nearestPaletteColor(r: number, g: number, b: number, a: number, palette: ColorPoint[]): ColorPoint {
  return createPaletteMatcher(palette)(r, g, b, a);
}

function getOrderedMatrix(method: DitheringMethod): { matrix: number[][]; size: number } | null {
  switch (method) {
    case 'bayer2x2': return { matrix: bayer2x2, size: 2 };
    case 'bayer2x2-h': return { matrix: bayer2x2H, size: 2 };
    case 'bayer2x2-v': return { matrix: bayer2x2V, size: 2 };
    case 'bayer2x2-d': return { matrix: bayer2x2D, size: 2 };
    case 'bayer4x4': return { matrix: bayer4x4, size: 4 };
    case 'bayer8x8': return { matrix: bayer8x8, size: 8 };
    default: return null;
  }
}

function getDiffusionWeights(method: DitheringMethod): Array<{ dx: number; dy: number; weight: number }> {
  switch (method) {
    case 'floyd-steinberg':
      return [
        { dx: 1, dy: 0, weight: 7 / 16 },
        { dx: -1, dy: 1, weight: 3 / 16 },
        { dx: 0, dy: 1, weight: 5 / 16 },
        { dx: 1, dy: 1, weight: 1 / 16 },
      ];
    case 'atkinson':
      return [
        { dx: 1, dy: 0, weight: 1 / 8 },
        { dx: 2, dy: 0, weight: 1 / 8 },
        { dx: -1, dy: 1, weight: 1 / 8 },
        { dx: 0, dy: 1, weight: 1 / 8 },
        { dx: 1, dy: 1, weight: 1 / 8 },
        { dx: 0, dy: 2, weight: 1 / 8 },
      ];
    case 'sierra-lite':
      return [
        { dx: 1, dy: 0, weight: 2 / 4 },
        { dx: -1, dy: 1, weight: 1 / 4 },
        { dx: 0, dy: 1, weight: 1 / 4 },
      ];
    default:
      return [];
  }
}

export function applyPaletteDithering(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  palette: ColorPoint[],
  method: DitheringMethod,
): Uint8ClampedArray {
  const result = new Uint8ClampedArray(source);
  if (palette.length === 0) return result;

  const matchPalette = createPaletteMatcher(palette);
  const ordered = getOrderedMatrix(method);
  if (ordered) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = (y * width + x) * 4;
        const alpha = source[index + 3];
        if (alpha < 5) continue;
        const threshold = (ordered.matrix[y % ordered.size][x % ordered.size] + 0.5) / (ordered.size * ordered.size);
        const bias = (threshold - 0.5) * 128;
        const color = matchPalette(
          clampByte(source[index] + bias),
          clampByte(source[index + 1] + bias),
          clampByte(source[index + 2] + bias),
          alpha,
        );
        result[index] = color.r;
        result[index + 1] = color.g;
        result[index + 2] = color.b;
      }
    }
    return result;
  }

  const weights = getDiffusionWeights(method);
  const work = new Float32Array(source.length);
  for (let i = 0; i < source.length; i++) work[i] = source[i];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4;
      const alpha = source[index + 3];
      if (alpha < 5) continue;

      const oldR = clampByte(work[index]);
      const oldG = clampByte(work[index + 1]);
      const oldB = clampByte(work[index + 2]);
      const color = matchPalette(oldR, oldG, oldB, alpha);
      result[index] = color.r;
      result[index + 1] = color.g;
      result[index + 2] = color.b;

      const errR = oldR - color.r;
      const errG = oldG - color.g;
      const errB = oldB - color.b;

      for (const { dx, dy, weight } of weights) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const nextIndex = (ny * width + nx) * 4;
        if (source[nextIndex + 3] !== 255) continue;
        work[nextIndex] += errR * weight;
        work[nextIndex + 1] += errG * weight;
        work[nextIndex + 2] += errB * weight;
      }
    }
  }

  return result;
}

export function scaleEPX(imageData: ImageData, scale: number): ImageData {
  const src = imageData.data;
  const srcW = imageData.width;
  const srcH = imageData.height;
  const dstW = srcW * scale;
  const dstH = srcH * scale;
  const dst = new Uint8ClampedArray(dstW * dstH * 4);

  function getIdx(x: number, y: number): number {
    return (y * srcW + x) * 4;
  }

  function sameRGB(ax: number, ay: number, bx: number, by: number): boolean {
    if (ax < 0 || ax >= srcW || ay < 0 || ay >= srcH) return false;
    if (bx < 0 || bx >= srcW || by < 0 || by >= srcH) return false;
    const ai = getIdx(ax, ay);
    const bi = getIdx(bx, by);
    return src[ai] === src[bi] && src[ai + 1] === src[bi + 1] && src[ai + 2] === src[bi + 2];
  }

  for (let y = 0; y < srcH; y++) {
    for (let x = 0; x < srcW; x++) {
      const pi = getIdx(x, y);
      const cr = src[pi];
      const cg = src[pi + 1];
      const cb = src[pi + 2];
      const ca = src[pi + 3];

      const hasN = y > 0;
      const hasS = y < srcH - 1;
      const hasW = x > 0;
      const hasE = x < srcW - 1;

      const sameN = hasN && sameRGB(x, y, x, y - 1);
      const sameW = hasW && sameRGB(x, y, x - 1, y);
      const sameE = hasE && sameRGB(x, y, x + 1, y);

      const wNe = hasW && hasE;
      const nNs = hasN && hasS;

      const useW = sameW && (!wNe || !sameE) && (!nNs || !sameN);
      const useE = sameE && (!wNe || !sameW) && (!nNs || !sameN);
      const p0r = useW && hasN && sameRGB(x, y, x - 1, y - 1) ? src[getIdx(x - 1, y - 1)] : cr;
      const p0g = useW && hasN && sameRGB(x, y, x - 1, y - 1) ? src[getIdx(x - 1, y - 1) + 1] : cg;
      const p0b = useW && hasN && sameRGB(x, y, x - 1, y - 1) ? src[getIdx(x - 1, y - 1) + 2] : cb;

      const p1r = useE && hasN && sameRGB(x, y, x + 1, y - 1) ? src[getIdx(x + 1, y - 1)] : cr;
      const p1g = useE && hasN && sameRGB(x, y, x + 1, y - 1) ? src[getIdx(x + 1, y - 1) + 1] : cg;
      const p1b = useE && hasN && sameRGB(x, y, x + 1, y - 1) ? src[getIdx(x + 1, y - 1) + 2] : cb;

      const p2r = useW && hasS && sameRGB(x, y, x - 1, y + 1) ? src[getIdx(x - 1, y + 1)] : cr;
      const p2g = useW && hasS && sameRGB(x, y, x - 1, y + 1) ? src[getIdx(x - 1, y + 1) + 1] : cg;
      const p2b = useW && hasS && sameRGB(x, y, x - 1, y + 1) ? src[getIdx(x - 1, y + 1) + 2] : cb;

      const p3r = useE && hasS && sameRGB(x, y, x + 1, y + 1) ? src[getIdx(x + 1, y + 1)] : cr;
      const p3g = useE && hasS && sameRGB(x, y, x + 1, y + 1) ? src[getIdx(x + 1, y + 1) + 1] : cg;
      const p3b = useE && hasS && sameRGB(x, y, x + 1, y + 1) ? src[getIdx(x + 1, y + 1) + 2] : cb;

      const dy = y * 2;
      const dx = x * 2;

      const o0 = (dy * dstW + dx) * 4;
      dst[o0] = p0r; dst[o0 + 1] = p0g; dst[o0 + 2] = p0b; dst[o0 + 3] = ca;

      const o1 = (dy * dstW + dx + 1) * 4;
      dst[o1] = p1r; dst[o1 + 1] = p1g; dst[o1 + 2] = p1b; dst[o1 + 3] = ca;

      const o2 = ((dy + 1) * dstW + dx) * 4;
      dst[o2] = p2r; dst[o2 + 1] = p2g; dst[o2 + 2] = p2b; dst[o2 + 3] = ca;

      const o3 = ((dy + 1) * dstW + dx + 1) * 4;
      dst[o3] = p3r; dst[o3 + 1] = p3g; dst[o3 + 2] = p3b; dst[o3 + 3] = ca;
    }
  }

  return new ImageData(dst, dstW, dstH);
}
