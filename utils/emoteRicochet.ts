/** Shared first-contact solver for the one-pixel material simulation.
 * Body cells: 0 = empty, positive = cluster owner, -1 = mixed owners.
 * Material cells: -1 = empty, -5 = obstacle, >=0 = settled slot.
 * They remain separate so presentation pixels never enter cellular physics.
 */
interface RicochetResult {
  x: number;
  y: number;
  vx: number;
  vy: number;
  normalSpeed: number;
  kind: 'none' | 'body' | 'material' | 'wall' | 'floor' | 'ceiling';
  normalY: number;
  materialCell: number; // flat grid cell of a physical hit, or -1
  remaining: number;
  incomingVx: number;
}

const SKIN = 0.001;
export const MAX_MOTION_IMPACTS = 3;
export const SURFACE_HIT_LIMIT = 8;
export const SURFACE_HIT_STRIDE = 3; // worker index, hit x, hit y
export const SWEPT_CONTACT_LIMIT = 96;
export const SWEPT_CONTACT_STRIDE = 4; // worker index, cell, approach speed, incoming vx

function foreign(cell: number, owner: number): boolean {
  return owner !== -2 && cell !== 0 && cell !== owner;
}

/** Find the first crossed occupied cell or canvas boundary, then reflect
 * only its normal velocity. The caller supplies reusable scratch storage.
 * Already overlapping fragments can escape either occupied layer.
 * Empty scenes skip the grid traversal altogether.
 */
function sweepFirstContact(
  materialGrid: Int32Array | undefined,
  bodyGrid: Int32Array | undefined,
  cols: number, rows: number, owner: number,
  x: number, y: number, vx: number, vy: number, step: number,
  out: RicochetResult,
  materialOffset: number, bodyOffset: number,
): void {
  const maxX = Math.max(0, cols - 1);
  const maxY = Math.max(0, rows - 1);
  x = Math.max(0, Math.min(maxX, x));
  y = Math.max(0, Math.min(maxY, y));
  const dx = vx * step;
  const dy = vy * step;
  out.x = x;
  out.y = y;
  out.vx = vx;
  out.vy = vy;
  out.kind = 'none';
  out.normalY = 0;
  out.materialCell = -1;
  out.normalSpeed = 0;
  out.remaining = 0;
  out.incomingVx = vx;
  if (!(step > 0) || !Number.isFinite(dx) || !Number.isFinite(dy)) return;

  // Analytic boundary time also bounds traversal: never hit a cell beyond
  // an earlier wall/floor/ceiling contact.
  const wallT = dx > 0 ? (maxX - x) / dx : dx < 0 ? -x / dx : Infinity;
  const verticalT = dy > 0 ? (maxY - y) / dy : dy < 0 ? -y / dy : Infinity;
  const limit = Math.min(1, wallT, verticalT);

  if ((materialGrid?.length || (owner !== -2 && bodyGrid?.length)) && (dx !== 0 || dy !== 0)) {
    // Coordinates correspond to nearest pixel centers, as in the original
    // destruct destination test. Rasterized body cells use renderer snapping.
    const sx = x + 0.5;
    const sy = y + 0.5;
    let gx = Math.floor(sx);
    let gy = Math.floor(sy);
    const stepX = Math.sign(dx);
    const stepY = Math.sign(dy);
    const deltaX = dx === 0 ? Infinity : 1 / Math.abs(dx);
    const deltaY = dy === 0 ? Infinity : 1 / Math.abs(dy);
    let tx = dx === 0 ? Infinity : (stepX > 0 ? gx + 1 - sx : sx - gx) * deltaX;
    let ty = dy === 0 ? Infinity : (stepY > 0 ? gy + 1 - sy : sy - gy) * deltaY;
    let offset = gy * cols + gx;
    let escapingMaterial = materialGrid !== undefined && (materialGrid[offset - materialOffset] ?? -1) !== -1;
    let escapingBody = bodyGrid !== undefined && foreign(bodyGrid[offset - bodyOffset] ?? 0, owner);

    // A crowded duplicate may start inside its own pile. Do not let a
    // downward-dominant step drill deeper into supported material: leave it
    // at its original cell so the existing bounded settling search can
    // place it just above the stack. Upward/sideways escape remains possible.
    if (escapingMaterial && dy > 0 && dy >= Math.abs(dx) &&
        (gy + 1 >= rows || (materialGrid![(gy + 1) * cols + gx - materialOffset] ?? -1) !== -1)) {
      out.kind = 'material';
      out.normalY = -1;
      out.normalSpeed = vy;
      out.vx = vx * 0.9;
      out.vy = -vy * 0.6;
      out.remaining = step;
      return;
    }

    for (let i = 0; i < cols + rows; i++) {
      const t = Math.min(tx, ty);
      if (t > limit) break;
      const crossX = tx <= ty;
      const crossY = ty <= tx;
      if (crossX) { gx += stepX; tx += deltaX; }
      if (crossY) { gy += stepY; ty += deltaY; }
      if (gx < 0 || gx >= cols || gy < 0 || gy >= rows) break;

      offset = gy * cols + gx;
      const material = materialGrid !== undefined && (materialGrid[offset - materialOffset] ?? -1) !== -1;
      const body = bodyGrid !== undefined && foreign(bodyGrid[offset - bodyOffset] ?? 0, owner);
      if (!material) escapingMaterial = false;
      if (!body) escapingBody = false;
      const materialHit = material && !escapingMaterial;
      const bodyHit = body && !escapingBody;
      if (!materialHit && !bodyHit) continue;

      const diagonalScale = crossX && crossY ? Math.SQRT1_2 : 1;
      const nx = crossX ? -stepX * diagonalScale : 0;
      const ny = crossY ? -stepY * diagonalScale : 0;
      const normal = vx * nx + vy * ny;
      // At a shared occupied cell prefer the physical material layer.
      const restitution = materialHit ? 0.6 : 0.55;
      const safeT = Math.max(0, t - SKIN / Math.max(Math.abs(dx), Math.abs(dy)));
      out.x = x + dx * safeT;
      out.y = y + dy * safeT;
      out.vx = (vx - normal * nx) * 0.9 - normal * nx * restitution;
      out.vy = (vy - normal * ny) * 0.9 - normal * ny * restitution;
      out.kind = materialHit ? 'material' : 'body';
      if (materialHit) out.materialCell = offset;
      out.normalY = ny;
      out.normalSpeed = -normal;
      out.remaining = step * (1 - t);
      // A slow downward impact onto a transient emote should slide, not
      // repeatedly rebound against the same surface. Never make that body
      // a permanent cellular support. Physical pile settling is separate.
      if (bodyHit && !materialHit && ny === -1 && -normal <= 0.5) out.vy = 0;
      return;
    }
  }

  out.x = Math.max(0, Math.min(maxX, x + dx * limit));
  out.y = Math.max(0, Math.min(maxY, y + dy * limit));
  if (verticalT <= wallT && verticalT <= 1) {
    out.kind = dy > 0 ? 'floor' : 'ceiling';
    out.remaining = step * (1 - verticalT);
    out.normalY = dy > 0 ? -1 : 1;
    out.normalSpeed = Math.abs(vy);
    out.vy = vy * (dy > 0 ? -0.3 : -0.6);
    out.vx = vx * (wallT === verticalT ? -0.6 : 0.8);
  } else if (wallT <= 1) {
    out.kind = 'wall';
    out.remaining = step * (1 - wallT);
    out.normalSpeed = Math.abs(vx);
    out.vx = -0.6 * vx;
  } else if (dx === 0 && dy === 0 && y === maxY) {
    // Preserve the stationary-on-floor settling case at zero gravity.
    out.kind = 'floor';
    out.normalY = -1;
  }
}

