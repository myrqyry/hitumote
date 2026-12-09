import { describe, expect, it } from 'vitest';
import { resolveRendererBackend } from '../components/r3fRendererSupport';

describe('resolveRendererBackend', () => {
  it('keeps WebGL when WebGPU is disabled in settings', () => {
    expect(resolveRendererBackend(false, true)).toEqual({
      useWebGPU: false,
      rendererBackend: 'webgl',
    });
  });

  it('keeps WebGL when the browser does not expose WebGPU', () => {
    expect(resolveRendererBackend(true, false)).toEqual({
      useWebGPU: false,
      rendererBackend: 'webgl',
    });
  });

  it('uses WebGPU when requested and available', () => {
    expect(resolveRendererBackend(true, true)).toEqual({
      useWebGPU: true,
      rendererBackend: 'webgpu',
    });
  });
});
