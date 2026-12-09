// Upper bits describe material-specific motion; low byte remains the state.
export const WORKER_MATERIAL_SAND = 1 << 8;
export const WORKER_MATERIAL_GAS = 1 << 9;

// A worker-owned structure-of-arrays block. Each field retains its existing
// scalar precision and its own contiguous range; capacity (not live count)
// defines offsets so shrinking/reusing a returned buffer never shifts fields.
const BYTES_PER_PARTICLE = 40;

export function createWorkerParticleBlock(count: number, previous?: ArrayBufferLike) {
  const oldCapacity = previous instanceof ArrayBuffer && previous.byteLength % BYTES_PER_PARTICLE === 0
    ? previous.byteLength / BYTES_PER_PARTICLE : 0;
  const capacity = oldCapacity >= count ? oldCapacity : 2 ** Math.ceil(Math.log2(Math.max(1, count)));
  const buffer = previous instanceof ArrayBuffer && oldCapacity >= count
    ? previous : new ArrayBuffer(capacity * BYTES_PER_PARTICLE);
  const floats = (field: number) => new Float32Array(buffer, field * capacity * 4, count);
  const bytes = (field: number) => new Uint8Array(buffer, 36 * capacity + field * capacity, count);
  return {
    x: floats(0), y: floats(1), vx: floats(2), vy: floats(3),
    density: floats(4), viscosity: floats(5), surfaceTension: floats(6), temperature: floats(7),
    materialAndState: new Uint32Array(buffer, 32 * capacity, count),
    isFire: bytes(0), shouldSettle: bytes(1), shouldFade: bytes(2), shouldSplash: bytes(3),
  };
}

/** Transfer each backing store once. Separate legacy/test fields still work. */
export function particleTransferBuffers(views: readonly (ArrayBufferView | undefined)[]): ArrayBuffer[] {
  const buffers = new Set<ArrayBuffer>();
  for (const view of views) {
    if (view?.buffer instanceof ArrayBuffer) buffers.add(view.buffer);
  }
  return [...buffers];
}