/** Scratch is allocated once per simulation backend, never per particle.
 * Individual hit positions survive the integration so effects and deferred
 * material contacts can use the actual collision, rather than final position.
 */
export interface MotionResult {
  x: number;
  y: number;
  vx: number;
  vy: number;
  hitCount: number;
  shouldSettle: boolean;
  shouldFade: boolean;
  hits: RicochetResult[];
}

export function createMotionResult(): MotionResult {
  return {
    x: 0, y: 0, vx: 0, vy: 0, hitCount: 0, shouldSettle: false, shouldFade: false,
    hits: Array.from({ length: MAX_MOTION_IMPACTS }, (): RicochetResult => ({
      x: 0, y: 0, vx: 0, vy: 0, normalSpeed: 0, kind: 'none', normalY: 0,
      materialCell: -1, remaining: 0, incomingVx: 0,
    })),
  };
}

/** Resolve successive TOIs using only the unconsumed fraction of the
 * original step. Gravity/drag were already applied by the caller; do not
 * reapply them on each rebound. A terminal landing or fade ends the motion.
 * At the bounded impact limit discard the rest rather than tunnel through.
 */
export function sweepParticleMotion(
  materialGrid: Int32Array | undefined,
  bodyGrid: Int32Array | undefined,
  cols: number, rows: number, owner: number,
  x: number, y: number, vx: number, vy: number, step: number,
  canSettle: boolean,
  out: MotionResult,
  materialOffset = 0, bodyOffset = 0,
): void {
  out.hitCount = 0;
  out.shouldSettle = false;
  out.shouldFade = false;
  let remaining = step;
  // Degenerate canvas dimensions cannot accommodate motion on that axis.
  if (cols <= 1) vx = 0;
  if (rows <= 1) vy = 0;

  for (let i = 0; i < MAX_MOTION_IMPACTS; i++) {
    const hit = out.hits[i];
    sweepFirstContact(materialGrid, bodyGrid, cols, rows, owner, x, y, vx, vy, remaining, hit, materialOffset, bodyOffset);
    x = hit.x;
    y = hit.y;
    vx = hit.vx;
    vy = hit.vy;
    if (hit.kind === 'none') break;
    out.hitCount++;
    if (!canSettle && (hit.kind === 'floor' || hit.kind === 'ceiling')) {
      out.shouldFade = true;
      break;
    }
    if (canSettle && ((hit.kind === 'floor' && Math.abs(vy) < 0.5) ||
        (hit.kind === 'material' && hit.normalY < 0 && Math.abs(vx) < 1.5 && Math.abs(vy) < 1.5))) {
      out.shouldSettle = true;
      break;
    }
    remaining = hit.remaining;
    if (!(remaining > 1e-9) || (vx === 0 && vy === 0)) break;
  }
  out.x = x;
  out.y = y;
  out.vx = vx;
  out.vy = vy;
}
