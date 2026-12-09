import {
  AdditiveBlending,
  MeshBasicNodeMaterial,
  NormalBlending,
} from 'three/webgpu';
import {
  abs,
  attribute,
  float,
  floor,
  length,
  max,
  positionGeometry,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';

export type PointParticleStyle = 'trail' | 'additive' | 'soft';

const INSTANCE_ALPHA = 'instanceAlpha';
export const POINT_POSITION_ATTRIBUTE = 'pointPosition';
export const POINT_COLOR_ATTRIBUTE = 'pointColor';
export const POINT_ALPHA_ATTRIBUTE = 'pointAlpha';
export const POINT_SIZE_ATTRIBUTE = 'pointSize';
export const POINT_ALPHA_STEPS = 4;
export const POINT_EDGE_TUNING = {
  trail: [0.49, 0.5],
  additive: [0.499, 0.5],
  soft: [0.12, 0.5],
} as const;

const POINT_PIXEL_TO_WORLD_SCALE = 'pointPixelToWorldScale';

export function computeOrthographicPixelToWorldScale(
  frustumHeight: number,
  drawingBufferHeight: number,
) {
  if (frustumHeight <= 0 || drawingBufferHeight <= 0) return 1;
  return frustumHeight / drawingBufferHeight;
}

export function setPointMaterialPixelToWorldScale(
  material: MeshBasicNodeMaterial,
  scale: number,
) {
  const scaleNode = material.userData[POINT_PIXEL_TO_WORLD_SCALE] as { value: number } | undefined;
  if (scaleNode) scaleNode.value = scale;
}

export function createEmoteParticleMaterial() {
  const alpha = float(attribute(INSTANCE_ALPHA, 'float'));
  const material = new MeshBasicNodeMaterial();

  material.opacityNode = smoothstep(float(0), float(0.12), alpha);
  material.alphaTestNode = float(0.01);
  material.transparent = true;
  material.depthWrite = false;
  material.toneMapped = false;

  return material;
}

export function createPointParticleMaterial(style: PointParticleStyle) {
  const pointPosition = vec3(attribute(POINT_POSITION_ATTRIBUTE, 'vec3'));
  const pointColor = vec3(attribute(POINT_COLOR_ATTRIBUTE, 'vec3'));
  const pointAlpha = float(attribute(POINT_ALPHA_ATTRIBUTE, 'float'));
  const pointSize = float(attribute(POINT_SIZE_ATTRIBUTE, 'float'));
  const pointPixelToWorldScale = uniform(1);

  const distanceFromCenter = style === 'additive'
    ? max(abs(uv().x.sub(0.5)), abs(uv().y.sub(0.5)))
    : length(uv().sub(vec2(0.5)));
  const steppedAlpha = floor(pointAlpha.mul(POINT_ALPHA_STEPS).add(0.5)).div(POINT_ALPHA_STEPS);
  const [edgeStart, edgeEnd] = POINT_EDGE_TUNING[style];
  const edgeAlpha = steppedAlpha.mul(
    float(1).sub(smoothstep(float(edgeStart), float(edgeEnd), distanceFromCenter))
  );

  const material = new MeshBasicNodeMaterial();
  material.positionNode = positionGeometry
    .mul(pointSize.mul(pointPixelToWorldScale))
    .add(pointPosition);
  material.userData[POINT_PIXEL_TO_WORLD_SCALE] = pointPixelToWorldScale;
  material.colorNode = style === 'trail' ? pointColor : pointColor.mul(edgeAlpha);
  material.opacityNode = edgeAlpha;
  material.alphaTestNode = float(0.01);
  material.transparent = true;
  material.depthWrite = false;
  material.toneMapped = false;
  material.blending = style === 'trail' ? NormalBlending : AdditiveBlending;

  return material;
}
