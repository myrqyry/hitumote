import { AppSettings, MaterialType, Particle } from '../types';
import { detectMaterial } from './materialDetection';
import { createLogger } from './logger';
import { AdvancedMaterialMapper } from './advancedMaterialMapper';
import { scaleEPX } from './colorScience';
import { isAlphaCovered } from './alphaCoverage';

const log = createLogger('particleSpawner');

export interface CompositeLayer {
    img: HTMLImageElement;
    x: number;
    y: number;
    w: number;
    h: number;
    flags?: string[];
}

export interface MaterialMap {
    width: number;
    height: number;
    isAnimated?: boolean;
    particles: Array<{
        localX: number;
        localY: number;
        color: string;
        alpha: number;
        material: MaterialType;
        variant: Particle['variant'];
    }>;
}

function scaleImageDataNearest(imageData: ImageData, targetWidth: number, targetHeight: number): ImageData {
    if (imageData.width === targetWidth && imageData.height === targetHeight) return imageData;

    // When upscaling: apply EPX 2x scaling to preserve pixel-perfect edges,
    // then center-crop or nearest-neighbor the remainder.
    if (targetWidth >= imageData.width && targetHeight >= imageData.height) {
        let current = imageData;
        while (current.width * 2 <= targetWidth && current.height * 2 <= targetHeight) {
            current = scaleEPX(current, 2);
        }
        // If EPX overshot, center-crop; otherwise nearest-neighbor remainder
        if (current.width >= targetWidth && current.height >= targetHeight) {
            const src = current.data;
            const cropX = Math.floor((current.width - targetWidth) / 2);
            const cropY = Math.floor((current.height - targetHeight) / 2);
            const cropped = new Uint8ClampedArray(targetWidth * targetHeight * 4);
            for (let y = 0; y < targetHeight; y++) {
                for (let x = 0; x < targetWidth; x++) {
                    const si = ((cropY + y) * current.width + (cropX + x)) * 4;
                    const di = (y * targetWidth + x) * 4;
                    cropped[di] = src[si];
                    cropped[di + 1] = src[si + 1];
                    cropped[di + 2] = src[si + 2];
                    cropped[di + 3] = src[si + 3];
                }
            }
            return new ImageData(cropped, targetWidth, targetHeight);
        }
        // EPX undershot: fall through to nearest-neighbor from current
        imageData = current;
    }

    // Nearest-neighbor fallback for downscaling or remainder upscaling
    const source = imageData.data;
    const srcW = imageData.width;
    const srcH = imageData.height;
    const scaled = new Uint8ClampedArray(targetWidth * targetHeight * 4);

    for (let y = 0; y < targetHeight; y++) {
        const sourceY = Math.min(srcH - 1, Math.floor((y / targetHeight) * srcH));
        for (let x = 0; x < targetWidth; x++) {
            const sourceX = Math.min(srcW - 1, Math.floor((x / targetWidth) * srcW));
            const sourceIndex = (sourceY * srcW + sourceX) * 4;
            const targetIndex = (y * targetWidth + x) * 4;

            scaled[targetIndex] = source[sourceIndex];
            scaled[targetIndex + 1] = source[sourceIndex + 1];
            scaled[targetIndex + 2] = source[sourceIndex + 2];
            scaled[targetIndex + 3] = source[sourceIndex + 3];
        }
    }

    return new ImageData(scaled, targetWidth, targetHeight);
}

/**
 * Advanced image processing to convert composite layers into a MaterialMap.
 * This function handles ZWE offsets, dithering, and material detection.
 * It is decoupled from the PhysicsEngine and can be run independently.
 */
export function generateMaterialMapFromLayers(
    _compositeWidth: number,
    _compositeHeight: number,
    targetWidth: number,
    targetHeight: number,
    scale: number,
    layers: CompositeLayer[],
    settings: AppSettings,
    materialMapper: AdvancedMaterialMapper,
    _getMaterialColor: (m: MaterialType) => string,
    isAnimated?: boolean,
    processedImageData?: ImageData
): MaterialMap | null {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    const sw = targetWidth;
    const sh = targetHeight;

    canvas.width = sw;
    canvas.height = sh;
    ctx.clearRect(0, 0, sw, sh);
    ctx.imageSmoothingEnabled = false;

    let imgData;
    if (processedImageData) {
        imgData = scaleImageDataNearest(processedImageData, sw, sh);
    } else {
        for (const layer of layers) {
            if (!layer.img.complete) return null;
        }

        layers.forEach(layer => {
            const lx = layer.x;
            const ly = layer.y;
            const lw = layer.w;
            const lh = layer.h;


            ctx.drawImage(
                layer.img, 
                lx * scale, 
                ly * scale, 
                lw * scale, 
                lh * scale
            );
        });

        try {
            imgData = ctx.getImageData(0, 0, sw, sh);
        } catch (e) {
            log.error('Failed to read image data. This is likely a CORS issue.', e);
            return null;
        }
    }

    const pixels = imgData.data;
    const w = sw;
    const h = sh;

    const cachedParticles: MaterialMap['particles'] = [];
    const frequencyMap = new Map<string, number>();
    const classify = settings.advancedMaterialDetection ? materialMapper.createFrameClassifier(settings) : null;
    const basicCache = new Map<number, ReturnType<typeof detectMaterial>>();

    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const index = (y * w + x) * 4;
            const r = pixels[index];
            const g = pixels[index+1];
            const b = pixels[index+2];
            const a = pixels[index+3];

            if (!isAlphaCovered(a, x, y, settings.transparencyThreshold)) continue;

            const alphaNormalized = 1;

            // ImageData is straight-alpha RGBA. Canvas compositing may be
            // premultiplied internally, but getImageData()/putImageData()
            // expose unassociated RGB. Do not divide by alpha again:
            // that blows out semitransparent outlines and changes materials.
            const straightR = r;
            const straightG = g;
            const straightB = b;
            
            let materialResult;
            if (classify) {
                materialResult = classify(imgData, x, y, sw, sh, frequencyMap);
                if (materialResult) {
                    frequencyMap.set(materialResult.material, (frequencyMap.get(materialResult.material) || 0) + 1);
                }
            } else {
                const key = (straightR << 16) | (straightG << 8) | straightB;
                let basicResult = basicCache.get(key);
                if (basicResult === undefined) {
                    basicResult = detectMaterial(straightR, straightG, straightB, settings);
                    if (basicCache.size < 4096) basicCache.set(key, basicResult);
                }
                materialResult = basicResult ? {
                    material: basicResult.material,
                    variant: basicResult.variant,
                    confidence: 1,
                    contextMaterials: []
                } : null;
            }

            if (!materialResult) continue;

            const material: MaterialType = materialResult.material as MaterialType;
            const variant: Particle['variant'] = materialResult.variant;

            // The GPU renderer applies alpha once, independently of RGB.
            const color = `rgb(${straightR},${straightG},${straightB})`;
            
            cachedParticles.push({
                localX: x, localY: y, color, alpha: alphaNormalized, material, variant
            });
        }
    }

    return { 
        particles: cachedParticles,
        width: w, 
        height: h, 
        isAnimated: !!isAnimated 
    };
}
