import React, { useCallback, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { ParticleRendererRefs, ParticleRendererBuffers } from '../hooks/useParticleRenderer';
import { createEmoteParticleMaterial } from './particleNodeMaterials';
import { createWebGLEmoteParticleMaterial } from './particleWebGLMaterials';

const PLANE_GEOMETRY_ARGS: readonly [number, number] = [1, 1];
const CIRCLE_GEOMETRY_ARGS: readonly [number, number] = [0.5, 16];

type Props = {
  refs: ParticleRendererRefs;
  buffers: ParticleRendererBuffers;
  maxParticles: number;
  isWebGPURenderer: boolean;
};

export const InstancedParticles = React.memo(function InstancedParticles({ refs, buffers, maxParticles, isWebGPURenderer }: Props) {
  const { squareMeshRef, circleMeshRef } = refs;
  const { squareAlphas, circleAlphas } = buffers;

  const squareArgs = useMemo(
    () => [undefined, undefined, maxParticles] as [undefined, undefined, number],
    [maxParticles]
  );
  const circleArgs = useMemo(
    () => [undefined, undefined, maxParticles] as [undefined, undefined, number],
    [maxParticles]
  );
  const squareMaterial = useMemo(
    () => isWebGPURenderer ? createEmoteParticleMaterial() : createWebGLEmoteParticleMaterial(),
    [isWebGPURenderer]
  );
  const circleMaterial = useMemo(
    () => isWebGPURenderer ? createEmoteParticleMaterial() : createWebGLEmoteParticleMaterial(),
    [isWebGPURenderer]
  );

  useEffect(() => {
    return () => {
      squareMaterial.dispose();
      circleMaterial.dispose();
    };
  }, [squareMaterial, circleMaterial]);

  const squareMeshCallback = useCallback(
    (mesh: THREE.InstancedMesh | null) => {
      squareMeshRef.current = mesh;
      if (!mesh) return;
      mesh.count = 0;
      mesh.visible = false;

      // Version-driven updates: DynamicDrawUsage forces unconditional uploads
      // in Three's common renderer, even when the prefix is unchanged.
      mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      const colorAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxParticles * 3), 3);
      colorAttr.setUsage(THREE.StaticDrawUsage);
      mesh.instanceColor = colorAttr;

      const attr = new THREE.InstancedBufferAttribute(squareAlphas, 1);
      attr.setUsage(THREE.StaticDrawUsage);
      mesh.geometry.setAttribute('instanceAlpha', attr);
    },
    [squareAlphas, maxParticles, squareMeshRef]
  );

  const circleMeshCallback = useCallback(
    (mesh: THREE.InstancedMesh | null) => {
      circleMeshRef.current = mesh;
      if (!mesh) return;
      mesh.count = 0;
      mesh.visible = false;

      // Version-driven updates: DynamicDrawUsage forces unconditional uploads
      // in Three's common renderer, even when the prefix is unchanged.
      mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      const colorAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxParticles * 3), 3);
      colorAttr.setUsage(THREE.StaticDrawUsage);
      mesh.instanceColor = colorAttr;

      const attr = new THREE.InstancedBufferAttribute(circleAlphas, 1);
      attr.setUsage(THREE.StaticDrawUsage);
      mesh.geometry.setAttribute('instanceAlpha', attr);
    },
    [circleAlphas, maxParticles, circleMeshRef]
  );

  return (
    <>
      <instancedMesh ref={squareMeshCallback} args={squareArgs} frustumCulled={false} renderOrder={0}>
        <planeGeometry args={PLANE_GEOMETRY_ARGS} />
        <primitive object={squareMaterial} attach="material" />
      </instancedMesh>

      <instancedMesh ref={circleMeshCallback} args={circleArgs} frustumCulled={false} renderOrder={0}>
        <circleGeometry args={CIRCLE_GEOMETRY_ARGS} />
        <primitive object={circleMaterial} attach="material" />
      </instancedMesh>
    </>
  );
});
