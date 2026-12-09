import {
  quantizeBufferWithThemePalette,
  type ColorPoint,
  type DitheringMethod,
} from './colorScience';
import { pixelOEToTarget } from './pixelOEResize';

interface QuantizeOptions {
  numColors?: number;
  maxIterations?: number;
  targetWidth?: number;
  targetHeight?: number;
  ditheringMethod?: DitheringMethod;
  alphaThreshold?: number;
  paletteColors?: ColorPoint[];
}

interface WorkerPingMessage {
  type: 'ping';
}

interface WorkerQuantizeMessage {
  type: 'quantize';
  imageData: Uint8ClampedArray;
  width: number;
  height: number;
  options: QuantizeOptions;
}

interface WorkerReadyMessage {
  type: 'ready';
}

interface WorkerQuantizedMessage {
  type: 'quantized';
  quantizedData: Uint8ClampedArray;
}

interface WorkerErrorMessage {
  type: 'error';
  error: string;
}

type IncomingMessage = WorkerPingMessage | WorkerQuantizeMessage;

const ctx = self as unknown as Worker;

// Worker message handler
ctx.onmessage = function(e: MessageEvent<IncomingMessage>): void {
  const message = e.data;

  if (message.type === 'ping') {
    ctx.postMessage({ type: 'ready' } satisfies WorkerReadyMessage);
  } else if (message.type === 'quantize') {
    try {
      const expectedLength = message.width * message.height * 4;
      if (message.imageData.length !== expectedLength) {
        ctx.postMessage({
          type: 'error',
          error: `Input data length mismatch: expected ${expectedLength}, got ${message.imageData.length}`
        } satisfies WorkerErrorMessage);
        return;
      }

      const small = pixelOEToTarget(
        new ImageData(message.imageData as Uint8ClampedArray<ArrayBuffer>, message.width, message.height),
        message.options.targetWidth ?? message.width,
        message.options.targetHeight ?? message.height,
      );
      const quantizedData = quantizeBufferWithThemePalette(
        small.data,
        small.width,
        small.height,
        {
          numColors: message.options.numColors,
          maxIterations: message.options.maxIterations,
          ditheringMethod: message.options.ditheringMethod,
          paletteColors: message.options.paletteColors,
          alphaThreshold: message.options.alphaThreshold,
        }
      );

      ctx.postMessage({
        type: 'quantized',
        quantizedData
      } satisfies WorkerQuantizedMessage, [quantizedData.buffer as ArrayBuffer]);
    } catch (error) {
      ctx.postMessage({
        type: 'error',
        error: error instanceof Error ? error.message : 'Unknown error'
      } satisfies WorkerErrorMessage);
    }
  }
};
