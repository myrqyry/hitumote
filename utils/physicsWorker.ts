import { trackCoarseSpan } from './coarseGrid';
// Physics Web Worker — offloads destruct-state particle physics off the main thread.
// Handles: collision grid build, collision repulsion, material-specific velocity mods,
// gravity/drag/viscosity, position integration, wall/floor/ceiling collisions.
// Returns settle/fade/splash flags for the main thread to apply (grid writes, state changes).
//
// Main thread still handles: trail updates, chain reactions, reactions, burn, fading,
// color shift, magnetic text, assemble, state dispatch, effects.

import { createLogger } from './logger';
import { particleTransferBuffers, WORKER_MATERIAL_SAND, WORKER_MATERIAL_GAS } from './workerParticleBlock';
import { createMotionResult, sweepParticleMotion, SURFACE_HIT_LIMIT, SURFACE_HIT_STRIDE, SWEPT_CONTACT_LIMIT, SWEPT_CONTACT_STRIDE } from './emoteRicochet';

const log = createLogger('physicsWorker');

// --- Typed-array snapshot sent from main thread ---

export interface PhysicsWorkerSnapshot {
  requestId?: number; // echoed by the worker; optional for direct kernel fixtures
  x: Float32Array;
  y: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  density: Float32Array;
  viscosity: Float32Array;
  surfaceTension: Float32Array;
  temperature: Float32Array;
  isFire: Uint8Array;          // 1 if material === 'fire'
  materialAndState: Uint32Array;
  shouldSettle?: Uint8Array;
  shouldFade?: Uint8Array;
  shouldSplash?: Uint8Array;
  materialGridOffset?: number; // first global flat cell in the material row band
  bodyGridOffset?: number; // first global flat cell in the body row band
  bodyGrid?: Int32Array; // transient foreign presentation cells
  bodyOwners?: Int32Array; // mover owner token; -2 = invisible mover
  surfaceHits?: Float64Array; // bounded visual impact positions (recycled)
  hasMaterialColliders?: boolean; // skip traversal in empty scenes
  sweptContacts?: Float64Array; // bounded, recycled material-contact records

  gravity: number;
  drag: number;
  deltaMs: number; // elapsed time represented by this physics snapshot
  collisionRepulsion: number;
  pSize: number;
  width: number;
  height: number;
  cols: number;
  rows: number;
  grid: Int32Array; // settled grid + obstacles; zero-length with hasMaterialColliders=false means implicit empty cells
}

export interface PhysicsWorkerResult {
  requestId?: number;
  x: Float32Array;
  y: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  materialAndState: Uint32Array;
  shouldSettle: Uint8Array;   // 1 = main thread should call settleParticleWithDur
  shouldFade: Uint8Array;     // 1 = main thread should set state='fading'
  shouldSplash: Uint8Array;   // 1 = main thread should spawnEffect('splash')
  surfaceHits?: Float64Array;
  surfaceHitCount?: number;
  sweptContacts?: Float64Array;
  sweptContactCount?: number;
  // Return the remaining snapshot buffers to their sole owner for reuse.
  recycled?: Pick<PhysicsWorkerSnapshot, 'density' | 'viscosity' | 'surfaceTension' | 'temperature' | 'isFire' | 'grid' | 'bodyGrid' | 'bodyOwners'>;
}

// Worker-local scratch is never transferred. Grow only when required.
let collisionHeads = new Int32Array(0);
let collisionNext = new Int32Array(0);
let collisionStart = 0;
let collisionEnd = 0;
const ricochet = createMotionResult();

// --- Worker message handler ---

