import { describe, expect, it } from 'vitest';
import { AdditiveBlending } from 'three';
import {
  createPointParticleMaterial,
  POINT_ALPHA_STEPS,
  POINT_EDGE_TUNING,
} from '../components/r3f/particleNodeMaterials';
import {
  createWebGLEmoteParticleMaterial,
  createWebGLPointParticleMaterial,
} from '../components/r3f/particleWebGLMaterials';

describe('R3F particle alpha materials', () => {
  it('attenuates additive RGB output with alpha on node materials', () => {
    const material = createPointParticleMaterial('additive');

    expect(material.blending).toBe(AdditiveBlending);
    expect(material.colorNode).not.toBeNull();
    expect(material.opacityNode).not.toBeNull();
  });

  it('discards nearly transparent point fragments', () => {
    const trail = createPointParticleMaterial('trail');
    const glow = createPointParticleMaterial('soft');

    expect(trail.alphaTestNode).not.toBeNull();
    expect(glow.alphaTestNode).not.toBeNull();
  });

  it('retains the stepped-alpha and soft-edge tuning from the GLSL renderer', () => {
    expect(POINT_ALPHA_STEPS).toBe(4);
    expect(POINT_EDGE_TUNING.soft).toEqual([0.12, 0.5]);
    expect(POINT_EDGE_TUNING.additive).toEqual([0.499, 0.5]);
  });

  it('keeps real ShaderMaterial sources for the classic WebGL fallback', () => {
    const emote = createWebGLEmoteParticleMaterial();
    const additive = createWebGLPointParticleMaterial('additive');

    expect(emote.isShaderMaterial).toBe(true);
    expect(emote.vertexShader).toContain('instanceMatrix');
    expect(emote.fragmentShader).toContain('smoothstep');
    expect(additive.isShaderMaterial).toBe(true);
    expect(additive.vertexShader).toContain('gl_PointSize');
    expect(additive.fragmentShader).toContain('steppedAlpha');
    expect(additive.fragmentShader).not.toContain('smoothstep(0.38, 0.5, dist)');
  });
});
