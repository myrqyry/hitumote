import type { AnimationController } from '../../utils/animationController';
import { createLogger } from '../../utils/logger';
import type { ActiveCluster, ClusterPixelFrame } from './types';

const log = createLogger('clusterPixelFrame');

export function resolveClusterPixelFrame(
  data: ActiveCluster,
  animationController: AnimationController | null,
  now: number,
  animationSpeed = 1
): ClusterPixelFrame | null {
  const animationData = data.animationData;

  if (animationData && animationController && data.startTime) {
    const elapsedTime = now - data.startTime;
    const currentPhase = animationController.getCurrentPhase(animationData.phases, elapsedTime);

    if (currentPhase) {
      const frame = animationController.getFrameForPhase(
        animationData.frames,
        currentPhase,
        elapsedTime,
        animationSpeed
      );

      if (frame) {
        return {
          pixels: frame.data.data,
          w: data.w,
          h: data.h,
          origW: data.origW,
          origH: data.origH,
        };
      }
    } else if (data.isAnimated) {
      return null;
    }
  }

  if (!data.isAnimated) {
    if (!data.staticPixelCache) {
      try {
        data.staticPixelCache = data.ctx.getImageData(0, 0, data.w, data.h);
      } catch (e) {
        log.warn('Failed to read canvas frame data for cluster', e);
        return null;
      }
    }

    return {
      pixels: data.staticPixelCache.data,
      w: data.w,
      h: data.h,
      origW: data.origW,
      origH: data.origH,
    };
  }

  if (data.staticPixelCache) {
    return {
      pixels: data.staticPixelCache.data,
      w: data.w,
      h: data.h,
      origW: data.origW,
      origH: data.origH,
    };
  }

  data.ctx.clearRect(0, 0, data.w, data.h);
  data.ctx.imageSmoothingEnabled = false;

  const sampleScale = data.sampleScale ?? 1;
  data.layers.forEach((layer) => {
    data.ctx.drawImage(
      layer.img,
      (layer.x * data.scale) / sampleScale,
      (layer.y * data.scale) / sampleScale,
      Math.round((layer.w * data.scale) / sampleScale),
      Math.round((layer.h * data.scale) / sampleScale)
    );
  });

  try {
    const frameData = data.ctx.getImageData(0, 0, data.w, data.h);
    data.staticPixelCache = frameData;

    return {
      pixels: frameData.data,
      w: data.w,
      h: data.h,
      origW: data.origW,
      origH: data.origH,
    };
  } catch (e) {
    log.warn('Failed to read canvas frame data for cluster', e);
    return null;
  }
}
