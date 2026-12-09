// PixelOE Outline Expansion
// Detail-Oriented Pixelization based on Contrast-Aware Outline Expansion
// SPDX-License-Identifier: Apache-2.0
// Original algorithm: Shin-Ying Yeh (KohakuBlueleaf/PixelOE).
// JavaScript port: https://github.com/Jannchie/PixelOE.js
// Modified for Hitumote: RGBA processing, shared math and optional Wasm kernels.
// See NOTICE and licenses/pixeloe/LICENSE for provenance and terms.
import { clamp, clampByte } from './mathUtils';
import { selectWasmImageKernels, type WasmImageKernels } from './wasmCore';

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

function getLuminance(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function cloneImageData(src: ImageData): ImageData {
  return new ImageData(
    new Uint8ClampedArray(src.data),
    src.width,
    src.height
  );
}

/**
 * Morphological erosion: shrinks bright regions
 */
export function erode(src: ImageData, iterations: number = 1, accelerator?: WasmImageKernels | null): ImageData {
  const backend = accelerator === undefined ? selectWasmImageKernels(src.width * src.height) : accelerator;
  const accelerated = backend?.morph(src, iterations, 0);
  if (accelerated) return new ImageData(accelerated, src.width, src.height);
  let img = cloneImageData(src);
  const w = img.width;
  const h = img.height;

  for (let iter = 0; iter < iterations; iter++) {
    const out = new Uint8ClampedArray(img.data);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let minR = 255, minG = 255, minB = 255, minA = 255;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const py = clamp(0, h - 1, y + dy);
            const px = clamp(0, w - 1, x + dx);
            const idx = (py * w + px) * 4;
            minR = Math.min(minR, img.data[idx]);
            minG = Math.min(minG, img.data[idx + 1]);
            minB = Math.min(minB, img.data[idx + 2]);
            minA = Math.min(minA, img.data[idx + 3]);
          }
        }
        const i = (y * w + x) * 4;
        out[i] = minR;
        out[i + 1] = minG;
        out[i + 2] = minB;
        out[i + 3] = minA;
      }
    }
    img = new ImageData(out, w, h);
  }
  return img;
}

/**
 * Morphological dilation: expands bright regions
 */
export function dilate(src: ImageData, iterations: number = 1, accelerator?: WasmImageKernels | null): ImageData {
  const backend = accelerator === undefined ? selectWasmImageKernels(src.width * src.height) : accelerator;
  const accelerated = backend?.morph(src, iterations, 1);
  if (accelerated) return new ImageData(accelerated, src.width, src.height);
  let img = cloneImageData(src);
  const w = img.width;
  const h = img.height;

  for (let iter = 0; iter < iterations; iter++) {
    const out = new Uint8ClampedArray(img.data);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let maxR = 0, maxG = 0, maxB = 0, maxA = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const py = clamp(0, h - 1, y + dy);
            const px = clamp(0, w - 1, x + dx);
            const idx = (py * w + px) * 4;
            maxR = Math.max(maxR, img.data[idx]);
            maxG = Math.max(maxG, img.data[idx + 1]);
            maxB = Math.max(maxB, img.data[idx + 2]);
            maxA = Math.max(maxA, img.data[idx + 3]);
          }
        }
        const i = (y * w + x) * 4;
        out[i] = maxR;
        out[i + 1] = maxG;
        out[i + 2] = maxB;
        out[i + 3] = maxA;
      }
    }
    img = new ImageData(out, w, h);
  }
  return img;
}

/**
 * Calculate expansion weight map based on local contrast.
 * Returns per-pixel weights in [0, 1] determining how much to blend
 * eroded vs dilated results.
 */
