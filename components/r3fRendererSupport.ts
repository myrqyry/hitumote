import { NoToneMapping } from 'three';

export interface RendererBackendState {
  useWebGPU: boolean;
  rendererBackend: 'webgpu' | 'webgl';
}

export function resolveRendererBackend(preferWebGPU: boolean, hasWebGPU: boolean): RendererBackendState {
  if (!preferWebGPU || !hasWebGPU) {
    return {
      useWebGPU: false,
      rendererBackend: 'webgl',
    };
  }

  return {
    useWebGPU: true,
    rendererBackend: 'webgpu',
  };
}

export function configureWebGPUColorPipeline(renderer: { toneMapping: number }) {
  renderer.toneMapping = NoToneMapping;
}
