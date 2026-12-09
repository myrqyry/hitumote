import { afterEach, describe, expect, it, vi } from 'vitest';
import { quantizeImageData } from '../utils/imageProcessing';

class FakeWorker extends EventTarget {
  static instances: FakeWorker[] = [];
  static failNext = false;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  terminate = vi.fn();
  transfers: Transferable[][] = [];
  constructor() {
    super();
    FakeWorker.instances.push(this);
  }
  postMessage(message: {type: string; imageData?: Uint8ClampedArray}, transfer: Transferable[] = []) {
    this.transfers.push(transfer);
    const response = message.type === 'ping' ? { type: 'ready' }
      : FakeWorker.failNext ? { type: 'error', error: 'test failure' }
      : { type: 'quantized', quantizedData: new Uint8ClampedArray(message.imageData!) };
    FakeWorker.failNext = false;
    queueMicrotask(() => {
      const event = new MessageEvent('message', { data: response });
      this.dispatchEvent(event);
      this.onmessage?.(event);
    });
  }
}

class TestImageData {
  constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
}

describe('quantization worker reuse', () => {
  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    FakeWorker.instances = [];
    FakeWorker.failNext = false;
  });

  function setup() {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal('Worker', FakeWorker);
    vi.stubGlobal('ImageData', TestImageData);
    return new ImageData(new Uint8ClampedArray([1, 2, 3, 255]), 1, 1);
  }

  it('reuses a worker across sequential frames and transfers an owned copy', async () => {
    const input = setup();
    expect((await quantizeImageData(input)).data).toEqual(input.data);
    expect((await quantizeImageData(input)).data).toEqual(input.data);
    expect(FakeWorker.instances).toHaveLength(1);
    const transfers = FakeWorker.instances[0].transfers.filter(t => t.length);
    expect(transfers).toHaveLength(2);
    expect(transfers[0][0]).not.toBe(input.data.buffer);
    expect(input.data).toEqual(new Uint8ClampedArray([1, 2, 3, 255]));
    expect(FakeWorker.instances[0].terminate).not.toHaveBeenCalled();
    vi.runOnlyPendingTimers();
    expect(FakeWorker.instances[0].terminate).toHaveBeenCalledTimes(1);
  });

  it('bounds concurrent jobs to three workers and returns each result', async () => {
    const input = setup();
    const results = await Promise.all(Array.from({ length: 8 }, () => quantizeImageData(input)));
    expect(results).toHaveLength(8);
    expect(results.every(r => r.data[3] === 255)).toBe(true);
    expect(FakeWorker.instances).toHaveLength(3);
  });

  it('retires a failed worker, quantizes on the main thread, and recovers for a subsequent frame', async () => {
    const input = setup();
    FakeWorker.failNext = true;
    const paletteColors = [{ r: 255, g: 0, b: 0, a: 255 }];
    const fallback = await quantizeImageData(input, { paletteColors, numColors: 1, ditheringMethod: 'none' });
    expect(fallback.data).toEqual(new Uint8ClampedArray([255, 0, 0, 255]));
    expect(input.data).toEqual(new Uint8ClampedArray([1, 2, 3, 255]));
    expect(FakeWorker.instances[0].terminate).toHaveBeenCalledTimes(1);
    await expect(quantizeImageData(input)).resolves.toMatchObject({ width: 1, height: 1 });
    expect(FakeWorker.instances).toHaveLength(2);
  });
});
