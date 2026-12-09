import * as THREE from 'three';

export type WebGLPointParticleStyle = 'trail' | 'additive' | 'soft';

export const INSTANCED_VERTEX_SHADER = `
  attribute float instanceAlpha;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = instanceColor;
    vAlpha = instanceAlpha;
    vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

export const INSTANCED_FRAGMENT_SHADER = `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    if (vAlpha < 0.01) discard;
    float crispAlpha = smoothstep(0.0, 0.12, vAlpha);
    gl_FragColor = vec4(vColor, crispAlpha);
  }
`;

export const POINTS_VERTEX_SHADER = `
  attribute vec3 color;
  attribute float alpha;
  attribute float size;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = color;
    vAlpha = alpha;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = size;
  }
`;

export const POINTS_FRAGMENT_SHADER = `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    if (vAlpha <= 0.01) discard;
    vec2 uv = gl_PointCoord - 0.5;
    float dist = length(uv);
    if (dist > 0.5) discard;
    float steppedAlpha = floor(vAlpha * 4.0 + 0.5) / 4.0;
    gl_FragColor = vec4(vColor, steppedAlpha);
  }
`;

// Effects are crisp squares on a finer grid, never shrinking round specks.
export const ADDITIVE_POINTS_FRAGMENT_SHADER = `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    if (vAlpha <= 0.01) discard;
    float steppedAlpha = floor(vAlpha * 4.0 + 0.5) / 4.0;
    gl_FragColor = vec4(vColor * steppedAlpha, steppedAlpha);
  }
`;

export const SOFT_POINTS_FRAGMENT_SHADER = `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    if (vAlpha <= 0.01) discard;
    vec2 uv = gl_PointCoord - 0.5;
    float dist = length(uv);
    if (dist > 0.5) discard;
    float soft = 1.0 - smoothstep(0.12, 0.5, dist);
    float steppedAlpha = floor(vAlpha * 4.0 + 0.5) / 4.0;
    gl_FragColor = vec4(vColor * (steppedAlpha * soft), steppedAlpha * soft);
  }
`;

export function createWebGLEmoteParticleMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: INSTANCED_VERTEX_SHADER,
    fragmentShader: INSTANCED_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
}

export function createWebGLPointParticleMaterial(style: WebGLPointParticleStyle) {
  const fragmentShader =
    style === 'additive'
      ? ADDITIVE_POINTS_FRAGMENT_SHADER
      : style === 'soft'
        ? SOFT_POINTS_FRAGMENT_SHADER
        : POINTS_FRAGMENT_SHADER;

  return new THREE.ShaderMaterial({
    vertexShader: POINTS_VERTEX_SHADER,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: style === 'trail' ? THREE.NormalBlending : THREE.AdditiveBlending,
    toneMapped: false,
  });
}
