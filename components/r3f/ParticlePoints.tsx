import React, { useCallback, useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { ParticleRendererRefs, ParticleRendererBuffers } from '../hooks/useParticleRenderer';
import {
  computeOrthographicPixelToWorldScale,
  createPointParticleMaterial,
  setPointMaterialPixelToWorldScale,
  POINT_ALPHA_ATTRIBUTE,
  POINT_COLOR_ATTRIBUTE,
  POINT_POSITION_ATTRIBUTE,
  POINT_SIZE_ATTRIBUTE,
} from './particleNodeMaterials';
import { createWebGLPointParticleMaterial } from './particleWebGLMaterials';

const POINT_GEOMETRY_ARGS: readonly [number, number] = [1, 1];

type Props = {
  refs: ParticleRendererRefs;
  buffers: ParticleRendererBuffers;
  isWebGPURenderer: boolean;
};

function setIdentityInstanceMatrices(mesh: THREE.InstancedMesh, count: number) {
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < count; i++) mesh.setMatrixAt(i, matrix);
  mesh.instanceMatrix.needsUpdate = true;
}

function initWebGPUPointGeometry(
  mesh: THREE.InstancedMesh | null,
  positions: Float32Array,
  colors: Float32Array,
  alphas: Float32Array,
  sizes: Float32Array
) {
  if (!mesh) return null;

  const pos = new THREE.InstancedBufferAttribute(positions, 3);
  const color = new THREE.InstancedBufferAttribute(colors, 3);
  const alpha = new THREE.InstancedBufferAttribute(alphas, 1);
  const size = new THREE.InstancedBufferAttribute(sizes, 1);

  for (const attribute of [pos, color, alpha, size]) {
    attribute.setUsage(THREE.DynamicDrawUsage);
  }

  mesh.geometry.setAttribute(POINT_POSITION_ATTRIBUTE, pos);
  mesh.geometry.setAttribute(POINT_COLOR_ATTRIBUTE, color);
  mesh.geometry.setAttribute(POINT_ALPHA_ATTRIBUTE, alpha);
  mesh.geometry.setAttribute(POINT_SIZE_ATTRIBUTE, size);
  mesh.count = 0;
  mesh.visible = false;
  setIdentityInstanceMatrices(mesh, alphas.length);

  return { pos, color, alpha, size };
}

function initWebGLPointGeometry(
  points: THREE.Points | null,
  positions: Float32Array,
  colors: Float32Array,
  alphas: Float32Array,
  sizes: Float32Array
) {
  if (!points) return null;

  const pos = new THREE.BufferAttribute(positions, 3);
  const color = new THREE.BufferAttribute(colors, 3);
  const alpha = new THREE.BufferAttribute(alphas, 1);
  const size = new THREE.BufferAttribute(sizes, 1);

  for (const attribute of [pos, color, alpha, size]) {
    attribute.setUsage(THREE.DynamicDrawUsage);
  }

  points.geometry.setAttribute('position', pos);
  points.geometry.setAttribute('color', color);
  points.geometry.setAttribute('alpha', alpha);
  points.geometry.setAttribute('size', size);
  points.geometry.setDrawRange(0, 0);
  points.visible = false;

  return { pos, color, alpha, size };
}

