import wasmDataUrl from './noita_core.wasm?url&inline';
import type { ColorPoint, LabColorPoint } from './colorScience';

const STRIDE = 7;
const MAX_POINTS = 65_536;
const MAX_COLORS = 128;
type Convert = (p: ColorPoint) => LabColorPoint;

interface CoreExports {
  memory: WebAssembly.Memory;
  abi_version(): number;
  prepare(n: number, k: number): number;
  points_ptr(): number;
  centers_ptr(): number;
  seeds_ptr(): number;
  assignments_ptr(): number;
  sums_ptr(): number;
  seed(): number;
  assign(k: number, reduce: number): number;
  image_prepare(n: number): number;
  image_input_ptr(): number;
  image_stats_ptr(): number;
  image_contrast(w: number, h: number, patch: number, stride: number): number;
  image_morph(w: number, h: number, iterations: number, mode: number): number;
}

export interface WasmQuantizer {
  cluster(pixels: ColorPoint[], k: number, iterations: number, convert: Convert): ColorPoint[] | null;
  assign(pixels: ColorPoint[], centers: ColorPoint[], convert: Convert): ColorPoint[] | null;
}

export interface WasmImageKernels {
  contrast(src: ImageData, patch: number, stride: number): Float64Array | null;
  morph(src: ImageData, iterations: number, mode: number): Uint8ClampedArray<ArrayBuffer> | null;
}

type WasmCore = WasmQuantizer & WasmImageKernels;

/** The small embedded binary needs no network, new service, or shared memory.
 * Compilation is lazy and failure (including CSP/old CEF) is non-fatal.
 */
export function createWasmCore(dataUrl: string): WasmCore | null {
  try {
    const prefix = 'data:application/wasm;base64,';
    if (!dataUrl.startsWith(prefix) || typeof WebAssembly === 'undefined') return null;
    const binary = atob(dataUrl.slice(prefix.length));
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    const core = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports as unknown as CoreExports;
    if (core.abi_version() !== 2) return null;
    function pack(view: Float64Array, points: ColorPoint[], convert: Convert) {
      for (let i = 0; i < points.length; i++) {
        const p = convert(points[i]);
        const j = i * STRIDE;
        view[j] = p.r; view[j+1] = p.g; view[j+2] = p.b; view[j+3] = p.a;
        view[j+4] = p.l; view[j+5] = p.labA; view[j+6] = p.labB;
      }
    }
    function prepare(pixels: ColorPoint[], k: number, convert: Convert): boolean {
      if (!Number.isInteger(k) || k < 1 || k > MAX_COLORS || !pixels.length || pixels.length > MAX_POINTS) return false;
      if (!core.prepare(pixels.length, k)) return false;
      // Obtain views only after allocations; memory.grow detaches old views.
      pack(new Float64Array(core.memory.buffer, core.points_ptr(), pixels.length * STRIDE), pixels, convert);
      return true;
    }
    function centersView(centers: ColorPoint[], convert: Convert) {
      pack(new Float64Array(core.memory.buffer, core.centers_ptr(), centers.length * STRIDE), centers, convert);
    }

    function prepareImage(src: ImageData): boolean {
      const n = src.width * src.height;
      if (!Number.isSafeInteger(n) || n < 1 || n > 384 * 384 ||
          src.data.length !== n * 4 || !core.image_prepare(n)) return false;
      new Uint8Array(core.memory.buffer, core.image_input_ptr(), n * 4).set(src.data);
      return true;
    }

    return {
      contrast(src, patch, stride) {
        try {
          if (!Number.isInteger(patch) || !Number.isInteger(stride) || patch < 1 || patch > 16 ||
              stride < 1 || stride > 32 || !prepareImage(src) ||
              !core.image_contrast(src.width, src.height, patch, stride)) return null;
          const n = Math.ceil(src.width / stride) * Math.ceil(src.height / stride) * 3;
          return new Float64Array(new Float64Array(core.memory.buffer, core.image_stats_ptr(), n));
        } catch { return null; }
      },
      morph(src, iterations, mode) {
        try {
          if (!Number.isInteger(iterations) || iterations < 1 || iterations > 16 ||
              !Number.isInteger(mode) || mode < 0 || mode > 3 ||
              !prepareImage(src) || !core.image_morph(src.width, src.height, iterations, mode)) return null;
          // Never expose a borrowed view that could detach on another job.
          return new Uint8ClampedArray(new Uint8Array(core.memory.buffer, core.image_input_ptr(), src.data.length));
        } catch { return null; }
      },
      cluster(pixels, k, iterations, convert) {
        try {
          if (!Number.isInteger(iterations) || iterations < 0 || iterations > 100 || !prepare(pixels, k, convert)) return null;
          const count = core.seed();
          if (count < 1 || count > k) return null;
          const seeds = new Uint32Array(core.memory.buffer, core.seeds_ptr(), count);
          const centers = Array.from(seeds, i => ({...pixels[i]}));
          for (let iter = 0; iter < iterations; iter++) {
            centersView(centers, convert);
            if (!core.assign(count, 1)) return null;
            const sums = new Float64Array(core.memory.buffer, core.sums_ptr(), count * 5);
            for (let c = 0; c < count; c++) {
              const j = c * 5, n = sums[j+4];
              if (n > 0) {
                centers[c].r = sums[j]/n;
                centers[c].g = sums[j+1]/n;
                centers[c].b = sums[j+2]/n;
                centers[c].a = sums[j+3]/n;
              }
            }
          }
          return centers;
        } catch { return null; }
      },
      assign(pixels, centers, convert) {
        try {
          if (!prepare(pixels, centers.length, convert)) return null;
          centersView(centers, convert);
          if (!core.assign(centers.length, 0)) return null;
          const indices = new Uint32Array(core.memory.buffer, core.assignments_ptr(), pixels.length);
          return Array.from(indices, i => {
            const p = centers[i];
            return {r:Math.round(p.r),g:Math.round(p.g),b:Math.round(p.b),a:Math.round(p.a)};
          });
        } catch { return null; }
      },
    };
  } catch { return null; }
}

let cached: WasmCore | null | undefined;
export function getWasmCore(): WasmCore | null {
  if (cached === undefined) cached = createWasmCore(wasmDataUrl);
  return cached;
}

/** The crossover is conservative: tiny/sparse emotes avoid both compilation
 * and packing overhead. The limit also bounds retained worker memory.
 */
export function selectWasmQuantizer(n: number, k: number, iterations: number): WasmQuantizer | null {
  if (!Number.isInteger(n) || n < 1 || n > MAX_POINTS ||
      !Number.isInteger(k) || k < 1 || k > MAX_COLORS ||
      !Number.isInteger(iterations) || iterations < 1 || iterations > 100 ||
      n * k * (iterations + 1) < 40_000) return null;
  return getWasmCore();
}


export function selectWasmImageKernels(n: number): WasmImageKernels | null {
  return Number.isSafeInteger(n) && n >= 1024 && n <= 384 * 384 ? getWasmCore() : null;
}
