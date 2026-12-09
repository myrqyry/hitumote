import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { syncInstancedMeshState, markAttributesDirty } from '../components/hooks/instancedMeshUtils';

describe('live-prefix attribute uploads', () => {
  it('marks only populated scalar components even when count is unchanged', () => {
    const instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(160),16);
    const instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(30),3);
    const instanceAlpha = new THREE.InstancedBufferAttribute(new Float32Array(10),1);
    const mesh = { count: 4, visible: true, instanceMatrix, instanceColor };
    syncInstancedMeshState(mesh, 4, [instanceAlpha]);
    expect(mesh.count).toBe(4);
    expect(instanceMatrix.updateRanges).toEqual([{start:0,count:64}]);
    expect(instanceColor.updateRanges).toEqual([{start:0,count:12}]);
    expect(instanceAlpha.updateRanges).toEqual([{start:0,count:4}]);
    expect(instanceMatrix.version).toBe(1);
    syncInstancedMeshState(mesh, 2, [instanceAlpha]);
    expect(instanceMatrix.updateRanges).toEqual([{start:0,count:32}]);
    expect(instanceMatrix.version).toBe(2);
    syncInstancedMeshState(mesh, 0, [instanceAlpha]);
    expect(mesh.count).toBe(0);
    expect(mesh.visible).toBe(false);
    expect(instanceMatrix.version).toBe(2);
    expect(instanceColor.version).toBe(2);
    expect(instanceAlpha.version).toBe(2);
    syncInstancedMeshState(mesh, 7, [instanceAlpha]);
    expect(instanceMatrix.updateRanges).toEqual([{start:0,count:112}]);
    expect(mesh.visible).toBe(true);
    expect(instanceMatrix.version).toBe(3);
  });

  it('uploads only active point ranges and bounds them to allocated storage',()=>{
    const pos=new THREE.BufferAttribute(new Float32Array(30),3);
    const alpha=new THREE.BufferAttribute(new Float32Array(10),1);
    markAttributesDirty(3,pos,alpha);
    expect(pos.updateRanges).toEqual([{start:0,count:9}]);
    expect(alpha.updateRanges).toEqual([{start:0,count:3}]);
    markAttributesDirty(0,pos,alpha);
    expect(pos.version).toBe(1);
    markAttributesDirty(20,pos,alpha);
    expect(pos.updateRanges).toEqual([{start:0,count:30}]);
    expect(alpha.updateRanges).toEqual([{start:0,count:10}]);
    expect(pos.version).toBe(2);
  });
});
