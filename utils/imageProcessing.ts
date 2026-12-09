// Image processing utilities adapted from PixelOE
// Simplified k-means color quantization for better material mapping

import { cleanDownscaleAndColorMap, quantizeBufferWithThemePalette } from './colorScience';
import { outlineExpansion } from './pixelOE';
import { pixelOEToTarget } from './pixelOEResize';
import { createLogger } from './logger';
import type { DitheringMethod } from './colorScience';

export interface QuantizationOptions {
  numColors?: number;
  maxIterations?: number;
  targetWidth?: number;
  targetHeight?: number;
  ditheringMethod?: DitheringMethod;
  alphaThreshold?: number;
  /** Theme palette colors — when set, centroids map to these before dither (matches emoteProcessor.worker). */
  paletteColors?: Array<{ r: number; g: number; b: number; a: number }>;
}

export { cleanDownscaleAndColorMap, outlineExpansion };

const log = createLogger('imageProcessing');

const MAX_QUANTIZATION_WORKERS = 3;
const MAX_QUEUED_JOBS = 64;
const IDLE_TIMEOUT_MS = 30_000;
const JOB_TIMEOUT_MS = 30_000;

type Job = {
  imageData: ImageData;
  options: QuantizationOptions;
  resolve: (image: ImageData) => void;
  reject: (reason: unknown) => void;
};

type Slot = {
  worker: Worker;
  busy: boolean;
  idleTimer?: ReturnType<typeof setTimeout>;
};

const slots = new Set<Slot>();
const queue: Job[] = [];

function retire(slot: Slot) {
  clearTimeout(slot.idleTimer);
  slots.delete(slot);
  slot.worker.terminate();
}

function runJob(slot: Slot, job: Job) {
  const { worker } = slot;
  const { imageData, options } = job;
  const width = options.targetWidth ?? imageData.width;
  const height = options.targetHeight ?? imageData.height;
  slot.busy = true;
  clearTimeout(slot.idleTimer);
  let done = false;
  const timeout = setTimeout(() => finish(new Error('Quantization timed out')), JOB_TIMEOUT_MS);

  function finish(error?: unknown, result?: ImageData) {
    if (done) return;
    done = true;
    clearTimeout(timeout);
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    if (result) {
      slot.busy = false;
      slot.idleTimer = setTimeout(() => retire(slot), IDLE_TIMEOUT_MS);
      job.resolve(result);
    } else {
      retire(slot);
      job.reject(error ?? new Error('Quantization failed'));
    }
    pumpQueue();
  }

  worker.onmessage = (event: MessageEvent) => {
    const response = event.data;
    if (response.type === 'error') {
      finish(new Error(response.error));
      return;
    }
    if (response.type !== 'quantized') return;
    try {
      const pixels = response.quantizedData as Uint8ClampedArray<ArrayBuffer>;
      if (!(pixels instanceof Uint8ClampedArray) || pixels.length !== width * height * 4) {
        throw new Error('Quantized data length mismatch');
      }
      finish(undefined, new ImageData(pixels, width, height));
    } catch (error) {
      finish(error);
    }
  };
  worker.onerror = (error) => finish(error);
  worker.onmessageerror = () => finish(new Error('Invalid quantization worker response'));

  try {
    // Own the transferred copy; callers may need their source for fallback or
    // cached animation frames. Never detach the caller's ImageData buffer.
    const pixels = new Uint8ClampedArray(imageData.data);
    worker.postMessage({
      type: 'quantize',
      imageData: pixels,
      width: imageData.width,
      height: imageData.height,
      options: { ...options, targetWidth: width, targetHeight: height },
    }, [pixels.buffer]);
  } catch (error) {
    finish(error);
  }
}

function pumpQueue() {
  while (queue.length) {
    let slot = [...slots].find(candidate => !candidate.busy);
    if (!slot) {
      if (slots.size >= MAX_QUANTIZATION_WORKERS) return;
      try {
        slot = {
          worker: new Worker(new URL('./quantizationWorker.ts', import.meta.url), { type: 'module' }),
          busy: false,
        };
        slots.add(slot);
      } catch (error) {
        queue.shift()!.reject(error);
        continue;
      }
    }
    runJob(slot, queue.shift()!);
  }
}

function quantizeInWorker(
  imageData: ImageData,
  options: QuantizationOptions = {}
): Promise<ImageData> {
  return new Promise((resolve, reject) => {
    if (queue.length >= MAX_QUEUED_JOBS) {
      reject(new Error('Quantization queue is full'));
      return;
    }
    queue.push({ imageData, options, resolve, reject });
    pumpQueue();
  });
}

/** Preserve the full color pipeline when worker construction, transfer or execution fails. */
export async function quantizeImageData(
  imageData: ImageData,
  options: QuantizationOptions = {},
): Promise<ImageData> {
  try {
    return await quantizeInWorker(imageData, options);
  } catch (error) {
    log.warn('Quantization worker unavailable; using main-thread PixelOE and palette quantization', error);
    const small = pixelOEToTarget(imageData, options.targetWidth ?? imageData.width, options.targetHeight ?? imageData.height);
    const pixels = quantizeBufferWithThemePalette(small.data, small.width, small.height, options);
    return new ImageData(new Uint8ClampedArray(pixels), small.width, small.height);
  }
}
