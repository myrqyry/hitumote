import type { BufferAttribute, InstancedMesh } from 'three';

export type DirtyAttribute = BufferAttribute | null | undefined;
export type InstancedMeshLike = Pick<InstancedMesh, 'count' | 'visible' | 'instanceMatrix' | 'instanceColor'>;

/** All live entries are rewritten each frame. Submit their scalar prefix,
 * never the unused capacity. Replace the range if rendering skipped a frame.
 * Three consumes ranges on upload in both its WebGL and WebGPU backends.
 */
export function markAttributesDirty(count: number, ...attributes: DirtyAttribute[]): void {
  if (count <= 0) return;
  for (const attribute of attributes) {
    if (!attribute) continue;
    const elements = Math.min(count, attribute.count) * attribute.itemSize;
    if (elements <= 0) continue;
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, elements);
    attribute.needsUpdate = true;
  }
}

export function syncInstancedMeshState(
  mesh: InstancedMeshLike | null,
  nextCount: number,
  attributes: DirtyAttribute[] = []
): void {
  if (!mesh) return;
  mesh.count = nextCount;
  mesh.visible = nextCount > 0;
  markAttributesDirty(nextCount, mesh.instanceMatrix, mesh.instanceColor, ...attributes);
}

/** Pixel particles are translated and uniformly scaled in XY, never rotated.
 * Write the complete column-major matrix so reused slots cannot retain
 * stale components. Three still owns the same instance attribute and upload.
 */
export function writeParticleTransform(
  matrix: Float32Array, index: number, x: number, y: number, scale: number,
): void {
  const i = index * 16;
  matrix[i] = scale;
  matrix[i + 1] = 0;
  matrix[i + 2] = 0;
  matrix[i + 3] = 0;
  matrix[i + 4] = 0;
  matrix[i + 5] = scale;
  matrix[i + 6] = 0;
  matrix[i + 7] = 0;
  matrix[i + 8] = 0;
  matrix[i + 9] = 0;
  matrix[i + 10] = 1;
  matrix[i + 11] = 0;
  matrix[i + 12] = x;
  matrix[i + 13] = y;
  matrix[i + 14] = 0;
  matrix[i + 15] = 1;
}

export const MATRIX_DIRTY = 1;
export const COLOR_DIRTY = 2;
export const ALPHA_DIRTY = 4;
export const ALL_INSTANCE_DIRTY = MATRIX_DIRTY | COLOR_DIRTY | ALPHA_DIRTY;

/** Compare the exact stored Float32 output, not particle lifecycle state. */
export function writeChangedParticle(
  mesh: InstancedMesh, alphas: Float32Array, index: number,
  x: number, y: number, scale: number, color: import('three').Color, alpha: number,
): number {
  let dirty = 0;
  const matrix = mesh.instanceMatrix.array as Float32Array;
  const i = index * 16;
  const f = Math.fround;
  // Matrices start as identity and only this writer changes them.
  if (matrix[i] !== f(scale) || matrix[i + 5] !== f(scale) ||
      matrix[i + 12] !== f(x) || matrix[i + 13] !== f(y)) {
    writeParticleTransform(matrix, index, x, y, scale);
    dirty |= MATRIX_DIRTY;
  }
  const rgb = mesh.instanceColor?.array;
  const c = index * 3;
  if (!rgb || rgb[c] !== f(color.r) || rgb[c + 1] !== f(color.g) || rgb[c + 2] !== f(color.b)) {
    mesh.setColorAt(index, color);
    dirty |= COLOR_DIRTY;
  }
  if (alphas[index] !== f(alpha)) {
    alphas[index] = alpha;
    dirty |= ALPHA_DIRTY;
  }
  return dirty;
}

/** Growth/reactivation requires a complete live prefix. Otherwise only
 * changed attributes are versioned, even for animated sustain particles. */
export function syncChangedParticleMesh(
  mesh: InstancedMesh, count: number, alpha: DirtyAttribute, dirty: number,
): void {
  if (count > mesh.count || (!mesh.visible && count > 0)) dirty = ALL_INSTANCE_DIRTY;
  mesh.count = count;
  mesh.visible = count > 0;
  if (dirty & MATRIX_DIRTY) markAttributesDirty(count, mesh.instanceMatrix);
  if (dirty & COLOR_DIRTY) markAttributesDirty(count, mesh.instanceColor);
  if (dirty & ALPHA_DIRTY) markAttributesDirty(count, alpha);
}
