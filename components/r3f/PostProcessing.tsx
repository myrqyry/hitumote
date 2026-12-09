import { useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import type { Camera, Scene } from 'three';
import { RenderPipeline } from 'three/webgpu';
import { max, pass, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

type Props = {
  isWebGPURenderer: boolean;
  bloomIntensity: number;
};

export function computeBloomCompositeAlpha(
  sceneAlpha: number,
  bloomRgb: readonly [number, number, number],
) {
  const bloomAlpha = Math.max(0, Math.min(1, Math.max(...bloomRgb)));
  return Math.max(0, Math.min(1, Math.max(sceneAlpha, bloomAlpha)));
}

export function createWebGPUBloomGraph(scene: Scene, camera: Camera, bloomIntensity: number) {
  const scenePass = pass(scene, camera);
  const scenePassColor = scenePass.getTextureNode('output');
  const bloomPass = bloom(scenePassColor, bloomIntensity, 0, 0.6);
  bloomPass.smoothWidth.value = 0.025;

  const bloomRgb = bloomPass.rgb;
  const bloomAlpha = max(bloomRgb.r, max(bloomRgb.g, bloomRgb.b)).clamp(0, 1);
  const outputAlphaNode = max(scenePassColor.a, bloomAlpha).clamp(0, 1);
  const outputNode = vec4(scenePassColor.rgb.add(bloomRgb), outputAlphaNode);

  return {
    scenePass,
    bloomPass,
    outputAlphaNode,
    outputNode,
    dispose() {
      bloomPass.dispose();
      scenePass.dispose();
    },
  };
}

function WebGPUBloom({ bloomIntensity }: { bloomIntensity: number }) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);

  const runtimeRef = useRef<{ graph: ReturnType<typeof createWebGPUBloomGraph>; pipeline: RenderPipeline } | null>(null);
  useLayoutEffect(() => {
    const graph = createWebGPUBloomGraph(scene, camera, 0);
    const pipeline = new RenderPipeline(gl as never);
    pipeline.outputNode = graph.outputNode;
    runtimeRef.current = { graph, pipeline };
    return () => {
      runtimeRef.current = null;
      pipeline.dispose();
      graph.dispose();
    };
  }, [gl, scene, camera]);

  useFrame(() => {
    const runtime = runtimeRef.current;
    if (runtime) {
      runtime.graph.bloomPass.strength.value = bloomIntensity;
      runtime.pipeline.render();
    } else {
      gl.render(scene, camera);
    }
  }, 1);

  return null;
}

export function PostProcessing({ isWebGPURenderer, bloomIntensity }: Props) {
  if (bloomIntensity <= 0) return null;
  if (isWebGPURenderer) {
    return <WebGPUBloom bloomIntensity={bloomIntensity} />;
  }

  return (
    <EffectComposer multisampling={0}>
      <Bloom
        intensity={bloomIntensity}
        luminanceThreshold={0.6}
        luminanceSmoothing={0.025}
        mipmapBlur
      />
    </EffectComposer>
  );
}
