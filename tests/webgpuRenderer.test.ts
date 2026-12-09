import { describe, expect, it, vi } from 'vitest';
import { AdditiveBlending, ACESFilmicToneMapping, NoToneMapping, OrthographicCamera, Scene } from 'three';
import {
  configureWebGPUColorPipeline,
  resolveRendererBackend,
} from '../components/r3fRendererSupport';
import {
  computeOrthographicPixelToWorldScale,
  createEmoteParticleMaterial,
  createPointParticleMaterial,
} from '../components/r3f/particleNodeMaterials';
import {
  computeBloomCompositeAlpha,
  PostProcessing,
  createWebGPUBloomGraph,
} from '../components/r3f/PostProcessing';

describe('WebGPU renderer path', () => {
  it.each([true, false])('skips all postprocessing when bloom is off (WebGPU: %s)', (isWebGPURenderer) => {
    expect(PostProcessing({ isWebGPURenderer, bloomIntensity: 0 })).toBeNull();
    expect(PostProcessing({ isWebGPURenderer, bloomIntensity: 0.3 })).not.toBeNull();
  });

  it('selects WebGPU when requested and the browser exposes it', () => {
    expect(resolveRendererBackend(true, true)).toEqual({
      useWebGPU: true,
      rendererBackend: 'webgpu',
    });
  });

  it('uses node materials for instanced emote particles', () => {
    const material = createEmoteParticleMaterial();

    expect(material.isNodeMaterial).toBe(true);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.toneMapped).toBe(false);
    expect(material.opacityNode).not.toBeNull();
    expect(material.alphaTestNode).not.toBeNull();
  });

  it('uses node-material instanced quads for trails, effects, and glow', () => {
    const trail = createPointParticleMaterial('trail');
    const effect = createPointParticleMaterial('additive');
    const glow = createPointParticleMaterial('soft');

    for (const material of [trail, effect, glow]) {
      expect(material.isNodeMaterial).toBe(true);
      expect(material.positionNode).not.toBeNull();
      expect(material.colorNode).not.toBeNull();
      expect(material.opacityNode).not.toBeNull();
      expect(material.alphaTestNode).not.toBeNull();
      expect(material.transparent).toBe(true);
      expect(material.depthWrite).toBe(false);
    }

    expect(effect.blending).toBe(AdditiveBlending);
    expect(glow.blending).toBe(AdditiveBlending);
  });

  it('keeps empty transparent pixels transparent when compositing bloom', () => {
    expect(computeBloomCompositeAlpha(0, [0, 0, 0])).toBe(0);
    expect(computeBloomCompositeAlpha(0.4, [0, 0, 0])).toBe(0.4);
    expect(computeBloomCompositeAlpha(0, [0.2, 0.6, 0.3])).toBe(0.6);
  });

  it('converts screen-pixel point sizes to orthographic world units', () => {
    expect(computeOrthographicPixelToWorldScale(160, 640)).toBeCloseTo(0.25);
    expect(computeOrthographicPixelToWorldScale(160, 320)).toBeCloseTo(0.5);
  });

  it('disables tone mapping for the WebGPU output pipeline', () => {
    const renderer = { toneMapping: ACESFilmicToneMapping };
    configureWebGPUColorPipeline(renderer);

    expect(renderer.toneMapping).toBe(NoToneMapping);
  });

  it('builds native TSL bloom with transparency-preserving alpha', () => {
    const scene = new Scene();
    const camera = new OrthographicCamera();
    const graph = createWebGPUBloomGraph(scene, camera, 0.3);

    expect(graph.bloomPass.strength.value).toBe(0.3);
    expect(graph.bloomPass.threshold.value).toBe(0.6);
    expect(graph.bloomPass.smoothWidth.value).toBe(0.025);
    expect(graph.outputAlphaNode).toBeDefined();
    expect(graph.outputNode).toBeDefined();
  });

  it('releases the owned scene render target as well as the bloom pass', () => {
    const graph = createWebGPUBloomGraph(new Scene(), new OrthographicCamera(), 0.3);
    const releaseScene = vi.spyOn(graph.scenePass.renderTarget, 'dispose');
    const releaseBloom = vi.spyOn(graph.bloomPass, 'dispose');
    graph.dispose();
    expect(releaseScene).toHaveBeenCalledTimes(1);
    expect(releaseBloom).toHaveBeenCalledTimes(1);
  });

});
