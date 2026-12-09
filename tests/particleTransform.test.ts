import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { writeParticleTransform } from '../components/hooks/instancedMeshUtils';

describe('direct pixel transform', () => {
  it('matches Three composition at all 16 matrix components across seeded transforms', () => {
    const dummy = new THREE.Object3D();
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial(), 512);
    const direct = new Float32Array(512 * 16).fill(42);
    let seed = 817;
    const next = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    try {
      for (let i = 0; i < 512; i++) {
        const x = Math.floor(next() * 640) - 319.5;
        const y = Math.floor(next() * 360) - 179.5;
        const scale = i % 8 === 0 ? 0 : i % 8 === 1 ? 1 : next() * 2;
        dummy.position.set(x, y, 0);
        dummy.scale.set(scale, scale, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        writeParticleTransform(direct, i, x, y, scale);
      }
      expect(direct).toEqual(mesh.instanceMatrix.array);
      // Reuse a previously populated slot without inheriting a stale component.
      writeParticleTransform(direct, 17, -5.5, 10.5, 0.375);
      dummy.position.set(-5.5, 10.5, 0);
      dummy.scale.set(0.375, 0.375, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(17, dummy.matrix);
      expect(direct).toEqual(mesh.instanceMatrix.array);
    } finally {
      mesh.dispose(); mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose();
    }
  });
});