function WebGPUPointMeshes({ refs, buffers }: Omit<Props, 'isWebGPURenderer'>) {
  const { trailPointsRef, effectPointsRef, glowPointsRef, trailAttrsRef, effectAttrsRef, glowAttrsRef } = refs;
  const {
    trailPositions, trailColors, trailAlphas, trailSizes,
    effectPositions, effectColors, effectAlphas, effectSizes,
    glowPositions, glowColors, glowAlphas, glowSizes,
  } = buffers;

  const trailMaterial = useMemo(() => createPointParticleMaterial('trail'), []);
  const effectMaterial = useMemo(() => createPointParticleMaterial('additive'), []);
  const glowMaterial = useMemo(() => createPointParticleMaterial('soft'), []);
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const drawingBufferSize = useMemo(() => new THREE.Vector2(), []);

  const syncPixelScale = useCallback(() => {
    const orthographicCamera = camera as THREE.OrthographicCamera;
    if (!orthographicCamera.isOrthographicCamera) return;

    gl.getDrawingBufferSize(drawingBufferSize);
    const frustumHeight = (orthographicCamera.top - orthographicCamera.bottom) / orthographicCamera.zoom;
    const pixelToWorldScale = computeOrthographicPixelToWorldScale(
      frustumHeight,
      drawingBufferSize.y,
    );

    setPointMaterialPixelToWorldScale(trailMaterial, pixelToWorldScale);
    setPointMaterialPixelToWorldScale(effectMaterial, pixelToWorldScale);
    setPointMaterialPixelToWorldScale(glowMaterial, pixelToWorldScale);
  }, [camera, drawingBufferSize, effectMaterial, gl, glowMaterial, trailMaterial]);

  useEffect(() => {
    syncPixelScale();
  }, [syncPixelScale]);

  useFrame(() => {
    syncPixelScale();
  });

  useEffect(() => () => {
    trailMaterial.dispose();
    effectMaterial.dispose();
    glowMaterial.dispose();
  }, [trailMaterial, effectMaterial, glowMaterial]);

  const trailCallback = useCallback((mesh: THREE.InstancedMesh | null) => {
    trailPointsRef.current = mesh;
    trailAttrsRef.current = initWebGPUPointGeometry(mesh, trailPositions, trailColors, trailAlphas, trailSizes);
  }, [trailPointsRef, trailAttrsRef, trailPositions, trailColors, trailAlphas, trailSizes]);

  const effectCallback = useCallback((mesh: THREE.InstancedMesh | null) => {
    effectPointsRef.current = mesh;
    effectAttrsRef.current = initWebGPUPointGeometry(mesh, effectPositions, effectColors, effectAlphas, effectSizes);
  }, [effectPointsRef, effectAttrsRef, effectPositions, effectColors, effectAlphas, effectSizes]);

  const glowCallback = useCallback((mesh: THREE.InstancedMesh | null) => {
    glowPointsRef.current = mesh;
    glowAttrsRef.current = initWebGPUPointGeometry(mesh, glowPositions, glowColors, glowAlphas, glowSizes);
  }, [glowPointsRef, glowAttrsRef, glowPositions, glowColors, glowAlphas, glowSizes]);

  return (
    <>
      <instancedMesh ref={trailCallback} args={[undefined, undefined, trailAlphas.length]} frustumCulled={false} renderOrder={1}>
        <planeGeometry args={POINT_GEOMETRY_ARGS} />
        <primitive object={trailMaterial} attach="material" />
      </instancedMesh>
      <instancedMesh ref={effectCallback} args={[undefined, undefined, effectAlphas.length]} frustumCulled={false} renderOrder={2}>
        <planeGeometry args={POINT_GEOMETRY_ARGS} />
        <primitive object={effectMaterial} attach="material" />
      </instancedMesh>
      <instancedMesh ref={glowCallback} args={[undefined, undefined, glowAlphas.length]} frustumCulled={false} renderOrder={3}>
        <planeGeometry args={POINT_GEOMETRY_ARGS} />
        <primitive object={glowMaterial} attach="material" />
      </instancedMesh>
    </>
  );
}

function WebGLPointMeshes({ refs, buffers }: Omit<Props, 'isWebGPURenderer'>) {
  const { trailPointsRef, effectPointsRef, glowPointsRef, trailAttrsRef, effectAttrsRef, glowAttrsRef } = refs;
  const {
    trailPositions, trailColors, trailAlphas, trailSizes,
    effectPositions, effectColors, effectAlphas, effectSizes,
    glowPositions, glowColors, glowAlphas, glowSizes,
  } = buffers;

  const trailMaterial = useMemo(() => createWebGLPointParticleMaterial('trail'), []);
  const effectMaterial = useMemo(() => createWebGLPointParticleMaterial('additive'), []);
  const glowMaterial = useMemo(() => createWebGLPointParticleMaterial('soft'), []);

  useEffect(() => () => {
    trailMaterial.dispose();
    effectMaterial.dispose();
    glowMaterial.dispose();
  }, [trailMaterial, effectMaterial, glowMaterial]);

  const trailCallback = useCallback((points: THREE.Points | null) => {
    trailPointsRef.current = points;
    trailAttrsRef.current = initWebGLPointGeometry(points, trailPositions, trailColors, trailAlphas, trailSizes);
  }, [trailPointsRef, trailAttrsRef, trailPositions, trailColors, trailAlphas, trailSizes]);

  const effectCallback = useCallback((points: THREE.Points | null) => {
    effectPointsRef.current = points;
    effectAttrsRef.current = initWebGLPointGeometry(points, effectPositions, effectColors, effectAlphas, effectSizes);
  }, [effectPointsRef, effectAttrsRef, effectPositions, effectColors, effectAlphas, effectSizes]);

  const glowCallback = useCallback((points: THREE.Points | null) => {
    glowPointsRef.current = points;
    glowAttrsRef.current = initWebGLPointGeometry(points, glowPositions, glowColors, glowAlphas, glowSizes);
  }, [glowPointsRef, glowAttrsRef, glowPositions, glowColors, glowAlphas, glowSizes]);

  return (
    <>
      <points ref={trailCallback} frustumCulled={false} renderOrder={1}>
        <bufferGeometry />
        <primitive object={trailMaterial} attach="material" />
      </points>
      <points ref={effectCallback} frustumCulled={false} renderOrder={2}>
        <bufferGeometry />
        <primitive object={effectMaterial} attach="material" />
      </points>
      <points ref={glowCallback} frustumCulled={false} renderOrder={3}>
        <bufferGeometry />
        <primitive object={glowMaterial} attach="material" />
      </points>
    </>
  );
}

export const ParticlePoints = React.memo(function ParticlePoints({ refs, buffers, isWebGPURenderer }: Props) {
  return isWebGPURenderer
    ? <WebGPUPointMeshes refs={refs} buffers={buffers} />
    : <WebGLPointMeshes refs={refs} buffers={buffers} />;
});