self.onmessage = (e: MessageEvent<PhysicsWorkerSnapshot>) => {
  const snap = e.data;
  const { x, y, vx, vy, density, viscosity, surfaceTension, temperature, isFire, materialAndState } = snap;
  const { gravity, drag, deltaMs, collisionRepulsion, pSize, width, height, cols, rows, grid } = snap;
  const step = Math.max(0, Math.min(6, deltaMs / (1000 / 60)));
  const scaledGravity = gravity * step;
  const damping = Math.pow(drag, step);
  const n = x.length;

  const cellSize = pSize * 2;
  const cCols = Math.ceil(width / cellSize);
  const cRows = Math.ceil(height / cellSize);

  // Gas can only receive fire-enhanced lift if a fire particle exists.
  // Do not scan/clear the grid at all when neither consumer needs it.
  const needsFireGrid = isFire.includes(1) && materialAndState.some(packed => (packed & WORKER_MATERIAL_GAS) !== 0);
  const needsCollisionGrid = collisionRepulsion > 0 || needsFireGrid;
  if (needsCollisionGrid) {
    const cells = cCols * cRows;
    if (collisionHeads.length < cells) {
      collisionHeads = new Int32Array(cells);
      collisionHeads.fill(-1, 0, cells);
    } else if (collisionEnd > collisionStart) {
      // Clear even if the previous span lies beyond the current dimensions:
      // a later growth can reuse this backing allocation.
      collisionHeads.fill(-1, collisionStart, collisionEnd);
    }
    if (collisionNext.length < n) collisionNext = new Int32Array(n);
    const track = trackCoarseSpan(cells, n);
    collisionStart = cells;
    collisionEnd = 0;
    if (track) {
      for (let i = 0; i < n; i++) {
        const cx = Math.floor(x[i] / cellSize);
        const cy = Math.floor(y[i] / cellSize);
        if (cx >= 0 && cx < cCols && cy >= 0 && cy < cRows) {
          const idx = cy * cCols + cx;
          collisionNext[i] = collisionHeads[idx];
          collisionHeads[idx] = i;
          if (idx < collisionStart) collisionStart = idx;
          if (idx >= collisionEnd) collisionEnd = idx + 1;
        }
      }
    } else {
      // Keep the dense path free of a per-particle tracking branch.
      for (let i = 0; i < n; i++) {
        const cx = Math.floor(x[i] / cellSize);
        const cy = Math.floor(y[i] / cellSize);
        if (cx >= 0 && cx < cCols && cy >= 0 && cy < cRows) {
          const idx = cy * cCols + cx;
          collisionNext[i] = collisionHeads[idx];
          collisionHeads[idx] = i;
        }
      }
      if (n > 0) {
        collisionStart = 0;
        collisionEnd = cells;
      }
    }
  }
  const colGridHead = collisionHeads;
  const colGridNext = collisionNext;

  // --- Output flags ---
  const shouldSettle = (snap.shouldSettle?.length === n ? snap.shouldSettle : new Uint8Array(n)).fill(0);
  const shouldFade = (snap.shouldFade?.length === n ? snap.shouldFade : new Uint8Array(n)).fill(0);
  const shouldSplash = (snap.shouldSplash?.length === n ? snap.shouldSplash : new Uint8Array(n)).fill(0);

  const bodyGrid = snap.bodyGrid;
  const bodyOwners = snap.bodyOwners;
  const materialGrid = snap.hasMaterialColliders === false ? undefined : grid;
  const materialOffset = snap.materialGridOffset ?? 0;
  const bodyOffset = snap.bodyGridOffset ?? 0;
  const gridLength = cols * rows;
  // Preserve the explicit-grid behavior even for an out-of-range flat index.
  const gridCell = (index: number) => index >= 0 && index < gridLength
    ? (grid[index - materialOffset] ?? -1) : undefined;
  const surfaceHits = (bodyGrid && bodyOwners) || materialGrid
    ? (snap.surfaceHits?.length === SURFACE_HIT_LIMIT * SURFACE_HIT_STRIDE
      ? snap.surfaceHits : new Float64Array(SURFACE_HIT_LIMIT * SURFACE_HIT_STRIDE))
    : undefined;

  const sweptContacts = materialGrid
    ? (snap.sweptContacts?.length === SWEPT_CONTACT_LIMIT * SWEPT_CONTACT_STRIDE
      ? snap.sweptContacts : new Float64Array(SWEPT_CONTACT_LIMIT * SWEPT_CONTACT_STRIDE))
    : undefined;
  let sweptContactCount = 0;
  let surfaceHitCount = 0;

  // --- Per-particle physics ---
  // Repel only true overlaps. Pixels separated by one particle width are
  // already packed correctly; pushing them injects upward energy into piles.
  const checkDistSq = pSize * pSize;

  for (let i = 0; i < n; i++) {
    const px = x[i];
    const py = y[i];

    // Collision repulsion (3x3 neighborhood)
    if (collisionRepulsion > 0) {
      const cx = Math.floor(px / cellSize);
      const cy = Math.floor(py / cellSize);

      for (let ny = cy - 1; ny <= cy + 1; ny++) {
        for (let nx = cx - 1; nx <= cx + 1; nx++) {
          if (nx >= 0 && nx < cCols && ny >= 0 && ny < cRows) {
            let nIdx = colGridHead[ny * cCols + nx];
            while (nIdx !== -1) {
              if (nIdx !== i) {
                const dx = px - x[nIdx];
                const dy = py - y[nIdx];
                const distSq = dx * dx + dy * dy;
                if (distSq < checkDistSq && distSq > 0.001) {
                  const dist = Math.sqrt(distSq);
                  const checkDist = pSize;
                  let f = (checkDist - dist) * collisionRepulsion * 0.8;
                  if (surfaceTension[i] > 0 && surfaceTension[nIdx] > 0 &&
                      density[i] > 0 && density[nIdx] > 0) {
                    f += (surfaceTension[i] + surfaceTension[nIdx]) * 0.08;
                  }
                  vx[i] += (dx / dist) * f;
                  vy[i] += (dy / dist) * f;
                }
              }
              nIdx = colGridNext[nIdx];
            }
          }
        }
      }
    }

    // Material-specific velocity mods + gravity + integration
    const packed = materialAndState[i];
    const state = packed & 0xff;
    if (state !== 2) continue; // only destruct (state=2)

    const d = density[i];
    const fire = isFire[i] === 1;
    const temp = temperature[i];
    const tempFactor = fire ? temp / 800 : Math.max(0.1, temp / 20);

    if (fire) {
      // Fire: rises with temperature factor, random jitter
      vy[i] -= scaledGravity * 1.2 * tempFactor;
      vx[i] += (Math.random() - 0.5) * 1.5 * tempFactor;
      if (Math.random() < 0.1) vy[i] -= 1;
    } else if (d <= 0 && (packed & WORKER_MATERIAL_GAS)) {
      // Gas: rises, with near-fire detection
      let nearFire = false;

      // Near-fire check via collision grid (more reliable for destruct particles)
      const ccx = Math.floor(px / cellSize);
      const ccy = Math.floor(py / cellSize);
      for (let ny = ccy - 1; needsFireGrid && ny <= ccy + 1 && !nearFire; ny++) {
        for (let nx = ccx - 1; nx <= ccx + 1 && !nearFire; nx++) {
          if (nx >= 0 && nx < cCols && ny >= 0 && ny < cRows) {
            let nIdx = colGridHead[ny * cCols + nx];
            while (nIdx !== -1) {
              if (nIdx !== i && isFire[nIdx] === 1) {
                nearFire = true;
                break;
              }
              nIdx = colGridNext[nIdx];
            }
          }
        }
      }

      vy[i] -= scaledGravity * (nearFire ? 0.8 : 0.5) * tempFactor;
      vx[i] += (Math.random() - 0.5) * 0.5 * tempFactor;
    } else if (d <= 0) {
      // Other negative-density materials have gentler buoyancy.
      vy[i] -= scaledGravity * 0.3 * tempFactor;
      vx[i] += (Math.random() - 0.5) * 0.3 * tempFactor;
    } else if (d > 0 && d < 3) {
      // Liquid: unsupported detection + horizontal flow
      const viscosityFactor = Math.max(0.1, 1 / (1 + (viscosity[i] || 1) * 0.0001));
      const gx = Math.floor(px / pSize);
      const gy = Math.floor(py / pSize);
      const belowGy = gy + 1;
      const isUnsupported = belowGy < rows && gridCell(belowGy * cols + gx) === -1;

      if (isUnsupported) {
        vy[i] += scaledGravity; // unsupported liquids fall under normal gravity
      } else {
        const leftGx = gx - 1;
        const rightGx = gx + 1;
        const leftEmpty = leftGx >= 0 && gridCell(gy * cols + leftGx) === -1;
        const rightEmpty = rightGx < cols && gridCell(gy * cols + rightGx) === -1;
        const spreadChance = Math.max(0.05, 1.0 - (surfaceTension[i] || 0));

        if (Math.random() < spreadChance && (leftEmpty || rightEmpty)) {
          const dir = (leftEmpty && rightEmpty) ? (Math.random() > 0.5 ? -1 : 1) : (leftEmpty ? -1 : 1);
          vx[i] += dir * 0.5 * viscosityFactor;
        }
      }
    } else if (d >= 3 && viscosity[i] < 100000 && (packed & WORKER_MATERIAL_SAND)) {
      // Sand: gravity + spreading
      vy[i] += scaledGravity;

      // Sand-specific spreading
      const gx = Math.floor(px / pSize);
      const gy = Math.floor(py / pSize);
      const belowGy = gy + 1;
      if (belowGy >= rows || gridCell(belowGy * cols + gx) !== -1) {
        // Cell below occupied — try to spread
        const leftGx = gx - 1;
        const rightGx = gx + 1;
        const l = leftGx >= 0 && belowGy < rows && gridCell(belowGy * cols + leftGx) === -1;
        const r = rightGx < cols && belowGy < rows && gridCell(belowGy * cols + rightGx) === -1;
        if (l && r) {
          const dir = Math.random() > 0.5 ? -1 : 1;
          vx[i] += dir * 0.5;
          vy[i] += 0.5;
        } else if (l) {
          vx[i] -= 0.5;
          vy[i] += 0.5;
        } else if (r) {
          vx[i] += 0.5;
          vy[i] += 0.5;
        }
      }
    } else {
      // Other solids
      vy[i] += scaledGravity;
    }

    // Match main-thread free-flight drag: viscosity affects lateral flow,
    // not how strongly gravity accelerates an unsupported particle.
    vx[i] *= damping;
    vy[i] *= damping;

    // Same bounded multi-impact solver as the main-thread fallback.
    sweepParticleMotion(materialGrid, bodyGrid, cols, rows, bodyOwners?.[i] ?? 0,
      px, py, vx[i], vy[i], step, !fire && d > 0, ricochet, materialOffset, bodyOffset);
    x[i] = ricochet.x;
    y[i] = ricochet.y;
    vx[i] = ricochet.vx;
    vy[i] = ricochet.vy;

    for (let n = 0; n < ricochet.hitCount; n++) {
      const hit = ricochet.hits[n];
      // Return actual incoming swept contacts. Main thread owns mutation.
      if (sweptContacts && sweptContactCount < SWEPT_CONTACT_LIMIT &&
          hit.materialCell >= 0 && grid[hit.materialCell - materialOffset] >= 0 && hit.normalSpeed >= 2) {
        const offset = sweptContactCount++ * SWEPT_CONTACT_STRIDE;
        sweptContacts[offset] = i;
        sweptContacts[offset + 1] = hit.materialCell;
        sweptContacts[offset + 2] = hit.normalSpeed;
        sweptContacts[offset + 3] = hit.incomingVx;
      }
      if (surfaceHits && surfaceHitCount < SURFACE_HIT_LIMIT &&
          (hit.kind === 'body' || hit.kind === 'material') && hit.normalSpeed >= 3) {
        const offset = surfaceHitCount++ * SURFACE_HIT_STRIDE;
        surfaceHits[offset] = i;
        surfaceHits[offset + 1] = hit.x;
        surfaceHits[offset + 2] = hit.y;
      }
    }
    if (ricochet.shouldFade) shouldFade[i] = 1;
    else if (ricochet.shouldSettle) shouldSettle[i] = 1;
  }

  // Return updated arrays (transfer ownership back)
  const result: PhysicsWorkerResult = {
    requestId: snap.requestId,
    x, y, vx, vy, materialAndState, shouldSettle, shouldFade, shouldSplash,
    surfaceHits, surfaceHitCount, sweptContacts, sweptContactCount,
    recycled: { density, viscosity, surfaceTension, temperature, isFire, grid, bodyGrid, bodyOwners },
  };

  self.postMessage(result, {
    transfer: particleTransferBuffers([
      x, y, vx, vy, materialAndState, shouldSettle, shouldFade, shouldSplash,
      density, viscosity, surfaceTension, temperature, isFire, grid,
      bodyGrid, bodyOwners, surfaceHits, sweptContacts,
    ]),
  });
};

log.info('Physics worker loaded');
