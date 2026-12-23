import { MutableRefObject, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { AppSettings, Particle } from '../../types';
import { clamp01 } from '../../utils/mathUtils';
import { ParticleSystem } from '../../utils/physicsEngine';
import { AnimationController } from '../../utils/animationController';
import { parseColorToRgb } from '../../utils/materialDetection';
import { MATERIAL_REGISTRY } from '../../utils/materialRegistry';
import { createLogger } from '../../utils/logger';
import { advanceFixedStep, createFixedStepAccumulator, FIXED_STEP_MS, type FixedStepAccumulator } from '../../utils/fixedStep';
import {
  TRAIL_TUNING,
  DEFAULT_TRAIL_TUNING,
  EFFECT_TUNING,
  DEFAULT_EFFECT_TUNING,
  calculateEffectRender,
  quantizeEffectCoordinate,
  particleRenderCoordinate,
  applyMaterialPreset,
  calculateHeatGlow,
  calculateTrailRender,
  isClusterExpired,
} from '../../utils/renderingUtils';
import { ActiveCluster, ClusterPixelFrame } from './types';
import { resolveClusterPixelFrame } from './clusterPixelFrame';
import { markAttributesDirty, syncChangedParticleMesh, writeChangedParticle } from './instancedMeshUtils';

const log = createLogger('useParticleRenderer');

/** The idle fast path must clear *every* GPU layer, not just material meshes. */
export function clearIdleParticleDrawCounts(
  square: THREE.InstancedMesh | null,
  circle: THREE.InstancedMesh | null,
  trail: THREE.Points | THREE.InstancedMesh | null,
  effect: THREE.Points | THREE.InstancedMesh | null,
  glow: THREE.Points | THREE.InstancedMesh | null,
): void {
  if (square) { square.count = 0; square.visible = false; }
  if (circle) { circle.count = 0; circle.visible = false; }
  for (const object of [trail, effect, glow]) {
    if (!object) continue;
    object.visible = false;
    if (object instanceof THREE.InstancedMesh) object.count = 0;
    else object.geometry.setDrawRange(0, 0);
  }
}


// No module-level state — use a ref inside the hook for per-instance lifetime.

export const MAX_TRAIL_POINTS = 50000;
export const MAX_EFFECT_POINTS = 12000;
export const MAX_GLOW_POINTS = 16000;
export const EFFECT_COLOR_CACHE_MAX = 256;

function getRenderColorRgb(particle: Particle, renderColor: string) {
  if (particle.renderColorRgb?.source === renderColor) {
    return particle.renderColorRgb;
  }
  const rgb = parseColorToRgb(renderColor);
  particle.renderColorRgb = { source: renderColor, ...rgb };
  return particle.renderColorRgb;
}

export function getCachedEffectColor(
  cache: Map<string, { r: number; g: number; b: number }>,
  color: string
) {
  const cached = cache.get(color);
  if (cached) {
    cache.delete(color);
    cache.set(color, cached);
    return cached;
  }
  const rgb = parseColorToRgb(color);
  if (cache.size >= EFFECT_COLOR_CACHE_MAX) {
    const firstKey = cache.keys().next().value;
    if (firstKey !== undefined) {
      cache.delete(firstKey);
    }
  }
  cache.set(color, rgb);
  return rgb;
}

export type ParticleRendererRefs = {
  squareMeshRef: MutableRefObject<THREE.InstancedMesh | null>;
  circleMeshRef: MutableRefObject<THREE.InstancedMesh | null>;
  trailPointsRef: MutableRefObject<THREE.Points | THREE.InstancedMesh | null>;
  effectPointsRef: MutableRefObject<THREE.Points | THREE.InstancedMesh | null>;
  glowPointsRef: MutableRefObject<THREE.Points | THREE.InstancedMesh | null>;
  trailAttrsRef: MutableRefObject<{ pos: THREE.BufferAttribute; color: THREE.BufferAttribute; alpha: THREE.BufferAttribute; size: THREE.BufferAttribute } | null>;
  effectAttrsRef: MutableRefObject<{ pos: THREE.BufferAttribute; color: THREE.BufferAttribute; alpha: THREE.BufferAttribute; size: THREE.BufferAttribute } | null>;
  glowAttrsRef: MutableRefObject<{ pos: THREE.BufferAttribute; color: THREE.BufferAttribute; alpha: THREE.BufferAttribute; size: THREE.BufferAttribute } | null>;
  effectColorCacheRef: MutableRefObject<Map<string, { r: number; g: number; b: number }>>;
};

export type ParticleRendererBuffers = {
  squareAlphas: Float32Array;
  circleAlphas: Float32Array;
  trailPositions: Float32Array;
  trailColors: Float32Array;
  trailAlphas: Float32Array;
  trailSizes: Float32Array;
  effectPositions: Float32Array;
  effectColors: Float32Array;
  effectAlphas: Float32Array;
  effectSizes: Float32Array;
  glowPositions: Float32Array;
  glowColors: Float32Array;
  glowAlphas: Float32Array;
  glowSizes: Float32Array;
  tempColor: THREE.Color;
};

export type ParticleRendererConfig = {
  settingsRef: MutableRefObject<AppSettings>;
  requestSizeRef: MutableRefObject<{ width: number; height: number }>;
  systemRef: MutableRefObject<ParticleSystem | null>;
  animationControllerRef: MutableRefObject<AnimationController | null>;
  activeClustersRef: MutableRefObject<Map<string, ActiveCluster>>;
  pendingMaxParticlesRef: MutableRefObject<number | null>;
  initializeSystem: (maxParticles: number) => void;
  maxParticles: number;
};

export function createParticleRendererBuffers(maxParticles: number): ParticleRendererBuffers {
  return {
    squareAlphas: new Float32Array(maxParticles),
    circleAlphas: new Float32Array(maxParticles),
    trailPositions: new Float32Array(MAX_TRAIL_POINTS * 3),
    trailColors: new Float32Array(MAX_TRAIL_POINTS * 3),
    trailAlphas: new Float32Array(MAX_TRAIL_POINTS),
    trailSizes: new Float32Array(MAX_TRAIL_POINTS),
    effectPositions: new Float32Array(MAX_EFFECT_POINTS * 3),
    effectColors: new Float32Array(MAX_EFFECT_POINTS * 3),
    effectAlphas: new Float32Array(MAX_EFFECT_POINTS),
    effectSizes: new Float32Array(MAX_EFFECT_POINTS),
    glowPositions: new Float32Array(MAX_GLOW_POINTS * 3),
    glowColors: new Float32Array(MAX_GLOW_POINTS * 3),
    glowAlphas: new Float32Array(MAX_GLOW_POINTS),
    glowSizes: new Float32Array(MAX_GLOW_POINTS),
    tempColor: new THREE.Color(),
  };
}

export function useParticleRenderer(
  refs: ParticleRendererRefs,
  buffers: ParticleRendererBuffers,
  config: ParticleRendererConfig
) {
  const clusterPixelDataRef = useRef<Map<string, ClusterPixelFrame>>(new Map());
  const expiredScratchRef = useRef<string[]>([]);
  const trailBudgetWarnedRef = useRef(false);
  const fixedStepRef = useRef<FixedStepAccumulator>(createFixedStepAccumulator());

  useFrame((_, delta) => {
    renderParticleFrame(refs, buffers, config, clusterPixelDataRef, expiredScratchRef, trailBudgetWarnedRef, fixedStepRef, delta);
  });
}

/** Imperative R3F frame driver. These buffers belong to Three's mutable runtime,
 * and are shared with its attributes; they are not React render-state snapshots.
 */
export function renderParticleFrame(
  refs: ParticleRendererRefs,
  buffers: ParticleRendererBuffers,
  config: ParticleRendererConfig,
  clusterPixelDataRef: MutableRefObject<Map<string, ClusterPixelFrame>>,
  expiredScratchRef: MutableRefObject<string[]>,
  trailBudgetWarnedRef: MutableRefObject<boolean>,
  fixedStepRef: MutableRefObject<FixedStepAccumulator>,
  delta: number,
): void {
  const {
    settingsRef,
    requestSizeRef,
    systemRef,
    animationControllerRef,
    activeClustersRef,
    pendingMaxParticlesRef,
    initializeSystem,
    maxParticles,
  } = config;

  const {
    squareMeshRef,
    circleMeshRef,
    trailPointsRef,
    effectPointsRef,
    glowPointsRef,
    trailAttrsRef,
    effectAttrsRef,
    glowAttrsRef,
    effectColorCacheRef,
  } = refs;

  const {
    squareAlphas,
    circleAlphas,
    trailPositions,
    trailColors,
    trailAlphas,
    trailSizes,
    effectPositions,
    effectColors,
    effectAlphas,
    effectSizes,
    glowPositions,
    glowColors,
    glowAlphas,
    glowSizes,
    tempColor,
  } = buffers;


    const system = systemRef.current;
    if (!system) {
      return;
    }

    const now = Date.now();
    const animationController = animationControllerRef.current;
    const simSettings = settingsRef.current;
    const clusterPixelData = clusterPixelDataRef.current;
    clusterPixelData.clear();

    activeClustersRef.current.forEach((data, id) => {
      const clusterFrame = resolveClusterPixelFrame(data, animationController, now, simSettings.animationSpeed);
      if (clusterFrame) {
        clusterPixelData.set(id, clusterFrame);
      }
    });

    // Fixed-step clock: the sim always advances in whole 60-Hz reference
    // frames, whatever the display refresh rate. Zero steps on a
    // high-refresh frame just redraws the last state below; a slow frame
    // runs several steps (capped, backlog dropped) instead of one
    // double-size step. Cluster pixel data is resolved once per rendered
    // frame and shared by that frame's steps.
    const steps = advanceFixedStep(fixedStepRef.current, delta * 1000);
    const { width, height } = requestSizeRef.current;
    for (let step = 0; step < steps; step++) {
      system.update(FIXED_STEP_MS, simSettings, width, height, clusterPixelData);
      system.updateEffects(FIXED_STEP_MS);
    }

    // Debug: log frame state every 60 frames when particles are active
    if (system.activeCount > 0 && system.frameCount % 60 === 0) {
      if (import.meta.env.DEV) console.debug('[RENDER] frame=' + system.frameCount + ' active=' + system.activeCount + ' effects=' + system.reactionEffects.length + ' clusters=' + activeClustersRef.current.size + ' canvas=' + width + 'x' + height);
    }

    if (system.activeCount === 0 && system.reactionEffects.length === 0) {
      const pendingMaxParticles = pendingMaxParticlesRef.current;
      if (pendingMaxParticles !== null && pendingMaxParticles !== system.maxParticles) {
        initializeSystem(pendingMaxParticles);
        pendingMaxParticlesRef.current = null;
      }

      clusterPixelDataRef.current.clear();
      clearIdleParticleDrawCounts(
        squareMeshRef.current, circleMeshRef.current,
        trailPointsRef.current, effectPointsRef.current, glowPointsRef.current,
      );
      return;
    }

    const squareMesh = squareMeshRef.current;
    const circleMesh = circleMeshRef.current;
    if (!squareMesh || !circleMesh) {
      return;
    }

    const squareAlphaAttr = squareMesh.geometry.getAttribute('instanceAlpha') as THREE.InstancedBufferAttribute | undefined;
    const circleAlphaAttr = circleMesh.geometry.getAttribute('instanceAlpha') as THREE.InstancedBufferAttribute | undefined;

    let squareDirty = 0;
    let circleDirty = 0;
    let squareCount = 0;
    let circleCount = 0;
    let trailCount = 0;
    let effectCount = 0;
    let glowCount = 0;
    const renderPixelSize = 1;
    const halfW = width / 2;
    const halfH = height / 2;

    for (let ai = 0; ai < system.activeIndices.length; ai++) {
      const i = system.activeIndices[ai];
      const particle = system.particles[i];
      if (!particle.active || particle.alpha <= 0.01) {
        continue;
      }

      const freeMotion = particle.state === 'assemble';
      const px = particleRenderCoordinate(particle.x, renderPixelSize, freeMotion);
      const py = particleRenderCoordinate(particle.y, renderPixelSize, freeMotion);
      const worldX = px - halfW;
      const worldY = halfH - py;

      const materialDef = MATERIAL_REGISTRY[particle.material];
      const preset = particle.clusterId ? 'none' : (materialDef?.renderPreset || 'none');

      const { renderAlpha, renderColor } = applyMaterialPreset(
        preset,
        particle,
        particle.color,
        particle.alpha,
        now
      );

      const rgb = getRenderColorRgb(particle, renderColor);
      tempColor.setRGB(rgb.r / 255, rgb.g / 255, rgb.b / 255);

      const scale = particle.state === 'fading' ? 1 : (particle.renderScale ?? 1);
      const scaledSize = renderPixelSize * scale;

      if (particle.shape === 'circle') {
        if (circleCount < maxParticles) {
          circleDirty |= writeChangedParticle(circleMesh, circleAlphas, circleCount, worldX, worldY, scaledSize, tempColor, renderAlpha);
          circleCount++;
        }
      } else {
        if (squareCount < maxParticles) {
          squareDirty |= writeChangedParticle(squareMesh, squareAlphas, squareCount, worldX, worldY, scaledSize, tempColor, renderAlpha);
          squareCount++;
        }
      }

      if (glowCount < MAX_GLOW_POINTS && (particle.bloom ?? 0) > 0 && renderAlpha > 0.01) {
        const base = glowCount * 3;
        glowPositions[base] = worldX;
        glowPositions[base + 1] = worldY;
        glowPositions[base + 2] = -0.75;
        glowColors[base] = rgb.r / 255;
        glowColors[base + 1] = rgb.g / 255;
        glowColors[base + 2] = rgb.b / 255;
        glowAlphas[glowCount] = clamp01(renderAlpha * (particle.bloom ?? 0) * 0.25);
        glowSizes[glowCount] = particle.shape === 'circle' ? renderPixelSize * 2 : renderPixelSize * 3;
        glowCount++;
      }

      if (preset === 'heatGlow' && materialDef?.tempHigh && glowCount < MAX_GLOW_POINTS) {
        const heat = calculateHeatGlow(particle.temperature, materialDef.tempHigh, renderAlpha);
        if (heat) {
          tempColor.setHSL(heat.hue / 360, 1, 0.5);
          const base = glowCount * 3;
          glowPositions[base] = worldX;
          glowPositions[base + 1] = worldY;
          glowPositions[base + 2] = -0.65;
          glowColors[base] = tempColor.r;
          glowColors[base + 1] = tempColor.g;
          glowColors[base + 2] = tempColor.b;
          glowAlphas[glowCount] = heat.alpha;
          glowSizes[glowCount] = renderPixelSize * 1.4;
          glowCount++;
        }
      }

      if (simSettings.trailLength > 0 && particle.trail.length > 0) {
        const trailLen = particle.trail.length;
        const trailTuning = TRAIL_TUNING[particle.material] ?? DEFAULT_TRAIL_TUNING;
        const isFull = trailLen === simSettings.trailLength;
        for (let j = 0; j < trailLen && trailCount < MAX_TRAIL_POINTS; j++) {
          const idx = isFull
            ? (particle.trailHead - 1 - j + trailLen) % trailLen
            : trailLen - 1 - j;
          const t = particle.trail[idx];
          const tx = Math.floor(t.x / renderPixelSize) * renderPixelSize + renderPixelSize * 0.5;
          const ty = Math.floor(t.y / renderPixelSize) * renderPixelSize + renderPixelSize * 0.5;

          const trailRender = calculateTrailRender(renderAlpha * (1 - j / trailLen) * 0.4, particle.material, trailTuning);

          const base = trailCount * 3;
          trailPositions[base] = tx - halfW;
          trailPositions[base + 1] = halfH - ty;
          trailPositions[base + 2] = -0.5;

          trailColors[base] = rgb.r / 255;
          trailColors[base + 1] = rgb.g / 255;
          trailColors[base + 2] = rgb.b / 255;
          trailAlphas[trailCount] = clamp01(trailRender.alpha);
          const baseTrailSize = particle.shape === 'circle' ? renderPixelSize * 0.8 : renderPixelSize;
          trailSizes[trailCount] = baseTrailSize * trailRender.sizeMul;
          trailCount++;
        }
        // P1 optimization follow-up: surface when the global trail point budget is exhausted.
        // This is a developer/observer signal that trailLength + active destruct particles
        // are producing more visual segments than the renderer can display this frame.
        if (!trailBudgetWarnedRef.current && trailCount >= MAX_TRAIL_POINTS) {
          trailBudgetWarnedRef.current = true;
          log.warn(
            `MAX_TRAIL_POINTS (${MAX_TRAIL_POINTS}) budget exhausted this frame. ` +
            `Some trails are being silently truncated. ` +
            `Consider lowering trailLength or maxParticles, or the renderer will drop trail detail.`
          );
        }
      }
    }

    if (system.reactionEffects.length > 0) {
      for (const effect of system.reactionEffects) {
        const tuning = EFFECT_TUNING[effect.type] ?? DEFAULT_EFFECT_TUNING;
        for (const p of effect.particles) {
          if (effectCount >= MAX_EFFECT_POINTS) {
            break;
          }

          const drawX = effect.x + p.x;
          const drawY = effect.y + p.y;
          const eRgb = getCachedEffectColor(effectColorCacheRef.current, p.color);
          const base = effectCount * 3;

          effectPositions[base] = quantizeEffectCoordinate(drawX) - halfW;
          effectPositions[base + 1] = halfH - quantizeEffectCoordinate(drawY);
          effectPositions[base + 2] = -0.25;

          effectColors[base] = eRgb.r / 255;
          effectColors[base + 1] = eRgb.g / 255;
          effectColors[base + 2] = eRgb.b / 255;
          const render = calculateEffectRender(p.alpha, p.size, effect.scale, tuning);
          effectAlphas[effectCount] = render.alpha;
          // Effects use a one-display-pixel square (¼ a material cell at 4x).
          // Larger flashes/splashes grow in whole display pixels, not circles.
          effectSizes[effectCount] = Math.max(1, Math.round(render.size));
          effectCount++;
        }

        if (effectCount >= MAX_EFFECT_POINTS) {
          break;
        }
      }
    }

    syncChangedParticleMesh(squareMesh, squareCount, squareAlphaAttr, squareDirty);
    syncChangedParticleMesh(circleMesh, circleCount, circleAlphaAttr, circleDirty);

    if (trailPointsRef.current && trailAttrsRef.current) {
      const object = trailPointsRef.current;
      object.visible = trailCount > 0;
      if (object instanceof THREE.InstancedMesh) object.count = trailCount;
      else object.geometry.setDrawRange(0, trailCount);
      const attrs = trailAttrsRef.current;
      markAttributesDirty(trailCount, attrs.pos, attrs.color, attrs.alpha, attrs.size);
    }

    if (effectPointsRef.current && effectAttrsRef.current) {
      const object = effectPointsRef.current;
      object.visible = effectCount > 0;
      if (object instanceof THREE.InstancedMesh) object.count = effectCount;
      else object.geometry.setDrawRange(0, effectCount);
      const attrs = effectAttrsRef.current;
      markAttributesDirty(effectCount, attrs.pos, attrs.color, attrs.alpha, attrs.size);
    }

    if (glowPointsRef.current && glowAttrsRef.current) {
      const object = glowPointsRef.current;
      object.visible = glowCount > 0;
      if (object instanceof THREE.InstancedMesh) object.count = glowCount;
      else object.geometry.setDrawRange(0, glowCount);
      const attrs = glowAttrsRef.current;
      markAttributesDirty(glowCount, attrs.pos, attrs.color, attrs.alpha, attrs.size);
    }

    // Reset trail budget warning when no trail points are rendered
    if (trailCount === 0) {
      trailBudgetWarnedRef.current = false;
    }

    const expiredScratch = expiredScratchRef.current;
    expiredScratch.length = 0;
    activeClustersRef.current.forEach((cluster, id) => {
      if (isClusterExpired(cluster, simSettings.fadeDuration ?? 0, now)) {
        expiredScratch.push(id);
      }
    });

    for (const id of expiredScratch) {
      system.removeObstacle(id);
      activeClustersRef.current.delete(id);
    }
}
