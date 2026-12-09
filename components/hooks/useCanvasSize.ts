import { useState, useEffect } from 'react';

export const DEFAULT_SCREEN_PIXEL_SCALE = 4;

function normalizePixelScale(pixelScale: number): number {
  return Math.max(1, Math.min(8, Math.round(pixelScale || DEFAULT_SCREEN_PIXEL_SCALE)));
}

/** Fit the entire simulation into the available preview stage.
 * The scene/world dimensions stay unchanged while settings are open.
 */
export function fitCanvasInStage(
  simulationWidth: number,
  simulationHeight: number,
  stageWidth: number,
  stageHeight: number,
  screenPixelScale = DEFAULT_SCREEN_PIXEL_SCALE
): { width: number; height: number } {
  const pixelScale = normalizePixelScale(screenPixelScale);
  const naturalWidth = Math.max(1, simulationWidth * pixelScale);
  const naturalHeight = Math.max(1, simulationHeight * pixelScale);
  const scale = Math.min(1, Math.max(1, stageWidth) / naturalWidth, Math.max(1, stageHeight) / naturalHeight);
  return { width: naturalWidth * scale, height: naturalHeight * scale };
}

export function downscaleCanvasDimension(size: number, screenPixelScale = DEFAULT_SCREEN_PIXEL_SCALE): number {
  return Math.max(1, Math.ceil(size / normalizePixelScale(screenPixelScale)));
}

export function useCanvasSize(
  canvasWidth: number,
  canvasHeight: number,
  screenPixelScale = DEFAULT_SCREEN_PIXEL_SCALE
): { width: number; height: number } {
  const [size, setSize] = useState<{ width: number; height: number }>(() => {
    if (typeof window === 'undefined') return { width: 200, height: 150 };
    return {
      width: downscaleCanvasDimension(canvasWidth > 0 ? canvasWidth : window.innerWidth, screenPixelScale),
      height: downscaleCanvasDimension(canvasHeight > 0 ? canvasHeight : window.innerHeight, screenPixelScale),
    };
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => {
      const next = {
        width: downscaleCanvasDimension(canvasWidth > 0 ? canvasWidth : window.innerWidth, screenPixelScale),
        height: downscaleCanvasDimension(canvasHeight > 0 ? canvasHeight : window.innerHeight, screenPixelScale),
      };
      setSize((prev) => (prev.width === next.width && prev.height === next.height ? prev : next));
    };
    window.addEventListener('resize', handleResize, { passive: true });
    handleResize();
    return () => window.removeEventListener('resize', handleResize);
  }, [canvasWidth, canvasHeight, screenPixelScale]);

  return size;
}
