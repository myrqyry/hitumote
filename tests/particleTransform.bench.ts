import { bench, describe } from 'vitest';
import * as THREE from 'three';
import { writeParticleTransform } from '../components/hooks/instancedMeshUtils';

for (const n of [400, 4000, 16000]) {
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial(), n);
  const dummy = new THREE.Object3D();
  const array = mesh.instanceMatrix.array as Float32Array;
  const xs = Float32Array.from({length:n}, (_, i) => i % 320 - 160.5);
  const ys = Float32Array.from({length:n}, (_, i) => Math.floor(i / 320) - 89.5);
  const scales = Float64Array.from({length:n}, (_, i) => (i % 10 + 1) / 10);
  describe(`${n} pixel transforms`, () => {
    bench('Three composition + copy', () => {
      for (let i = 0; i < n; i++) {
        dummy.position.set(xs[i], ys[i], 0);
        dummy.scale.set(scales[i], scales[i], 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
    }, {time:350,warmupTime:150});
    bench('direct production matrix writer', () => {
      for (let i = 0; i < n; i++) writeParticleTransform(array, i, xs[i], ys[i], scales[i]);
    }, {time:350,warmupTime:150});
  });
}