function calculateExpansionWeight(
  src: ImageData,
  patchSize: number = 8,
  stride: number = 2,
  avgScale: number = 10,
  distScale: number = 3,
  accelerator?: WasmImageKernels | null
): Float32Array {
  const w = src.width;
  const h = src.height;
  const weights = new Float32Array(w * h);
  const raw = src.data;

  const halfPatch = Math.floor(patchSize / 2);
  const halfMedianPatch = patchSize;

  const stats = accelerator?.contrast(src, patchSize, stride);
  let statsOffset = 0;

  // Process in chunks with overlap
  for (let y = 0; y < h; y += stride) {
    for (let x = 0; x < w; x += stride) {
      let medianValue: number;
      let patchMin: number;
      let patchMax: number;
      if (stats) {
        medianValue = stats[statsOffset++];
        patchMin = stats[statsOffset++];
        patchMax = stats[statsOffset++];
      } else {
        // Collect luminance values for median (larger patch)
        const medianVals: number[] = [];
        for (let py = y - halfMedianPatch; py <= y + halfMedianPatch; py++) {
          for (let px = x - halfMedianPatch; px <= x + halfMedianPatch; px++) {
            const clampedX = clamp(0, w - 1, px);
            const clampedY = clamp(0, h - 1, py);
            const idx = (clampedY * w + clampedX) * 4;
            medianVals.push(getLuminance(raw[idx], raw[idx + 1], raw[idx + 2]));
          }
        }

        // Collect luminance values for min/max (smaller patch)
        patchMin = 1;
        patchMax = 0;
        for (let py = y - halfPatch; py <= y + halfPatch; py++) {
          for (let px = x - halfPatch; px <= x + halfPatch; px++) {
            const clampedX = clamp(0, w - 1, px);
            const clampedY = clamp(0, h - 1, py);
            const idx = (clampedY * w + clampedX) * 4;
            const l = getLuminance(raw[idx], raw[idx + 1], raw[idx + 2]);
            patchMin = Math.min(patchMin, l);
            patchMax = Math.max(patchMax, l);
          }
        }

        // Fast median
        medianVals.sort((a, b) => a - b);
        medianValue = medianVals[Math.floor(medianVals.length / 2)];
      }

      // Fill stride x stride block with same weight
      const brightDist = patchMax - medianValue;
      const darkDist = medianValue - patchMin;
      const weight = sigmoid((medianValue - 0.5) * avgScale - (brightDist - darkDist) * distScale);

      for (let dy = 0; dy < stride && y + dy < h; dy++) {
        for (let dx = 0; dx < stride && x + dx < w; dx++) {
          weights[(y + dy) * w + (x + dx)] = weight;
        }
      }
    }
  }

  // Normalize weights to [0, 1]
  let minW = weights[0];
  let maxW = weights[0];
  for (let i = 1; i < weights.length; i++) {
    if (weights[i] < minW) minW = weights[i];
    if (weights[i] > maxW) maxW = weights[i];
  }
  const range = maxW - minW;
  if (range > 0) {
    for (let i = 0; i < weights.length; i++) {
      weights[i] = (weights[i] - minW) / range;
    }
  }

  return weights;
}

/**
 * Calculate orig_weight from expansion weights.
 * Controls how much original image is preserved in the blend.
 */
function calculateOrigWeight(weights: Float32Array): Float32Array {
  const orig = new Float32Array(weights.length);
  for (let i = 0; i < weights.length; i++) {
    orig[i] = sigmoid((weights[i] - 0.5) * 5) * 0.25;
  }
  return orig;
}

/**
 * Three-way weighted blend: erode, dilate, original
 */
function threeWayBlend(
  eroded: ImageData,
  dilated: ImageData,
  original: ImageData,
  weights: Float32Array,
  origWeights: Float32Array
): ImageData {
  const w = original.width;
  const h = original.height;
  const out = new Uint8ClampedArray(original.data);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const wgt = weights[y * w + x];
      const origWgt = origWeights[y * w + x];

      // Blend eroded * weight + dilated * (1 - weight)
      const r1 = eroded.data[i] * wgt + dilated.data[i] * (1 - wgt);
      const g1 = eroded.data[i + 1] * wgt + dilated.data[i + 1] * (1 - wgt);
      const b1 = eroded.data[i + 2] * wgt + dilated.data[i + 2] * (1 - wgt);
      const a1 = eroded.data[i + 3] * wgt + dilated.data[i + 3] * (1 - wgt);

      // Blend with original
      out[i] = clampByte(r1 * (1 - origWgt) + original.data[i] * origWgt);
      out[i + 1] = clampByte(g1 * (1 - origWgt) + original.data[i + 1] * origWgt);
      out[i + 2] = clampByte(b1 * (1 - origWgt) + original.data[i + 2] * origWgt);
      out[i + 3] = clampByte(a1 * (1 - origWgt) + original.data[i + 3] * origWgt);
    }
  }

  return new ImageData(out, w, h);
}

/**
 * Smooth morphological operations using a 3x3 cross kernel
 * (less aggressive than full 3x3 square)
 */
