import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { clearIdleParticleDrawCounts, createParticleRendererBuffers, renderParticleFrame, type ParticleRendererRefs } from '../components/hooks/useParticleRenderer';
import { ParticleSystem } from '../utils/physicsEngine';
import { DEFAULT_SETTINGS } from '../constants';
import { createFixedStepAccumulator } from '../utils/fixedStep';

describe('idle particle renderer cleanup', () => {
  it('clears lingering trail, effect, and glow draw counts when simulation empties', () => {
    const square = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial(), 8);
    const circle = new THREE.InstancedMesh(new THREE.CircleGeometry(), new THREE.MeshBasicMaterial(), 8);
    const trail = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial());
    const effect = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial());
    const glow = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial(), 8);
    trail.geometry.setDrawRange(0, 9);
    effect.geometry.setDrawRange(0, 12);
    glow.count = 6;
    clearIdleParticleDrawCounts(square, circle, trail, effect, glow);
    expect(square.count).toBe(0);
    expect(circle.count).toBe(0);
    expect(trail.geometry.drawRange.count).toBe(0);
    expect(effect.geometry.drawRange.count).toBe(0);
    expect(glow.count).toBe(0);
    expect([square,circle,trail,effect,glow].every(object=>!object.visible)).toBe(true);
  });
});

describe('imperative particle frame runtime', () => {
  it('uploads real particle alpha and position into shared buffers, then clears all draw layers', () => {
    const system = new ParticleSystem(8);
    system.disableWorker();
    const settings = { ...DEFAULT_SETTINGS, assemblyStyle: 'instant' as const, sustainDuration: 10000, ambientEmissionLevel: 'off' as const };
    const buffers = createParticleRendererBuffers(8);
    const square = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial(), 8);
    const circle = new THREE.InstancedMesh(new THREE.CircleGeometry(), new THREE.MeshBasicMaterial(), 8);
    square.geometry.setAttribute('instanceAlpha', new THREE.InstancedBufferAttribute(buffers.squareAlphas, 1));
    circle.geometry.setAttribute('instanceAlpha', new THREE.InstancedBufferAttribute(buffers.circleAlphas, 1));
    const point = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial());
    const attrs = {pos: new THREE.BufferAttribute(buffers.trailPositions,3),color: new THREE.BufferAttribute(buffers.trailColors,3),alpha: new THREE.BufferAttribute(buffers.trailAlphas,1),size: new THREE.BufferAttribute(buffers.trailSizes,1)};
    const refs: ParticleRendererRefs = {
      squareMeshRef: { current: square }, circleMeshRef: { current: circle },
      trailPointsRef: { current: point }, effectPointsRef: { current: null }, glowPointsRef: { current: null },
      trailAttrsRef: { current: attrs }, effectAttrsRef: { current: null }, glowAttrsRef: { current: null },
      effectColorCacheRef: { current: new Map() },
    };
    const config = {
      settingsRef: { current: settings }, requestSizeRef: { current: { width: 100, height: 100 } },
      systemRef: { current: system }, animationControllerRef: { current: null },
      activeClustersRef: { current: new Map() }, pendingMaxParticlesRef: { current: null },
      initializeSystem: () => { throw new Error('unexpected runtime replacement'); }, maxParticles: 8,
    };
    const scratch = { current: new Map() };
    const expired = { current: [] as string[] };
    const warned = { current: false };
    const fixedStep = { current: createFixedStepAccumulator() };
    try {
      const compose = vi.spyOn(square, 'setMatrixAt');
      const composeCircle = vi.spyOn(circle, 'setMatrixAt');
      system.spawn(20, 30, 20, 30, '#ffffff', 1, 'sand', 'default', 'square', settings);
      renderParticleFrame(refs, buffers, config, scratch, expired, warned, fixedStep, 0.016);
      expect(square.count).toBe(1);
      expect(circle.count).toBe(0);
      expect(buffers.squareAlphas[0]).toBe(1);
      expect(square.instanceMatrix.updateRanges).toEqual([{start:0,count:16}]);
      expect(square.instanceColor?.updateRanges).toEqual([{start:0,count:3}]);
      expect((square.geometry.getAttribute('instanceAlpha') as THREE.BufferAttribute).updateRanges).toEqual([{start:0,count:1}]);
      expect(circle.instanceMatrix.version).toBe(0);
      expect(square.visible).toBe(true);
      expect(circle.visible).toBe(false);
      expect(point.visible).toBe(false);
      expect(attrs.pos.version).toBe(0);
      expect(attrs.alpha.version).toBe(0);
      const versions = [square.instanceMatrix.version, square.instanceColor!.version, (square.geometry.getAttribute('instanceAlpha') as THREE.BufferAttribute).version];
      renderParticleFrame(refs,buffers,config,scratch,expired,warned,fixedStep,0.016);
      expect([square.instanceMatrix.version,square.instanceColor!.version,(square.geometry.getAttribute('instanceAlpha') as THREE.BufferAttribute).version]).toEqual(versions);
      const p=system.particles[system.activeIndices[0]];
      p.color='#00ff00';
      renderParticleFrame(refs,buffers,config,scratch,expired,warned,fixedStep,0.016);
      expect(square.instanceMatrix.version).toBe(versions[0]);
      expect(square.instanceColor!.version).toBe(versions[1]+1);
      expect(Array.from(square.instanceColor!.array.slice(0,3))).toEqual([0,1,0]);
      const matrix = new THREE.Matrix4();
      square.getMatrixAt(0, matrix);
      expect(matrix.elements[12]).toBeCloseTo(-29.5);
      expect(matrix.elements[13]).toBeCloseTo(19.5);
      system.clearActiveParticles();
      point.geometry.setDrawRange(0, 6);
      renderParticleFrame(refs, buffers, config, scratch, expired, warned, fixedStep, 0.016);
      expect(square.count).toBe(0);
      expect(point.geometry.drawRange.count).toBe(0);
      const id=system.spawn(40,40,40,40,'#ff0000',1,'sand','default','circle',settings);
      const particle=system.particles[id];
      particle.state='sustain';particle.timer=10000;
      particle.trail=[{x:39,y:40}];particle.trailHead=0;
      renderParticleFrame(refs,buffers,config,scratch,expired,warned,fixedStep,0.016);
      expect(circle.count).toBe(1);
      expect(circle.visible).toBe(true);
      expect(square.visible).toBe(false);
      expect(point.geometry.drawRange.count).toBe(1);
      expect(point.visible).toBe(true);
      expect(attrs.pos.updateRanges).toEqual([{start:0,count:3}]);
      expect(attrs.alpha.updateRanges).toEqual([{start:0,count:1}]);
      expect(compose).not.toHaveBeenCalled();
      expect(composeCircle).not.toHaveBeenCalled();
      circle.getMatrixAt(0, matrix);
      expect(matrix.elements[12]).toBeCloseTo(-9.5);
      expect(matrix.elements[13]).toBeCloseTo(9.5);
      expect(Array.from(circle.instanceColor!.array.slice(0,3))).toEqual([1,0,0]);
      expect(buffers.circleAlphas[0]).toBe(1);
    } finally {
      system.dispose();
      for (const mesh of [square, circle, point]) { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); }
    }
  });
});