function erodeSmooth(src: ImageData, iterations: number = 1, accelerator?: WasmImageKernels | null): ImageData {
  const backend = accelerator === undefined ? selectWasmImageKernels(src.width * src.height) : accelerator;
  const accelerated = backend?.morph(src, iterations, 2);
  if (accelerated) return new ImageData(accelerated, src.width, src.height);
  let img = cloneImageData(src);
  const w = img.width;
  const h = img.height;
  const crossOffsets = [
    [0, -1], [0, 1], [-1, 0], [1, 0], [0, 0]
  ];

  for (let iter = 0; iter < iterations; iter++) {
    const out = new Uint8ClampedArray(img.data);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let minR = 255, minG = 255, minB = 255, minA = 255;
        for (const [dx, dy] of crossOffsets) {
          const py = clamp(0, h - 1, y + dy);
          const px = clamp(0, w - 1, x + dx);
          const idx = (py * w + px) * 4;
          minR = Math.min(minR, img.data[idx]);
          minG = Math.min(minG, img.data[idx + 1]);
          minB = Math.min(minB, img.data[idx + 2]);
          minA = Math.min(minA, img.data[idx + 3]);
        }
        const i = (y * w + x) * 4;
        out[i] = minR;
        out[i + 1] = minG;
        out[i + 2] = minB;
        out[i + 3] = minA;
      }
    }
    img = new ImageData(out, w, h);
  }
  return img;
}

function dilateSmooth(src: ImageData, iterations: number = 1, accelerator?: WasmImageKernels | null): ImageData {
  const backend = accelerator === undefined ? selectWasmImageKernels(src.width * src.height) : accelerator;
  const accelerated = backend?.morph(src, iterations, 3);
  if (accelerated) return new ImageData(accelerated, src.width, src.height);
  let img = cloneImageData(src);
  const w = img.width;
  const h = img.height;
  const crossOffsets = [
    [0, -1], [0, 1], [-1, 0], [1, 0], [0, 0]
  ];

  for (let iter = 0; iter < iterations; iter++) {
    const out = new Uint8ClampedArray(img.data);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let maxR = 0, maxG = 0, maxB = 0, maxA = 0;
        for (const [dx, dy] of crossOffsets) {
          const py = clamp(0, h - 1, y + dy);
          const px = clamp(0, w - 1, x + dx);
          const idx = (py * w + px) * 4;
          maxR = Math.max(maxR, img.data[idx]);
          maxG = Math.max(maxG, img.data[idx + 1]);
          maxB = Math.max(maxB, img.data[idx + 2]);
          maxA = Math.max(maxA, img.data[idx + 3]);
        }
        const i = (y * w + x) * 4;
        out[i] = maxR;
        out[i + 1] = maxG;
        out[i + 2] = maxB;
        out[i + 3] = maxA;
      }
    }
    img = new ImageData(out, w, h);
  }
  return img;
}

export interface OutlineExpansionOptions {
  erodeIters?: number;
  dilateIters?: number;
  patchSize?: number;
  avgScale?: number;
  distScale?: number;
}

/**
 * Main outline expansion function.
 * Expands outlines of key features so they survive downscaling.
 * This is the first step of the PixelOE algorithm.
 */
export function outlineExpansion(
  src: ImageData,
  options: OutlineExpansionOptions = {},
  accelerator?: WasmImageKernels | null
): ImageData {
  const {
    erodeIters = 2,
    dilateIters = 2,
    patchSize = 8,
    avgScale = 10,
    distScale = 3,
  } = options;

  const backend = accelerator === undefined ? selectWasmImageKernels(src.width * src.height) : accelerator;

  // Step 1: Calculate expansion weights
  const weights = calculateExpansionWeight(src, patchSize, Math.max(1, Math.floor(patchSize / 4) * 2), avgScale, distScale, backend);

  // Step 2: Calculate orig_weight
  const origWeights = calculateOrigWeight(weights);

  // Step 3: Apply morphological operations
  const imgErode = erode(src, erodeIters, backend);
  const imgDilate = dilate(src, dilateIters, backend);

  // Step 4: Three-way weighted blend
  let result = threeWayBlend(imgErode, imgDilate, src, weights, origWeights);

  // Step 5: Second round of morphological operations with smoothing
  result = erodeSmooth(result, erodeIters, backend);
  result = dilateSmooth(result, dilateIters * 2, backend);
  result = erodeSmooth(result, erodeIters, backend);

  return result;
}
