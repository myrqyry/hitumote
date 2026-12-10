import { trackCoarseSpan } from './coarseGrid';
import { Particle, ParticleState, AppSettings, MaterialType, ReactionEffect, ReactionEffectType } from '../types';
import { REFERENCE_COLORS, THEMES, DEFAULT_SETTINGS } from '../constants';
import { getTextBitmap, GLYPH_SPACING } from './textBitmaps';
import { MATERIAL_REGISTRY, getMaterialDisplayColor, DEFAULT_MATERIAL } from './materialRegistry';
import { AdvancedMaterialMapper } from './advancedMaterialMapper';
import {
    parseColorToRgb, getDensity, getMaterialProperties
} from './materialDetection';
import {
    applyReaction, handlePhaseTransitions, coolTowardAmbient, ReactionCallbacks
} from './reactionEngine';
import { spawnReactionEffect, updateReactionEffects } from './reactionEffects';
import { createLogger } from './logger';

import { evaluateCurve, getPresetCurveLUT, sampleLUT } from './curveEvaluator';
import { applyDestructStyle, burstFirework } from './destructStyles';
import { clamp, clampByte, clamp01 } from './mathUtils';
import { chanceForElapsed, framesForElapsed } from './materialTiming';
import { MAX_MATERIAL_MOTION_LIFETIME_MS, getMaterialMotionLifetimeMs } from './materialMotion';
import { isAlphaCovered } from './alphaCoverage';
import type { PhysicsWorkerSnapshot, PhysicsWorkerResult } from './physicsWorker';
import { createWorkerParticleBlock, particleTransferBuffers, WORKER_MATERIAL_SAND, WORKER_MATERIAL_GAS } from './workerParticleBlock';
import { createMotionResult, sweepParticleMotion, SURFACE_HIT_LIMIT, SURFACE_HIT_STRIDE, SWEPT_CONTACT_LIMIT, SWEPT_CONTACT_STRIDE } from './emoteRicochet';

/**
 * Computes a charge multiplier for duplicate emote boosting.
 * Capped at 3.0. Both the particle spawner (based on active duplicate count)
 * and physics engine (based on sustainDuration) use this for consistency.
 */
export function computeChargeMultiplier(
  duplicateChargeEnabled: boolean,
  boostFactor: number
): number {
  if (!duplicateChargeEnabled) return 1.0;
  return Math.min(3.0, Math.max(1.0, boostFactor));
}

// Spawn manager integrated locally (removed duplicate file)
interface SpawnedArea {
    x: number;
    y: number;
    w: number;
    h: number;
    timestamp: number;
    reservationTime: number;
}

interface Obstacle {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
}

import { 
    CompositeLayer, MaterialMap, generateMaterialMapFromLayers 
} from './particleSpawner';

const log = createLogger('physicsEngine');
const WORKER_REPLY_TIMEOUT_MS = 1000;

const isMaterialPhysicsState = (state: ParticleState): boolean =>
    state === 'destruct' || state === 'settled';

// One snapshot is in flight at a time. Its transferred backing stores come
// home in the result and are reused only after that result is consumed.
function workerBuffer(previous: ArrayBufferLike | undefined, count: number, bytesPerElement: number): ArrayBuffer {
    const required = count * bytesPerElement;
    if (previous instanceof ArrayBuffer && previous.byteLength >= required) return previous;
    const capacity = count === 0 ? 0 : 2 ** Math.ceil(Math.log2(count));
    return new ArrayBuffer(capacity * bytesPerElement);
}

export class ParticleSystem {
    particles: Particle[];
    maxParticles: number;
    freeIndices: number[];
    activeIndices: number[] = [];

    spawnedAreas: SpawnedArea[] = [];
    obstacles: Obstacle[] = [];
    
    // Grids
    gridBuffer: Int32Array | null = null;
    gridBufferRead: Int32Array | null = null; // ponytail: read-only snapshot for double-buffered grid access
    lastCols = 0;
    lastRows = 0;
    
    colGridHead: Int32Array | null = null;
    colGridNext: Int32Array | null = null;
    colGridCols = 0;
    colGridRows = 0;
    private coarseStart = 0;
    private coarseEnd = 0;
    private coarseTrack = false;

    // Reaction visual effects
    reactionEffects: ReactionEffect[] = [];
    // Ambient emission clock and round-robin cursor; no persistent extra particles.
    private ambientEmissionElapsedMs = 0;
    private ambientEmissionCursor = 0;

    // Magnetic text targets
    textMagnets: Array<{ x: number, y: number, clusterId: string, startTime: number, particleIdx?: number }> = [];

    frameCount: number = 0;
    // 3 frames at reference 60 FPS: 50ms thermal simulation clock.
    private thermalElapsedMs = 0;

    // Chain reaction budget proportional to active particle count
    private chainReactionBudget = 50;
    // Mixed contacts are resolved once on the main thread, before either
    // motion backend receives the frame's settled occupancy.
    private readonly contactSources: Int32Array;
    private contactSourceCount = 0;
    private settledContactCount = 0;
    private contactCursor = 0;
    private contactClockMs = 0;
    private readonly contactReadyAt: Float64Array;
    private impactBudget = 48;
    private contactReactionBudget = 96;
    // Deferred contacts use both slot generations and target cell coordinates.
    // Processing at the next update boundary avoids mutating the active list
    // while the main-thread motion loop is traversing it.
    private readonly pendingSweptContacts = new Float64Array(SWEPT_CONTACT_LIMIT * 8);
    private pendingSweptCount = 0;
    private readonly workerSettledGenerations: Int32Array;
    private workerContactCols = 0;
    private workerContactOffset = 0;
    // Half-open global row bands. Every occupied write expands the live
    // band, including late cellular moves and worker settlements. Clearing
    // the previous band leaves all untouched rows at the empty sentinel.
    private materialFirstRow = 0;
    private materialEndRow = 0;
    private materialReadStart = 0;
    private materialReadEnd = 0;
    private bodyFirstRow = 0;
    private bodyEndRow = 0;
    private contactEffectBudget = 16;
    private bodyGrid: Int32Array | null = null;
    private bodyGridCols = 0;
    private bodyGridActive = false;
    private readonly bodyOwners = new Map<string, number>();
    private readonly ricochet = createMotionResult();
    private surfaceEffectBudget = SURFACE_HIT_LIMIT;

    // Per-frame explosion & vortex budgets: max 2 per frame to prevent
    // event-trigger spam from tanking frame time on large particle counts.
    private explosionBudget = 2;
    private vortexBudget = 2;

    // Settings reference for spawnEffect to access effectIntensity/effectLifetime
    private currentSettings: AppSettings | null = null;

    // Optional physics Web Worker — lazy-initialized via enableWorker().
    // When active, offloads collision repulsion + position integration for destruct particles.
    // Main thread still handles reactions, effects, burn, state dispatch, chain reactions, cellular automata.
    private _physicsWorker: Worker | null = null;
    private _workerBusy = false;
    private _workerPostedAt = 0;
    private _workerRequestId = 0;
    // Elapsed wall time not yet represented by a worker physics update.
    private _workerUnsentMs = 0;
    private _workerResult: PhysicsWorkerResult | null = null;
    private _workerRecycled: PhysicsWorkerResult | null = null;
    private _workerMaterialStorage: ArrayBuffer | undefined;
    private _workerVelocityBaseline: Float64Array | undefined;
    private _workerIndexStorage: ArrayBuffer | undefined;
    private _workerGenerationStorage: ArrayBuffer | undefined;
    private _workerIndexMap: Int32Array | null = null; // maps worker array index → activeIndices pool index
    private _workerGenerationMap: Int32Array | null = null; // per-entry slot generation captured at post time
    private _slotGenerations: Int32Array; // per-slot generation, bumped on each spawn reuse to invalidate stale worker results

    // Per-frame context for hot-path grid accessors. Rebound at the start of update().
    // Avoids allocating a getGrid/setGrid closure per frame and per handleCellularAutomata call.
    private _updateCols = 0;
    private _updateRows = 0;
    private _updateGrid: Int32Array | null = null;
    private _cCols = 0;
    private _cRows = 0;

    get activeCount(): number {
        return this._activeCount;
    }
    
    private _activeCount = 0;

    // Advanced material mapper — lazy-initialized to defer 308-line module load
    private materialMapper: AdvancedMaterialMapper | null = null;

    private getMaterialMapper(): AdvancedMaterialMapper {
        if (!this.materialMapper) {
            this.materialMapper = new AdvancedMaterialMapper();
        }
        return this.materialMapper;
    }

    constructor(maxParticles: number) {
        this.maxParticles = maxParticles;
        this.particles = new Array(maxParticles);
        this.freeIndices = [];
        this._slotGenerations = new Int32Array(maxParticles);
        this.workerSettledGenerations = new Int32Array(maxParticles);
        this.contactSources = new Int32Array(maxParticles);
        this.contactReadyAt = new Float64Array(maxParticles);
        
        for (let i = 0; i < maxParticles; i++) {
            this.particles[i] = {
                x: 0, y: 0, vx: 0, vy: 0,
                sx: 0, sy: 0, tx: 0, ty: 0,
                cx: 0, cy: 0,
                color: '', alpha: 1,
                state: 'sustain', timer: 0,
                id: i,
                shape: 'square',
                material: 'sand',
                variant: 'default',
                trail: [],
                trailHead: 0,
                active: false,
                activeIndex: -1,
                density: 0, // will be set when real material is assigned
                temperature: DEFAULT_MATERIAL.temperature,
                conductivity: DEFAULT_MATERIAL.conductivity,
                viscosity: DEFAULT_MATERIAL.viscosity,
                charge: DEFAULT_MATERIAL.charge,
                magnetism: DEFAULT_MATERIAL.magnetism,
                health: DEFAULT_MATERIAL.health,
                fuel: DEFAULT_MATERIAL.fuel,
                pressure: DEFAULT_MATERIAL.pressure,
                surfaceTension: DEFAULT_MATERIAL.surfaceTension,
                bloom: DEFAULT_MATERIAL.bloom,
                colorShift: undefined
            };
            this.freeIndices.push(i);
        }

        this.enableWorker();
    }

    // Worker handles collision repulsion + material-specific destruct physics off main thread.
    enableWorker() {
        if (this._physicsWorker) return;
        try {
            const worker = new Worker(
                new URL('./physicsWorker.ts', import.meta.url),
                { type: 'module' }
            );
            worker.onmessage = (e: MessageEvent<PhysicsWorkerResult>) => {
                if (this._physicsWorker !== worker || !this._workerBusy) return;
                const result = e.data;
                // Old replies must never be associated with the new slot map.
                if (result?.requestId !== undefined && result.requestId !== this._workerRequestId) return;
                if (!this.isWorkerReplyValid(result)) {
                    log.warn('Invalid physics worker reply, using main thread');
                    this.disableWorker();
                    return;
                }
                this._workerResult = result;
                this._workerBusy = false;
            };
            const handleWorkerFailure = () => {
                if (this._physicsWorker === worker) this.disableWorker();
            };
            worker.onerror = handleWorkerFailure;
            worker.onmessageerror = handleWorkerFailure;
            this._physicsWorker = worker;
            log.info('Physics worker enabled');
        } catch {
            log.warn('Failed to create physics worker — falling back to main thread');
        }
    }

    private isWorkerReplyValid(result: PhysicsWorkerResult): boolean {
        const count = this._workerIndexMap?.length;
        if (!result || count === undefined || result.requestId !== this._workerRequestId) return false;
        return result.x instanceof Float32Array && result.x.length === count &&
            result.y instanceof Float32Array && result.y.length === count &&
            result.vx instanceof Float32Array && result.vx.length === count &&
            result.vy instanceof Float32Array && result.vy.length === count &&
            result.materialAndState instanceof Uint32Array && result.materialAndState.length === count &&
            result.shouldSettle instanceof Uint8Array && result.shouldSettle.length === count &&
            result.shouldFade instanceof Uint8Array && result.shouldFade.length === count &&
            result.shouldSplash instanceof Uint8Array && result.shouldSplash.length === count;
    }

    disableWorker() {
        if (this._physicsWorker) {
            this._physicsWorker.terminate();
            this._physicsWorker = null;
            this._workerBusy = false;
            this._workerUnsentMs = 0;
            this._workerResult = null;
            this._workerIndexMap = null;
            this._workerGenerationMap = null;
            this._workerRecycled = null;
            this._workerMaterialStorage = undefined;
            this._workerVelocityBaseline = undefined;
            this._workerIndexStorage = undefined;
            this._workerGenerationStorage = undefined;
            log.info('Physics worker disabled');
        }
    }

    dispose() {
        if (this._physicsWorker) {
            this._physicsWorker.terminate();
        }
        this._physicsWorker = null;
        this._workerBusy = false;
        this._workerUnsentMs = 0;
        this._workerResult = null;
        this._workerIndexMap = null;
        this._workerGenerationMap = null;
        this._workerRecycled = null;
        this._workerMaterialStorage = undefined;
        this._workerVelocityBaseline = undefined;
        this._workerIndexStorage = undefined;
        this._workerGenerationStorage = undefined;
    }

    /** Collect destruct particles and post snapshot to worker. No-op if worker not enabled or busy. */
    private _postWorkerSnapshot(pSize: number, _cCols: number, _cRows: number, dt = 1000 / 60): void {
        if (!this._physicsWorker) return;
        // A busy worker skips render frames. Preserve their elapsed time instead
        // of making moving particles advance by only one tick per worker reply.
        this._workerUnsentMs = Math.min(100, this._workerUnsentMs + Math.max(0, dt));
        if (this._workerBusy || this._workerResult) return;

        const idxs = this.activeIndices;
        const count = this._activeCount;
        const parts = this.particles;

        // Count destruct particles
        let destructCount = 0;
        for (let k = 0; k < count; k++) {
            if (parts[idxs[k]].state === 'destruct') destructCount++;
        }
        if (destructCount === 0) {
            this._workerUnsentMs = 0;
            return;
        }

        const previous = this._workerRecycled;
        this._workerRecycled = null;
        const returned = previous?.recycled;
        const reusableBlock = previous && previous.x.buffer === returned?.temperature.buffer &&
            previous.x.buffer === previous.shouldSettle.buffer ? previous.x.buffer : undefined;
        const {
            x, y, vx, vy, density, viscosity, surfaceTension, temperature,
            isFire, materialAndState, shouldSettle, shouldFade, shouldSplash,
        } = createWorkerParticleBlock(destructCount, reusableBlock);
        const bodyOwners = this.bodyGridActive
            ? new Int32Array(workerBuffer(returned?.bodyOwners?.buffer, destructCount, 4), 0, destructCount)
            : undefined;
        const hasMaterialColliders = this.settledContactCount > 0 || this.obstacles.length > 0;
        const surfaceHits = bodyOwners || hasMaterialColliders
            ? new Float64Array(workerBuffer(previous?.surfaceHits?.buffer, SURFACE_HIT_LIMIT * SURFACE_HIT_STRIDE, 8), 0, SURFACE_HIT_LIMIT * SURFACE_HIT_STRIDE)
            : undefined;
        const sweptContacts = hasMaterialColliders
            ? new Float64Array(workerBuffer(previous?.sweptContacts?.buffer, SWEPT_CONTACT_LIMIT * SWEPT_CONTACT_STRIDE, 8), 0, SWEPT_CONTACT_LIMIT * SWEPT_CONTACT_STRIDE)
            : undefined;
        if (hasMaterialColliders) {
            this.workerSettledGenerations.set(this._slotGenerations);
            this.workerContactCols = this._updateCols;
            this.workerContactOffset = this.materialFirstRow * this._updateCols;
        }
        this._workerIndexStorage = workerBuffer(this._workerIndexStorage, destructCount, 4);
        this._workerGenerationStorage = workerBuffer(this._workerGenerationStorage, destructCount, 4);
        const indexMap = new Int32Array(this._workerIndexStorage, 0, destructCount);
        const generationMap = new Int32Array(this._workerGenerationStorage, 0, destructCount);

        if (!this._workerVelocityBaseline || this._workerVelocityBaseline.length < destructCount * 2) {
            this._workerVelocityBaseline = new Float64Array(2 * 2 ** Math.ceil(Math.log2(destructCount)));
        }
        const baseline = this._workerVelocityBaseline;
        let wIdx = 0;
        for (let k = 0; k < count; k++) {
            const p = parts[idxs[k]];
            if (p.state !== 'destruct') continue;
            x[wIdx] = p.x;
            y[wIdx] = p.y;
            vx[wIdx] = p.vx;
            vy[wIdx] = p.vy;
            density[wIdx] = p.density;
            viscosity[wIdx] = p.viscosity;
            surfaceTension[wIdx] = p.surfaceTension;
            temperature[wIdx] = p.temperature;
            isFire[wIdx] = p.material === 'fire' ? 1 : 0;
            baseline[wIdx * 2] = p.vx;
            baseline[wIdx * 2 + 1] = p.vy;
            materialAndState[wIdx] = 2 |
                (p.material === 'sand' ? WORKER_MATERIAL_SAND : 0) |
                (p.material === 'gas' ? WORKER_MATERIAL_GAS : 0);
            indexMap[wIdx] = idxs[k];
            generationMap[wIdx] = this._slotGenerations[idxs[k]];
            if (bodyOwners) bodyOwners[wIdx] = p.alpha > 0.01 ? this.getBodyOwner(p) : -2;
            wIdx++;
        }

        this._workerIndexMap = indexMap;
        this._workerGenerationMap = generationMap;
        this._workerBusy = true;
        this._workerPostedAt = performance.now();
        const requestId = ++this._workerRequestId;
        const deltaMs = this._workerUnsentMs;
        this._workerUnsentMs = 0;

        // Build obstacle grid snapshot for worker (sentinel -5 for obstacles, -1 for empty)
        // Empty occupancy is implicit in the protocol. Retain the last
        // occupied grid buffer locally instead of transferring an empty canvas.
        if (returned?.grid.length && returned.grid.buffer instanceof ArrayBuffer) {
            this._workerMaterialStorage = returned.grid.buffer;
        }
        const materialGridOffset = hasMaterialColliders ? this.materialFirstRow * this._updateCols : 0;
        const gridLength = hasMaterialColliders
            ? Math.max(0, (this.materialEndRow - this.materialFirstRow) * this._updateCols) : 0;
        const gridSnap = new Int32Array(workerBuffer(
            gridLength ? this._workerMaterialStorage : returned?.grid.length === 0 ? returned.grid.buffer : undefined,
            gridLength, 4), 0, gridLength);
        if (gridLength && this.gridBuffer) {
            gridSnap.set(this.gridBuffer.subarray(materialGridOffset, materialGridOffset + gridLength));
            this._workerMaterialStorage = undefined;
        }

        const bodyGridOffset = this.bodyFirstRow * this._updateCols;
        const bodyGridLength = Math.max(0, (this.bodyEndRow - this.bodyFirstRow) * this._updateCols);
        const bodyGrid = bodyOwners && this.bodyGrid
            ? new Int32Array(workerBuffer(returned?.bodyGrid?.buffer, bodyGridLength, 4), 0, bodyGridLength)
            : undefined;
        if (bodyGrid) bodyGrid.set(this.bodyGrid!.subarray(bodyGridOffset, bodyGridOffset + bodyGridLength));
        const snapshot: PhysicsWorkerSnapshot = {
            requestId,
            x, y, vx, vy, density, viscosity, surfaceTension, temperature, isFire, materialAndState,
            shouldSettle, shouldFade, shouldSplash,
            bodyOwners, bodyGrid, bodyGridOffset, materialGridOffset, surfaceHits, hasMaterialColliders, sweptContacts,
            deltaMs, pSize,
            gravity: this.currentSettings?.physicsGravity ?? 0.15,
            drag: this.currentSettings?.physicsDrag ?? 0.98,
            collisionRepulsion: this.currentSettings?.collisionRepulsion ?? 0.5,
            cols: this._updateCols,
            rows: this._updateRows,
            width: this._updateCols * pSize,
            height: this._updateRows * pSize,
            grid: gridSnap,
        };

        try {
            this._physicsWorker.postMessage(snapshot, {
                transfer: particleTransferBuffers([x, gridSnap, bodyGrid, bodyOwners, surfaceHits, sweptContacts]),
            });
        } catch (error) {
            log.warn('Physics worker snapshot failed, using main thread', error);
            this.disableWorker();
        }
    }

    /** Apply worker results back to particle array. Called at start of next frame if results available. */
    private _applyWorkerResults(): void {
        if (!this._workerResult || !this._workerIndexMap || !this._workerGenerationMap) return;

        const res = this._workerResult;
        const map = this._workerIndexMap;
        const genMap = this._workerGenerationMap;
        const slotGens = this._slotGenerations;
        const parts = this.particles;
        const grid = this.gridBuffer;
        const cols = this._updateCols;
        const rows = this._updateRows;
        const pSize = 1; // pSize is always 1
        const fadeDur = this.currentSettings?.fadeDuration ?? 3;
        const pileDur = this.currentSettings?.pileDuration ?? 2;

        for (let i = 0; i < res.x.length; i++) {
            const p = parts[map[i]];
            // Discard results posted for a previous occupant of this slot (index reused after kill).
            if (!p.active || p.state !== 'destruct' || genMap[i] !== slotGens[map[i]]) continue;

            // Apply worker-computed position and velocity
            p.x = res.x[i];
            p.y = res.y[i];
            // Forces applied on intervening render frames belong to the live
            // particle, not the transferred snapshot. Keep their net impulse.
            const baseline = this._workerVelocityBaseline;
            const dx = baseline ? p.vx - baseline[i * 2] : 0;
            const dy = baseline ? p.vy - baseline[i * 2 + 1] : 0;
            p.vx = res.vx[i] + dx;
            p.vy = res.vy[i] + dy;

            // Handle settle request
            if (res.shouldSettle[i] && grid) {
                this.settleParticleWithDur(p, pileDur, pSize, cols, rows, grid, map[i]);
            }

            // Handle fade request
            if (res.shouldFade[i]) {
                p.state = 'fading';
                p.timer = fadeDur;
                p.gridCellX = undefined;
                p.gridCellY = undefined;
            }

            // Handle splash effect
            if (res.shouldSplash[i]) {
                this.spawnEffect('splash', p.x, p.y, p.color);
            }
        }

        // Fixed-size visual records keep real contact positions even when
        // the fragment continues travelling after the impact.
        if (res.surfaceHits) {
            const count = Math.min(res.surfaceHitCount ?? 0, SURFACE_HIT_LIMIT);
            for (let n = 0; n < count; n++) {
                const offset = n * SURFACE_HIT_STRIDE;
                const source = res.surfaceHits[offset];
                if (source < 0 || source >= map.length) continue;
                const p = parts[map[source]];
                if (!p.active || genMap[source] !== slotGens[map[source]]) continue;
                this.emitSurfaceImpact(p, res.surfaceHits[offset + 1], res.surfaceHits[offset + 2]);
            }
        }

        // Contacts refer to the transferred snapshot, not the mutable live
        // occupancy. Validate their original target and mover generations.
        const contactGrid = res.recycled?.grid;
        const contacts = res.sweptContacts;
        if (contacts && contactGrid && this.workerContactCols > 0) {
            const count = Math.min(res.sweptContactCount ?? 0, SWEPT_CONTACT_LIMIT);
            for (let n = 0; n < count; n++) {
                const offset = n * SWEPT_CONTACT_STRIDE;
                const source = contacts[offset];
                const cell = contacts[offset + 1];
                const target = contactGrid[cell - this.workerContactOffset];
                if (target === undefined || target < 0 || target >= this.maxParticles || !Number.isInteger(source) || source < 0 || source >= map.length) continue;
                this.queueSweptContact(map[source], genMap[source], target, this.workerSettledGenerations[target],
                    cell, this.workerContactCols, contacts[offset + 2], contacts[offset + 3]);
            }
        }
        this._workerRecycled = res;
        this._workerResult = null;
        this._workerIndexMap = null;
        this._workerGenerationMap = null;
    }

    addObstacle(id: string, x: number, y: number, w: number, h: number) {
        this.obstacles.push({ id, x, y, w, h });
    }

    removeObstacle(id: string) {
        this.obstacles = this.obstacles.filter(o => o.id !== id);
    }

    private getMaterialColor(m: MaterialType, settings: AppSettings): string {
        const customColor = getMaterialDisplayColor(m);
        if (customColor) {
            return customColor;
        }

        const theme = THEMES[settings.theme] || THEMES.vanilla;
        return theme[m] || REFERENCE_COLORS[m];
    }

    private reactionCallbacks: ReactionCallbacks = {
        getMaterialColor: (m, s) => this.getMaterialColor(m, s),
        kill: (i) => this.kill(i),
        updateMaterialProperties: (p) => this.updateMaterialProperties(p),
        spawnEffect: (type, x, y, color) => this.spawnEffect(type, x, y, color),
    };

    private contactReactionCallbacks: ReactionCallbacks = {
        ...this.reactionCallbacks,
        spawnEffect: (type, x, y, color) => {
            if (this.contactEffectBudget <= 0) return;
            this.contactEffectBudget--;
            this.spawnEffect(type, x, y, color);
        },
    };

    applyReaction(p1: Particle, p2: Particle, settings: AppSettings) {
        return applyReaction(p1, p2, settings, this.reactionCallbacks);
    }

    /** Remove only this particle's current claim, never another slot's cell. */
    private releaseSettledClaim(p: Particle): void {
        const gx = p.gridCellX;
        const gy = p.gridCellY;
        if (gx !== undefined && gy !== undefined && this.gridBuffer &&
            gx >= 0 && gx < this._updateCols && gy >= 0 && gy < this._updateRows) {
            const offset = gy * this._updateCols + gx;
            if (this.gridBuffer[offset] === p.id) this.gridBuffer[offset] = -1;
        }
        p.gridCellX = undefined;
        p.gridCellY = undefined;
    }

    private emitContactEffect(type: ReactionEffectType, p: Particle, settings: AppSettings, color?: string): void {
        if (this.contactEffectBudget <= 0) return;
        this.contactEffectBudget--;
        this.spawnEffect(type, p.x, p.y, color, settings);
    }

    updateMaterialProperties(p: Particle) {
        if (p.state === 'settled') {
            this.releaseSettledClaim(p);
            p.remainingPileMs ??= Math.max(0, p.timer);
            p.timer = Math.min(p.timer, p.remainingPileMs, getMaterialMotionLifetimeMs(p.material));
        }
        // Phase and reaction changes invalidate in-flight worker motion
        // computed using the previous material's properties.
        if (p.active) this._slotGenerations[p.id]++;
        const props = getMaterialProperties(p.material);
        p.renderColorRgb = undefined;
        p.density = getDensity(p.material); // keep cache in sync
        p.temperature = props.temperature;
        p.conductivity = props.conductivity;
        p.viscosity = props.viscosity;
        p.charge = props.charge;
        p.magnetism = props.magnetism;
        p.health = props.health;
        p.fuel = props.fuel;
        p.pressure = props.pressure;
        p.surfaceTension = props.surfaceTension;
        p.bloom = props.bloom;
        if (props.colorShift) {
            p.colorShift = { ...props.colorShift, offset: Math.random() * Math.PI * 2 };
        } else {
            p.colorShift = undefined;
        }
    }

    spawnEffect(
        type: ReactionEffectType,
        x: number,
        y: number,
        baseColor?: string,
        settingsOverride?: Pick<AppSettings, 'effectIntensity' | 'effectLifetime'>,
    ) {
        const effectSettings = settingsOverride ?? this.currentSettings;
        const intensity = effectSettings?.effectIntensity ?? 1;
        const lifetime = effectSettings?.effectLifetime ?? 1;
        return spawnReactionEffect(this.reactionEffects, type, x, y, baseColor, intensity, lifetime);
    }

    /** Emit bounded, tier-appropriate accents only after materials break apart.
     * These are visual effects, not simulation particles or collision objects. */
    private updateAmbientEmission(dt: number, settings: AppSettings): void {
        const level = settings.ambientEmissionLevel;
        if (level === 'off' || settings.paletteSize === 8 || this.activeIndices.length === 0) {
            this.ambientEmissionElapsedMs = 0;
            return;
        }
        const interval = level === 'high' ? 300 : level === 'medium' ? 650 : 1300;
        this.ambientEmissionElapsedMs = Math.min(interval, this.ambientEmissionElapsedMs + Math.max(0, dt));
        if (this.ambientEmissionElapsedMs < interval) return;
        this.ambientEmissionElapsedMs -= interval;

        const maxAmbient = level === 'high' ? 8 : level === 'medium' ? 5 : 3;
        let ambientCount = 0;
        for (const effect of this.reactionEffects) {
            if (effect.ambient) ambientCount++;
        }
        if (ambientCount >= maxAmbient || this.reactionEffects.length >= 40) return;

        const indices = this.activeIndices;
        // Incremental round-robin search: one bounded candidate per interval.
        for (let attempt = 0; attempt < Math.min(indices.length, 1024); attempt++) {
            const index = indices[this.ambientEmissionCursor++ % indices.length];
            const p = this.particles[index];
            if (!p.active || p.alpha <= 0.01 || (p.state !== 'destruct' && p.state !== 'settled')) continue;
            const tier = Math.min(p.emissionTier ?? settings.paletteSize, settings.paletteSize);
            let type: ReactionEffectType | null = null;
            if (tier >= 42 && (p.material.startsWith('magic_') || p.material === 'holy' || p.material === 'cursed' || p.material === 'void')) {
                type = 'magic_sparkle';
            } else if (tier >= 32 && (p.material === 'fire' || p.material === 'lava' || p.material === 'coal' || p.material === 'oil')) {
                type = 'embers';
            } else if (tier >= 32 && (p.material === 'wood' || p.material === 'gas' || p.material === 'fungi')) {
                type = 'smoke_plume';
            } else if (tier >= 16 && (p.material === 'water' || p.material === 'ice' || p.material === 'snow' || p.material === 'pink_juice')) {
                type = 'steam_puff';
            }
            if (!type) continue;

            // Few soft, short-lived quarter-grid effect pixels, never a new
            // physical material particle. Reaction effects retain their own budget.
            const effect = spawnReactionEffect(this.reactionEffects, type, p.x, p.y, p.color, 0.2, 0.65);
            effect.ambient = true;
            for (const part of effect.particles) {
                part.alpha *= 0.55;
                part.size = Math.min(2, part.size);
            }
            return;
        }
    }

    /** Turn an existing intact emote into its normal material destruction phase. */
    destructCluster(clusterId: string, settings: AppSettings): boolean {
        let found = false;
        for (let ai = 0; ai < this.activeIndices.length; ai++) {
            const idx = this.activeIndices[ai];
            const p = this.particles[idx];
            if (!p.active || p.clusterId !== clusterId || (p.state !== 'sustain' && p.state !== 'assemble')) continue;
            found = true;
            if (p.alpha <= 0) {
                this.kill(idx);
                ai--;
                continue;
            }
            p.x = p.tx;
            p.y = p.ty;
            p.state = 'destruct';
            p.gridCellX = undefined;
            p.gridCellY = undefined;
            p.timer = getMaterialMotionLifetimeMs(p.material);
            applyDestructStyle(p, settings, settings.animationSpeed, (type, x, y, color) => this.spawnEffect(type, x, y, color));
        }
        return found;
    }

    hasCluster(clusterId: string): boolean {
        return this.activeIndices.some(idx => this.particles[idx].active && this.particles[idx].clusterId === clusterId);
    }

    /** Drop a small, all-or-nothing sample of actual material pixels. */
    dropMaterial(material: MaterialType, x: number, y: number, w: number, h: number, settings: AppSettings): number {
        if (!MATERIAL_REGISTRY[material] || ![x, y, w, h].every(Number.isInteger)
            || x < 0 || y < 0 || w < 1 || h < 1 || w > 16 || h > 16
            || this.freeIndices.length < w * h) return 0;
        if ((this.lastCols > 0 && x + w > this.lastCols) || (this.lastRows > 0 && y + h > this.lastRows)) return 0;
        for (const idx of this.activeIndices) {
            const p = this.particles[idx];
            const px = Math.round(p.x);
            const py = Math.round(p.y);
            if (px >= x && px < x + w && py >= y && py < y + h) return 0;
        }
        for (const obstacle of this.obstacles) {
            if (x < obstacle.x + obstacle.w && x + w > obstacle.x && y < obstacle.y + obstacle.h && y + h > obstacle.y) return 0;
        }
        const color = this.getMaterialColor(material, settings);
        const spawnSettings = { ...settings, assemblyStyle: 'instant' as const };
        for (let py = y; py < y + h; py++) {
            for (let px = x; px < x + w; px++) {
                const idx = this.spawn(px, py, x + w / 2, y + h / 2, color, 1, material, 'default', settings.particleShape, spawnSettings);
                const p = this.particles[idx];
                p.state = 'destruct';
                p.timer = getMaterialMotionLifetimeMs(material);
            }
        }
        return w * h;
    }

    applyExplosion(x: number, y: number, force: number, settings?: AppSettings): boolean {
        if (this.explosionBudget <= 0) return false;
        this.explosionBudget--;
        const flash = this.spawnEffect('explosion_flash', x, y, '#ffffff', settings);
        // Trigger explosions intentionally linger longer than incidental reaction flashes.
        flash.lifetime = 500 * (settings?.effectLifetime ?? 1);
        flash.scale = 3.0 * force;

        const radius = 200 * Math.sqrt(force);
        const radiusSq = radius * radius;
        for (let ai = 0; ai < this.activeIndices.length; ai++) {
            const p = this.particles[this.activeIndices[ai]];
            if (!p.active) continue;

            const dx = p.x - x;
            const dy = p.y - y;
            const distSq = dx * dx + dy * dy;
            if (distSq >= radiusSq) continue;

            const dist = Math.sqrt(distSq) || 1;
            const push = (1.0 - dist / radius) * 15 * force;
            p.vx += (dx / dist) * push;
            p.vy += (dy / dist) * push;
            p.state = 'destruct';
            p.gridCellX = undefined;
            p.gridCellY = undefined;
        }
        return true;
    }

    applyVortex(x: number, y: number, force: number): boolean {
        if (this.vortexBudget <= 0) return false;
        this.vortexBudget--;
        for (let ai = 0; ai < this.activeIndices.length; ai++) {
            const p = this.particles[this.activeIndices[ai]];
            if (!p.active) continue;

            const dx = x - p.x;
            const dy = y - p.y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            p.vx += (dx / dist) * force;
            p.vy += (dy / dist) * force;
            p.state = 'destruct';
            p.gridCellX = undefined;
            p.gridCellY = undefined;
        }
        return true;
    }

    updateEffects(dt: number) {
        updateReactionEffects(dt, this.reactionEffects);
    }

    handlePhaseTransitions(p: Particle, settings: AppSettings) {
        const previous = p.material;
        handlePhaseTransitions(p, settings, this.reactionCallbacks);
        if (p.material === previous) return;
        if (p.material === 'ice') this.emitContactEffect('frost_crackle', p, settings);
        else if (p.material === 'gas') this.emitContactEffect('vapor_jet', p, settings);
        else if (p.material === 'water' && (previous === 'ice' || previous === 'snow')) this.emitContactEffect('splash', p, settings);
        else if (previous.startsWith('molten_') || previous === 'lava') this.emitContactEffect('spark_burst', p, settings);
    }

    spawn(tx: number, ty: number, cx: number, cy: number, color: string, alpha: number, material: MaterialType, variant: Particle['variant'], shape: 'square' | 'circle', settings: AppSettings, bloomOverride?: number, chargeMultiplier: number = 1.0): number {
        if (this.freeIndices.length === 0) return -1;

        const idx = this.freeIndices.pop()!;
        this._slotGenerations[idx]++;
        this.contactReadyAt[idx] = 0;
        const p = this.particles[idx];
        
        // Get material properties
        const matProps = getMaterialProperties(material);
        
        // Initial setup
        p.tx = tx;
        p.ty = ty;
        p.cx = cx;
        p.cy = cy;
        p.vx = 0;
        p.vy = 0;
        p.color = color;
        p.renderColorRgb = undefined;
        p.alpha = alpha;
        p.material = material;
        p.emissionTier = settings.paletteSize;
        p.variant = variant;
        p.shape = shape;
        p.trail = [];
        p.trailHead = 0;
        p.active = true;
        p.density = getDensity(material); // Cache for hot-path use (collision, cellular automata, branching)
        
        // Set enhanced physics properties with charge boosting
        // 1. Temperature: Hot things get hotter
        p.temperature = matProps.temperature > 20 
            ? matProps.temperature * chargeMultiplier 
            : matProps.temperature;

        // 2. Fuel: Explosive/burnable things get more fuel
        p.fuel = matProps.fuel * chargeMultiplier;

        // 3. Health: Solids get tougher
        p.health = matProps.health * chargeMultiplier;

        // 4. Viscosity: Charged liquids flow faster (less viscous)
        p.viscosity = matProps.viscosity / chargeMultiplier;

        p.conductivity = matProps.conductivity;
        p.charge = matProps.charge;
        p.magnetism = matProps.magnetism;
        p.pressure = matProps.pressure;
        p.surfaceTension = matProps.surfaceTension;
        p.bloom = bloomOverride !== undefined ? bloomOverride : matProps.bloom;
        if (matProps.colorShift) {
            p.colorShift = { ...matProps.colorShift, offset: Math.random() * Math.PI * 2 };
        } else {
            p.colorShift = undefined;
        }
        
        // Reset dynamic metadata
        p.clusterId = undefined;
        p.localX = undefined;
        p.localY = undefined;
        p.isAnimated = false;
        p.isBurning = false;
        p.settleCount = 0;
        p.remainingPileMs = undefined;
        p.chainReactionPotential = false;
        p.fireworkBurstPending = false;
        p.fireworkAscentMs = 0;
        
        this._activeCount++;
        p.activeIndex = this.activeIndices.length;
        this.activeIndices.push(idx);

        // Assembly Setup
        p.assemblyAngle = undefined;
        p.assemblyRadius = undefined;
        p.renderScale = undefined;
        if (settings.assemblyStyle === 'instant' || settings.assemblyDuration <= 0) {
            p.state = 'sustain';
            p.x = tx;
            p.y = ty;
            p.timer = settings.sustainDuration;
        } else {
            p.state = 'assemble';
            p.timer = settings.assemblyDuration;
            const style = settings.assemblyStyle;

            // Determine start position (sx, sy)
            if (style === 'converge') {
                p.sx = cx;
                p.sy = cy;
            } else if (style === 'fall') {
                p.sx = tx + (Math.random() - 0.5) * 50;
                p.sy = ty - 200 - Math.random() * 100;
            } else if (style === 'rise') {
                p.sx = tx + (Math.random() - 0.5) * 50;
                p.sy = ty + 200 + Math.random() * 100;
            } else if (style === 'spiral' || style === 'vortex' || style === 'orbit') {
                const angle = Math.random() * Math.PI * 2;
                const radius = style === 'orbit' ? 150 + Math.random() * 50 : 120 + Math.random() * 80;
                p.assemblyAngle = angle;
                p.assemblyRadius = radius;
                p.sx = tx + Math.cos(angle) * radius;
                p.sy = ty + Math.sin(angle) * radius;
            } else if (style === 'implode') {
                const angle = Math.random() * Math.PI * 2;
                const radius = 200 + Math.random() * 200;
                p.assemblyAngle = angle;
                p.assemblyRadius = radius;
                p.sx = tx + Math.cos(angle) * radius;
                p.sy = ty + Math.sin(angle) * radius;
            } else if (style === 'rain') {
                p.sx = tx + (Math.random() - 0.5) * 150;
                p.sy = ty - 250 - Math.random() * 150;
            } else if (style === 'slide') {
                p.sx = tx - 200 - Math.random() * 100;
                p.sy = ty + (Math.random() - 0.5) * 50;
            } else if (style === 'pop') {
                p.sx = cx;
                p.sy = cy;
                p.renderScale = 0.01;
            } else if (style === 'grid') {
                const spacing = 1 * 3;
                const gridX = (p.id % 10) - 5;
                const gridY = (Math.floor(p.id / 10) % 10) - 5;
                p.sx = tx + gridX * spacing;
                p.sy = ty + gridY * spacing;
            } else if (style === 'magnetic') {
                const angle = Math.random() * Math.PI * 2;
                const dist = 80 + Math.random() * 120;
                p.assemblyAngle = angle;
                p.assemblyRadius = dist;
                p.sx = tx + Math.cos(angle) * dist;
                p.sy = ty + Math.sin(angle) * dist;
            } else {
                // Random (Scatter)
                const angle = Math.random() * Math.PI * 2;
                const dist = 100 + Math.random() * 100;
                p.sx = tx + Math.cos(angle) * dist;
                p.sy = ty + Math.sin(angle) * dist;
            }

            // Start immediately at the first interpolated frame
            p.x = p.sx;
            p.y = p.sy;
        }
        p.gridCellX = undefined;
        p.gridCellY = undefined;
        return idx;
    }

    kill(index: number) {
        const p = this.particles[index];
        if (p.active) {
            this.releaseSettledClaim(p);
            p.active = false;
            p.trail = [];
            p.trailHead = 0;
            // Reset state to prevent timer/logic bleed if reused immediately
            p.state = 'sustain';
            p.timer = 0;
            p.gridCellX = undefined;
            p.gridCellY = undefined;
            this.freeIndices.push(index);
            this._activeCount--;
            const activeIndex = p.activeIndex;
            const lastIndex = this.activeIndices.pop();
            if (lastIndex !== undefined && activeIndex < this.activeIndices.length) {
                this.activeIndices[activeIndex] = lastIndex;
                this.particles[lastIndex].activeIndex = activeIndex;
            }
            p.activeIndex = -1;
        }
    }

    clearActiveParticles() {
        this.thermalElapsedMs = 0;
        this.ambientEmissionElapsedMs = 0;
        this.ambientEmissionCursor = 0;
        this.contactSourceCount = 0;
        this.settledContactCount = 0;
        this.contactCursor = 0;
        this.contactClockMs = 0;
        this.contactReadyAt.fill(0);
        this.pendingSweptCount = 0;
        this.bodyGridActive = false;
        this.bodyOwners.clear();
        this.activeIndices.length = 0;
        for (let i = 0; i < this.particles.length; i++) {
            const p = this.particles[i];
            if (p.active) {
                p.active = false;
                p.trail = [];
                p.trailHead = 0;
                p.state = 'sustain';
                p.timer = 0;
                p.gridCellX = undefined;
                p.gridCellY = undefined;
                p.activeIndex = -1;
                this.freeIndices.push(i);
            }
        }
        this._activeCount = 0;
        this.spawnedAreas.length = 0;
        this.obstacles.length = 0;
        this.textMagnets.length = 0;
        this.reactionEffects.length = 0;
    }

    /**
     * Hot-path grid READ accessor. Reads from gridBufferRead (snapshot at frame start)
     * to avoid read-write hazards where an earlier particle's write affects a later particle's read.
     * Returns -2 for out-of-bounds.
     */
    private getGridCell(gx: number, gy: number): number {
        if (gx < 0 || gx >= this._updateCols || gy < 0 || gy >= this._updateRows) return -2;
        return this.gridBufferRead![gy * this._updateCols + gx];
    }

    private setGridCell(gx: number, gy: number, idx: number): void {
        if (gx >= 0 && gx < this._updateCols && gy >= 0 && gy < this._updateRows) {
            this._updateGrid![gy * this._updateCols + gx] = idx;
            if (idx !== -1) {
                this.materialFirstRow = Math.min(this.materialFirstRow, gy);
                this.materialEndRow = Math.max(this.materialEndRow, gy + 1);
            }
        }
    }

    private cleanupTextMagnets(now: number, magnetLifetime: number): void {
        // In-place, allocation-free cleanup of expired magnetic text targets.
        if (this.textMagnets.length > 0) {
            let writeIdx = 0;
            for (let readIdx = 0; readIdx < this.textMagnets.length; readIdx++) {
                const m = this.textMagnets[readIdx];
                if (now - m.startTime < magnetLifetime) {
                    if (writeIdx !== readIdx) this.textMagnets[writeIdx] = m;
                    writeIdx++;
                }
            }
            this.textMagnets.length = writeIdx;
        }
    }

    private prepareSpatialGrids(pSize: number, width: number, height: number): void {
        const cols = Math.ceil(width / pSize);
        const rows = Math.ceil(height / pSize);

        if (!this.gridBuffer || this.lastCols !== cols || this.lastRows !== rows) {
            this.gridBuffer = new Int32Array(cols * rows);
            this.gridBuffer.fill(-1);
            this.lastCols = cols;
            this.lastRows = rows;
        } else if (this.materialEndRow > this.materialFirstRow) {
            this.gridBuffer.fill(-1, this.materialFirstRow * cols, this.materialEndRow * cols);
        }

        const grid = this.gridBuffer;
        const OBSTACLE_ID = -5;
        this.materialFirstRow = rows;
        this.materialEndRow = 0;

        // Rasterize Obstacles into Grid (sentinel value -5)
        for (const obs of this.obstacles) {
            const startGx = Math.floor(obs.x / pSize);
            const startGy = Math.floor(obs.y / pSize);
            const endGx = Math.ceil((obs.x + obs.w) / pSize);
            const endGy = Math.ceil((obs.y + obs.h) / pSize);

            const minX = Math.max(0, startGx);
            const maxX = Math.min(cols - 1, endGx - 1);
            const minY = Math.max(0, startGy);
            const maxY = Math.min(rows - 1, endGy - 1);

            if (minX <= maxX && minY <= maxY) {
                this.materialFirstRow = Math.min(this.materialFirstRow, minY);
                this.materialEndRow = Math.max(this.materialEndRow, maxY + 1);
                for (let y = minY; y <= maxY; y++) {
                    grid.fill(OBSTACLE_ID, y * cols + minX, y * cols + maxX + 1);
                }
            }
        }

        const cellSize = pSize * 2;
        const cCols = Math.ceil(width / cellSize);
        const cRows = Math.ceil(height / cellSize);

        if (!this.colGridHead || this.colGridCols !== cCols || this.colGridRows !== cRows) {
            this.colGridHead = new Int32Array(cCols * cRows);
            this.colGridNext = new Int32Array(this.maxParticles);
            this.colGridCols = cCols;
            this.colGridRows = cRows;
            this.colGridHead.fill(-1);
        } else if (this.coarseEnd > this.coarseStart) {
            this.colGridHead.fill(-1, this.coarseStart, this.coarseEnd);
        }
        this.coarseStart = this.colGridHead.length;
        this.coarseEnd = 0;
        this.coarseTrack = trackCoarseSpan(this.colGridHead.length, this.activeIndices.length);

        // Allocate the read snapshot; settled particles are copied after population below.
        if (!this.gridBufferRead || this.gridBufferRead.length !== grid.length) {
            this.gridBufferRead = new Int32Array(grid.length);
            this.gridBufferRead.fill(-1);
            this.materialReadStart = this.materialReadEnd = 0;
        }

        // Bind per-frame hot-path context (used by getGridCell/setGridCell and collision/cellular paths).
        // This avoids per-frame closure allocation and keeps the previous local-variable contract.
        this._updateCols = cols;
        this._updateRows = rows;
        this._updateGrid = grid;
        this._cCols = cCols;
        this._cRows = cRows;
    }

    private populateSpatialGrids(pSize: number, cellSize: number, cCols: number, cRows: number): void {
        const cols = this._updateCols;
        const rows = this._updateRows;
        const grid = this._updateGrid!;
        this.contactSourceCount = 0;
        this.settledContactCount = 0;

        for (let ai = 0; ai < this.activeIndices.length; ai++) {
            const i = this.activeIndices[ai];
            const p = this.particles[i];
            if (!p.active) continue;

            // Invisible source pixels are not physical material.
            if (p.alpha <= 0 && (p.state === 'destruct' || p.state === 'settled')) {
                this.kill(i);
                ai--;
                continue;
            }

            if (p.state === 'settled') {
                const gx = Math.floor(p.x / pSize);
                const gy = Math.floor(p.y / pSize);

                if (gx >= 0 && gx < cols && gy >= 0 && gy < rows) {
                    const offset = gy * cols + gx;
                    if (grid[offset] === -1) {
                        grid[offset] = i;
                        this.materialFirstRow = Math.min(this.materialFirstRow, gy);
                        this.materialEndRow = Math.max(this.materialEndRow, gy + 1);
                        this.settledContactCount++;
                        p.gridCellX = gx;
                        p.gridCellY = gy;
                    } else {
                        // A failed grid claim can dislodge a settled particle.
                        p.state = 'destruct';
                        p.gridCellX = undefined;
                        p.gridCellY = undefined;
                    }
                } else {
                    p.gridCellX = undefined;
                    p.gridCellY = undefined;
                }
            }

            if (p.state === 'destruct') {
                this.contactSources[this.contactSourceCount++] = i;
                const cx = Math.floor(p.x / cellSize);
                const cy = Math.floor(p.y / cellSize);
                if (cx >= 0 && cx < cCols && cy >= 0 && cy < cRows) {
                    const idx = cy * cCols + cx;
                    this.colGridNext![i] = this.colGridHead![idx];
                    this.colGridHead![idx] = i;
                }
            }
        }
        if (this.coarseTrack) {
            // Only sparse frames pay for a second pass over moving slots.
            // Dense population retains its original insertion hot loop.
            for (let n = 0; n < this.contactSourceCount; n++) {
                const p = this.particles[this.contactSources[n]];
                const cx = Math.floor(p.x / cellSize);
                const cy = Math.floor(p.y / cellSize);
                if (!(cx >= 0 && cy >= 0 && cx < cCols && cy < cRows)) continue;
                const cell = cy * cCols + cx;
                if (cell < this.coarseStart) this.coarseStart = cell;
                if (cell >= this.coarseEnd) this.coarseEnd = cell + 1;
            }
        } else if (this.contactSourceCount > 0) {
            this.coarseStart = 0;
            this.coarseEnd = this.colGridHead!.length;
        }
    }

    /** Rasterize visible intact emote bodies, independently of material occupancy. */
    private prepareEmoteBodyGrid(
        dt: number,
        settings: AppSettings,
        clusterPixelData: Map<string, { pixels: Uint8ClampedArray; w: number; h: number; origW?: number; origH?: number }> | undefined,
    ): void {
        this.bodyGridActive = false;
        this.bodyOwners.clear();
        if (this.contactSourceCount === 0) return;
        const cols = this._updateCols;
        const rows = this._updateRows;
        for (let ai = 0; ai < this.activeIndices.length; ai++) {
            const p = this.particles[this.activeIndices[ai]];
            if (!p.active || !p.clusterId ||
                (p.state !== 'assemble' && p.state !== 'sustain') ||
                (p.state === 'sustain' && p.timer <= dt) ||
                (p.renderScale ?? 1) < 0.5) continue;
            // The renderer has already sampled the next animation frame into
            // clusterPixelData. Use its current coverage, not last tick's alpha.
            if (p.state === 'sustain' && p.isAnimated) this.refreshAnimatedAppearance(p, clusterPixelData, settings);
            if (p.alpha <= 0.01) continue;
            const gx = Math.floor(p.x);
            const gy = Math.floor(p.y);
            if (gx < 0 || gx >= cols || gy < 0 || gy >= rows) continue;
            if (!this.bodyGridActive) {
                // Clear on first use, including after several body-free frames.
                // Shape changes with equal area still require the old stride.
                if (!this.bodyGrid || this.bodyGrid.length !== cols * rows || this.bodyGridCols !== cols) {
                    this.bodyGrid = new Int32Array(cols * rows);
                } else {
                    this.bodyGrid.fill(0, this.bodyFirstRow * cols, this.bodyEndRow * cols);
                }
                this.bodyGridCols = cols;
                this.bodyFirstRow = rows;
                this.bodyEndRow = 0;
                this.bodyGridActive = true;
            }
            let owner = this.bodyOwners.get(p.clusterId);
            if (owner === undefined) {
                owner = this.bodyOwners.size + 1;
                this.bodyOwners.set(p.clusterId, owner);
            }
            this.bodyFirstRow = Math.min(this.bodyFirstRow, gy);
            this.bodyEndRow = Math.max(this.bodyEndRow, gy + 1);
            const cell = gy * cols + gx;
            const previous = this.bodyGrid![cell];
            this.bodyGrid![cell] = previous === 0 || previous === owner ? owner : -1;
        }
    }

    private getBodyOwner(p: Particle): number {
        return p.clusterId ? this.bodyOwners.get(p.clusterId) ?? 0 : 0;
    }

    private emitSurfaceImpact(p: Particle, x: number, y: number): void {
        if (this.surfaceEffectBudget <= 0) return;
        this.surfaceEffectBudget--;
        this.spawnEffect(p.density > 0 && p.density < 3 ? 'splash' : 'dust_scatter', x, y, p.color);
    }

    /**
     * Resolve adjacent moving/settled pairs against live occupancy before
     * taking the worker snapshot. A reverse rule is tried only if the forward
     * direction has no applicable rule (not after a failed chance roll).
     * This preserves asymmetric chemistry without double-applying it.
     */
    private handleSettledContacts(settings: AppSettings, dt: number): void {
        const grid = this._updateGrid!;
        const cols = this._updateCols;
        const rows = this._updateRows;
        const count = this.contactSourceCount;
        if (count === 0 || this.settledContactCount === 0) return;
        const start = this.contactCursor % count;
        let n = 0;
        // Rotating starting point prevents a dense pile from monopolizing the
        // bounded chemistry work. Unvisited contacts can run next update.
        for (; n < count && this.contactReactionBudget > 0; n++) {
            const p = this.particles[this.contactSources[(start + n) % count]];
            if (!p.active || p.state !== 'destruct' || p.alpha <= 0.01 || p.timer <= dt || this.contactReadyAt[p.id] > this.contactClockMs) continue;
            const gx = Math.floor(p.x);
            const gy = Math.floor(p.y);
            if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) continue;

            const speedSq = p.vx * p.vx + p.vy * p.vy;
            let impactTarget: Particle | undefined;
            let bestApproach = 0;
            let reacted = false;

            for (let y = Math.max(0, gy - 1); y <= Math.min(rows - 1, gy + 1) && !reacted; y++) {
                for (let x = Math.max(0, gx - 1); x <= Math.min(cols - 1, gx + 1); x++) {
                    const id = grid[y * cols + x];
                    if (id < 0 || id === p.id) continue;
                    const other = this.particles[id];
                    if (!other.active || other.state !== 'settled' || other.alpha <= 0.01 ||
                        other.timer <= dt || (other.remainingPileMs ?? other.timer) <= dt) continue;
                    const dx = other.x - p.x;
                    const dy = other.y - p.y;
                    const distanceSq = dx * dx + dy * dy;
                    if (distanceSq > 2.25) continue;
                    if (this.tryContactReaction(p, other, settings, true)) {
                        reacted = true;
                        break;
                    }
                    // Rigid solids remain supports; only a sufficiently hard,
                    // approaching moving pixel can disturb a loose pile.
                    if (this.impactBudget <= 0 || speedSq < 4 || p.density <= 0 ||
                        other.density <= 0 || other.viscosity >= 100000) continue;
                    const approach = distanceSq < 0.01
                        ? Math.sqrt(speedSq) : (p.vx * dx + p.vy * dy) / Math.sqrt(distanceSq);
                    const strength = approach * p.density / Math.max(1, other.density);
                    if (strength >= 2.5 && strength > bestApproach) {
                        bestApproach = strength;
                        impactTarget = other;
                    }
                }
            }

            if (reacted || !impactTarget) continue;
            this.wakeSettledParticle(p, impactTarget, bestApproach, p.vx, settings, true);
        }
        this.contactCursor = (start + n) % count;
    }

    private tryContactReaction(p: Particle, other: Particle, settings: AppSettings, registerMoving: boolean): boolean {
        if (this.contactReactionBudget <= 0) return false;
        if (!applyReaction(p, other, settings, this.contactReactionCallbacks) &&
            !applyReaction(other, p, settings, this.contactReactionCallbacks)) return false;
        this.contactReadyAt[p.id] = this.contactClockMs + 50;
        this.contactReactionBudget--;
        if (registerMoving && other.active && other.state === 'destruct') this.addMovingCollisionCell(other);
        return true;
    }

    private wakeSettledParticle(p: Particle, target: Particle, strength: number, incomingVx: number,
        settings: AppSettings, registerMoving: boolean): void {
        this.impactBudget--;
        this.releaseSettledClaim(target);
        target.remainingPileMs ??= Math.max(0, target.timer);
        target.timer = Math.min(target.timer, target.remainingPileMs, getMaterialMotionLifetimeMs(target.material));
        target.state = 'destruct';
        if (registerMoving) this.addMovingCollisionCell(target);
        target.settleCount = 0;
        target.vx = Math.max(-3, Math.min(3, incomingVx * 0.45));
        target.vy = -Math.min(3, Math.max(0.8, strength * 0.35));
        this._slotGenerations[target.id]++;
        this._slotGenerations[p.id]++;
        p.vx *= 0.85;
        p.vy *= 0.85;
        this.emitContactEffect(target.density < 3 ? 'splash' : 'dust_scatter', target, settings, target.color);
    }

    private queueSweptContact(source: number, sourceGeneration: number, target: number, targetGeneration: number,
        cell: number, cols: number, normalSpeed: number, incomingVx: number): void {
        if (this.pendingSweptCount >= SWEPT_CONTACT_LIMIT || source === target || target < 0) return;
        const offset = this.pendingSweptCount++ * 8;
        const records = this.pendingSweptContacts;
        records[offset] = source;
        records[offset + 1] = sourceGeneration;
        records[offset + 2] = target;
        records[offset + 3] = targetGeneration;
        records[offset + 4] = cell % cols;
        records[offset + 5] = Math.floor(cell / cols);
        records[offset + 6] = normalSpeed;
        records[offset + 7] = incomingVx;
    }

    private applySweptContacts(settings: AppSettings, dt: number): void {
        const records = this.pendingSweptContacts;
        const count = this.pendingSweptCount;
        this.pendingSweptCount = 0;
        for (let n = 0; n < count; n++) {
            const offset = n * 8;
            const p = this.particles[records[offset]];
            const target = this.particles[records[offset + 2]];
            if (!p?.active || !target?.active || p.state !== 'destruct' || target.state !== 'settled' ||
                this._slotGenerations[p.id] !== records[offset + 1] ||
                this._slotGenerations[target.id] !== records[offset + 3] ||
                Math.floor(target.x) !== records[offset + 4] || Math.floor(target.y) !== records[offset + 5] ||
                p.alpha <= 0.01 || target.alpha <= 0.01 || p.timer <= dt ||
                target.timer <= dt || (target.remainingPileMs ?? target.timer) <= dt ||
                this.contactReadyAt[p.id] > this.contactClockMs) continue;
            if (this.tryContactReaction(p, target, settings, false)) continue;
            if (this.impactBudget <= 0 || p.density <= 0 || target.density <= 0 || target.viscosity >= 100000) continue;
            const strength = records[offset + 6] * p.density / Math.max(1, target.density);
            if (strength >= 2.5) this.wakeSettledParticle(p, target, strength, records[offset + 7], settings, false);
        }
    }

    // Called only for previously settled targets during the contact pass.
    private addMovingCollisionCell(p: Particle): void {
        const cx = Math.floor(p.x / 2);
        const cy = Math.floor(p.y / 2);
        if (cx >= 0 && cy >= 0 && cx < this._cCols && cy < this._cRows) {
            const cell = cy * this._cCols + cx;
            this.colGridNext![p.id] = this.colGridHead![cell];
            this.colGridHead![cell] = p.id;
            // A late wake can be the first insertion in an empty frame.
            if (cell < this.coarseStart) this.coarseStart = cell;
            if (cell >= this.coarseEnd) this.coarseEnd = cell + 1;
        }
    }

    private updateTemperatureAndPhaseTransitions(
        grid: Int32Array,
        cols: number,
        rows: number,
        pSize: number,
        settings: AppSettings,
        dt: number
    ): void {
        // The prior every-third-rendered-frame schedule was 20 thermal ticks/s
        // only at 60 FPS. Accumulate elapsed time for the same 50ms physics
        // cadence at 30, 60, 120 FPS and in regular animation frame jitter.
        // Catch up at most five ticks to bound work after tab suspension.
        const stepMs = 50;
        this.thermalElapsedMs = Math.min(5 * stepMs, this.thermalElapsedMs +
            (Number.isFinite(dt) ? Math.max(0, dt) : 0));
        const steps = Math.floor((this.thermalElapsedMs + 1e-7) / stepMs);
        this.thermalElapsedMs = Math.max(0, this.thermalElapsedMs - steps * stepMs);
        for (let tick = 0; tick < steps; tick++) {
            for (let ai = 0; ai < this.activeIndices.length; ai++) {
                const i = this.activeIndices[ai];
                const p = this.particles[i];
                if (!p.active || !isMaterialPhysicsState(p.state)) continue;
                if (p.conductivity <= 0) continue;

                const gx = Math.floor(p.x / pSize);
                const gy = Math.floor(p.y / pSize);
                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        if (dx === 0 && dy === 0) continue;
                        const nx = gx + dx;
                        const ny = gy + dy;
                        if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
                        const neighborIdx = grid[ny * cols + nx];
                        if (neighborIdx < 0 || neighborIdx >= this.maxParticles) continue;
                        const neighbor = this.particles[neighborIdx];
                        if (!neighbor.active || neighbor === p || !isMaterialPhysicsState(neighbor.state)) continue;
                        const tempDiff = p.temperature - neighbor.temperature;
                        const heatTransfer = tempDiff * p.conductivity * neighbor.conductivity * 0.1;
                        p.temperature -= heatTransfer;
                        neighbor.temperature += heatTransfer;
                    }
                }
            }

            // Cooling and phase threshold checks are per particle, not
            // contingent on encountering another occupied grid cell.
            for (let ai = 0; ai < this.activeIndices.length; ai++) {
                const p = this.particles[this.activeIndices[ai]];
                if (!p.active || !isMaterialPhysicsState(p.state)) continue;
                coolTowardAmbient(p);
                this.handlePhaseTransitions(p, settings);
            }
        }
    }

    private applyBurnSystem(p: Particle, dt: number): void {
        // Defensive guard: the update dispatcher normally exits before this
        // method for presentation-only assembly/sustain states.
        if (p.state === 'assemble' || p.state === 'sustain') return;

        const def = MATERIAL_REGISTRY[p.material];
        if (def?.burn && p.fuel > 0) {
            if (p.isBurning) {
                const fuelConsumed = Math.min(p.fuel, framesForElapsed(dt));
                p.fuel -= fuelConsumed;
                p.temperature += 2 * fuelConsumed;
                if (Math.random() < chanceForElapsed(0.1, dt)) {
                    this.spawnEffect('embers', p.x, p.y, def.fireColor || 'rgb(255, 150, 50)');
                }
                if (p.fuel <= 0) {
                    const burnInto = def.burnInto || 'gas';
                    p.material = burnInto;
                    // Color is intentionally not overridden here (see original comment).
                    this.updateMaterialProperties(p);
                    p.isBurning = false;
                    p.state = 'destruct'; // Wake up for physics
                    p.gridCellX = undefined;
                    p.gridCellY = undefined;
                }
            } else if (p.temperature > 400) {
                if (Math.random() < chanceForElapsed(def.burn, dt)) p.isBurning = true;
            }
      }
    }

    private handleChainReactions(
        p: Particle,
        i: number,
        cellSize: number,
        pSize: number,
        cCols: number,
        cRows: number,
        settings: AppSettings
    ): void {
        if (this.chainReactionBudget <= 0 || !p.chainReactionPotential || Math.random() >= 0.1) return;

        const cx = Math.floor(p.x / cellSize);
        const cy = Math.floor(p.y / cellSize);
        // chainRadius = 2 (5x5 neighborhood of collision-grid cells).
        // Combined with the per-frame chainReactionBudget (reset to max(20, min(200, maxParticles*0.005)) ~0.5% of particles),
        // this keeps the O(n²) potential work bounded and frame-time safe for 60fps OBS overlay.
        const chainRadius = 2;
        // maxChainDist = (2*pSize)² so reactions only affect particles within roughly two particle diameters.
        const maxChainDist = pSize * pSize * 4;

        for (let ny = cy - chainRadius; ny <= cy + chainRadius && this.chainReactionBudget > 0; ny++) {
            for (let nx = cx - chainRadius; nx <= cx + chainRadius && this.chainReactionBudget > 0; nx++) {
                if (nx >= 0 && nx < cCols && ny >= 0 && ny < cRows) {
                    let nIdx = this.colGridHead![ny * cCols + nx];
                    while (nIdx !== -1 && this.chainReactionBudget > 0) {
                        if (nIdx !== i) {
                            const other = this.particles[nIdx];
                            const dx = p.x - other.x;
                            const dy = p.y - other.y;
                            const distSq = dx*dx + dy*dy;

                            if (distSq < maxChainDist && other.state === 'destruct' && !other.chainReactionPotential) {
                                other.chainReactionPotential = true;
                                const angle = Math.random() * Math.PI * 2;
                                const chainForce = settings.destructForce * 0.3;
                                other.vx += Math.cos(angle) * chainForce;
                                other.vy += Math.sin(angle) * chainForce - settings.destructForce * 0.2;
                                this.spawnEffect('spark_burst', other.x, other.y, other.color);
                                this.chainReactionBudget--;
                            }
                        }
                        nIdx = this.colGridNext![nIdx];
                    }
                }
            }
        }
    }

    private applyDestructPhysics(
        p: Particle,
        i: number,
        cellSize: number,
        pSize: number,
        cCols: number,
        cRows: number,
        cols: number,
        rows: number,
        grid: Int32Array,
        g: number,
        drag: number,
        fadeDur: number,
        pileDur: number,
        physicsStep: number
    ): void {
        // Enhanced material-specific behaviors
        // Use cached density (baked at spawn / material change)
        const d1 = p.density;
        const isLiquid = d1 > 0 && d1 < 3;
        const isGas = d1 <= 0 && p.material !== 'fire';
        const isPowder = this.isPowder(p);

        if (p.material === 'fire') {
            // Enhanced fire with fuel consumption and temperature
            const tempFactor = p.temperature / 800; // Max fire temp
            p.vy -= g * 1.2 * tempFactor;
            p.vx += (Math.random() - 0.5) * 1.5 * tempFactor;
            if (Math.random() < 0.1) p.vy -= 1;
        } else if (isGas) {
            // Enhanced gas behavior with temperature effects
            const tempFactor = Math.max(0.1, p.temperature / 20); // Room temp = 20°C

            if (p.material === 'gas') {
                const cx = Math.floor(p.x / cellSize);
                const cy = Math.floor(p.y / cellSize);
                let nearFire = false;
                for (let ny = cy - 1; ny <= cy + 1; ny++) {
                    for (let nx = cx - 1; nx <= cx + 1; nx++) {
                        if (nx >= 0 && nx < cCols && ny >= 0 && ny < cRows) {
                            let nIdx = this.colGridHead![ny * cCols + nx];
                            while (nIdx !== -1) {
                                if (nIdx !== i) {
                                    const other = this.particles[nIdx];
                                    if (other.active && other.material === 'fire') {
                                        nearFire = true;
                                        break;
                                    }
                                }
                                nIdx = this.colGridNext![nIdx];
                            }
                        }
                        if (nearFire) break;
                    }
                    if (nearFire) break;
                }

                if (nearFire) {
                    p.vy -= g * 0.8 * tempFactor;
                } else {
                    p.vy -= g * 0.5 * tempFactor;
                }
                p.vx += (Math.random() - 0.5) * 0.5 * tempFactor;
            } else {
                // Other gases
                p.vy -= g * 0.3 * tempFactor;
                p.vx += (Math.random() - 0.5) * 0.3 * tempFactor;
            }
        } else if (isLiquid) {
            // Enhanced liquid physics with viscosity
            const viscosityFactor = Math.max(0.1, 1 / (1 + (p.viscosity || 1) * 0.0001));
            const isUnsupported = this.getGridCell(Math.floor(p.x / pSize), Math.floor((p.y + pSize) / pSize)) === -1;

            if (isUnsupported) {
                p.vy += g; // free-fall acceleration does not depend on viscosity
            } else {
                // Horizontal flow with viscosity and surface tension
                const left = this.getGridCell(Math.floor((p.x - pSize) / pSize), Math.floor(p.y / pSize)) === -1;
                const right = this.getGridCell(Math.floor((p.x + pSize) / pSize), Math.floor(p.y / pSize)) === -1;

                // Higher surface tension = more cohesive = less spread chance
                const spreadChance = Math.max(0.05, 1.0 - (p.surfaceTension || 0));

                if (Math.random() < spreadChance) {
                    if (left || right) {
                        const dir = (left && right) ? (Math.random() > 0.5 ? -1 : 1) : (left ? -1 : 1);
                        p.vx += dir * 0.5 * viscosityFactor;
                    }
                }
            }
                } else if (isPowder) {
                    // Enhanced powder physics
                    p.vy += g;

            // Powder dispersion based on material
            if (p.material === 'sand') {
                // Sand piles and flows
                if (this.getGridCell(Math.floor(p.x / pSize), Math.floor((p.y + pSize) / pSize)) === -1) {
                    // Fall straight
                } else {
                    // Try to spread
                    const l = this.getGridCell(Math.floor((p.x - pSize) / pSize), Math.floor((p.y + pSize) / pSize)) === -1;
                    const r = this.getGridCell(Math.floor((p.x + pSize) / pSize), Math.floor((p.y + pSize) / pSize)) === -1;
                    if (l && r) {
                        const dir = Math.random() > 0.5 ? -1 : 1;
                        p.vx += dir * 0.5;
                        p.vy += 0.5;
                    } else if (l) {
                        p.vx -= 0.5;
                        p.vy += 0.5;
                    } else if (r) {
                        p.vx += 0.5;
                        p.vy += 0.5;
                    }
                }
            }
                } else {
                    // Solids
                    p.vy += g;
                }

        // Viscosity determines internal flow (above), not airborne drag.
        // Applying viscosity to free-flight velocity made rigid rock and
        // diamond fall slower than sand, and honey hover unnaturally.
        p.vx *= drag;
        p.vy *= drag;

        // Continue through the unconsumed part of the update after each
        // impact, with the same bounded solver in both physics backends.
        sweepParticleMotion(
            this.settledContactCount > 0 || this.obstacles.length > 0 ? this.gridBufferRead! : undefined,
            this.bodyGridActive ? this.bodyGrid! : undefined,
            cols, rows, p.alpha > 0.01 ? this.getBodyOwner(p) : -2,
            p.x, p.y, p.vx, p.vy, physicsStep, p.density > 0, this.ricochet
        );
        const motion = this.ricochet;
        p.x = motion.x;
        p.y = motion.y;
        p.vx = motion.vx;
        p.vy = motion.vy;

        for (let n = 0; n < motion.hitCount; n++) {
            const hit = motion.hits[n];
            if (hit.materialCell >= 0 && hit.normalSpeed >= 2) {
                const targetId = this.gridBufferRead![hit.materialCell];
                if (targetId >= 0) this.queueSweptContact(p.id, this._slotGenerations[p.id], targetId,
                    this._slotGenerations[targetId], hit.materialCell, cols, hit.normalSpeed, hit.incomingVx);
            }
            if ((hit.kind === 'body' || hit.kind === 'material') && hit.normalSpeed >= 3) {
                this.emitSurfaceImpact(p, hit.x, hit.y);
            }
        }
        if (motion.shouldFade) {
            p.state = 'fading';
            p.timer = fadeDur;
        } else if (motion.shouldSettle) {
            this.settleParticleWithDur(p, pileDur, pSize, cols, rows, grid, i);
        }

        // Expiration is applied in shared state dispatch for both physics paths.
    }

    private handleAssemble(p: Particle, settings: AppSettings, assemblyDur: number, sustainDur: number): void {
        const totalDur = assemblyDur;
        if (p.timer <= 0 || totalDur <= 0) {
            p.x = p.tx;
            p.y = p.ty;
            p.state = 'sustain';
            p.timer = Math.max(100, sustainDur); // Ensure at least 100ms
            p.vx = 0;
            p.vy = 0;
            p.renderScale = undefined;
        } else {
            const progress = clamp01(1 - (p.timer / totalDur));
            const t = progress * progress * (3 - 2 * progress);

            const assemblyStyle = settings.assemblyStyle;
            if ((assemblyStyle === 'spiral' || assemblyStyle === 'vortex' || assemblyStyle === 'orbit') &&
                p.assemblyAngle !== undefined && p.assemblyRadius !== undefined) {
                const rotations = assemblyStyle === 'vortex' ? 3 : assemblyStyle === 'spiral' ? 2 : 1;
                const angle = p.assemblyAngle + progress * rotations * Math.PI * 2;
                const radius = (1 - progress) * p.assemblyRadius;
                p.x = p.tx + Math.cos(angle) * radius;
                p.y = p.ty + Math.sin(angle) * radius;
            } else if (assemblyStyle === 'magnetic' &&
                p.assemblyAngle !== undefined && p.assemblyRadius !== undefined) {
                // A curved attraction path: the radial distance decays while the
                // particle swings around the attractor, unlike generic scatter.
                const radius = p.assemblyRadius * (1 - t);
                const angle = p.assemblyAngle + Math.sin(progress * Math.PI) * 0.9;
                p.x = p.tx + Math.cos(angle) * radius;
                p.y = p.ty + Math.sin(angle) * radius;
            } else if (assemblyStyle === 'converge') {
                // Stagger individual pixels instead of scaling the whole image
                // in lockstep. Monotone easing avoids crossing the target grid.
                const phase = (Math.imul(p.id + 1, 2654435761) >>> 0) / 4294967296;
                const delay = phase * 0.28;
                const u = clamp01((progress - delay) / (1 - delay));
                const eased = u * u * (3 - 2 * u);
                p.x = p.sx + (p.tx - p.sx) * eased;
                p.y = p.sy + (p.ty - p.sy) * eased;
            } else if (assemblyStyle === 'pop') {
                p.x = p.sx + (p.tx - p.sx) * t;
                p.y = p.sy + (p.ty - p.sy) * t;
                p.renderScale = Math.max(0.01, t);
            } else if (assemblyStyle === 'implode') {
                const easeIn = progress * progress;
                p.x = p.sx + (p.tx - p.sx) * easeIn;
                p.y = p.sy + (p.ty - p.sy) * easeIn;
            } else {
                p.x = p.sx + (p.tx - p.sx) * t;
                p.y = p.sy + (p.ty - p.sy) * t;
            }
        }
    }

    private refreshAnimatedAppearance(
        p: Particle,
        clusterPixelData: Map<string, { pixels: Uint8ClampedArray; w: number; h: number; origW?: number; origH?: number }> | undefined,
        settings: AppSettings,
    ): void {
        // Animation re-sampling during sustain phase (skip for static emotes to improve perf and prevent clipping bugs)
        if (p.clusterId && clusterPixelData && p.isAnimated) {
            const data = clusterPixelData.get(p.clusterId);
            if (data && p.localX !== undefined && p.localY !== undefined && data.origW && data.origH) {
                // Map original particle-local coordinates into the sampled canvas space.
                // With padded dimensions data.origW = data.w * sampleScale, so
                // (localX / origW) * w = localX / sampleScale (exact integer division).
                const sx = data.w > 0 ? Math.floor(p.localX / (data.origW / data.w)) : 0;
                const sy = data.h > 0 ? Math.floor(p.localY / (data.origH / data.h)) : 0;

                // Bounds check for safety during resolution changes
                if (sx >= 0 && sx < data.w && sy >= 0 && sy < data.h) {
                    const idx = (sy * data.w + sx) * 4;
                    const r = data.pixels[idx];
                    const g = data.pixels[idx + 1];
                    const b = data.pixels[idx + 2];
                    const a = data.pixels[idx + 3];

                    // Represent source alpha as deterministic particle coverage.
                    // Using the same grid mask across frames avoids random edge sparkle.
                    p.alpha = isAlphaCovered(a, sx, sy, settings.transparencyThreshold) ? 1 : 0;

                    if (p.alpha > 0) {
                        // ImageData contains *straight* (unassociated) RGBA.
                        // Dividing RGB by alpha here blows out translucent frames.
                        p.color = `rgb(${r},${g},${b})`;
                    }
                }
            }
        }

    }

    private handleSustainTransition(
        p: Particle,
        clusterPixelData: Map<string, { pixels: Uint8ClampedArray; w: number; h: number; origW?: number; origH?: number }> | undefined,
        settings: AppSettings,
        animSpeed: number
    ): void {
        this.refreshAnimatedAppearance(p, clusterPixelData, settings);

        // Missing/expired animation frames are a rendering-data concern, not
        // an emote lifetime signal. Sustain is controlled by the physics timer.
        // Otherwise a delayed/failed frame lookup detonates an emote on the
        // same update it finishes assembling.
        if (p.timer <= 0) {
            // Keep transparent reserved positions only while animation can reveal them.
            if (p.alpha <= 0) {
                this.kill(p.id);
                return;
            }
            p.state = 'destruct';
            p.gridCellX = undefined;
            p.gridCellY = undefined;
            p.timer = getMaterialMotionLifetimeMs(p.material);
            applyDestructStyle(p, settings, animSpeed, (type, x, y, color) => this.spawnEffect(type, x, y, color));
        }
    }

    private handleFading(p: Particle, i: number, g: number, fadeDur: number, height: number, settings: AppSettings, physicsStep: number, drag: number, opacityLUT?: Float32Array, velocityLUT?: Float32Array): boolean {
        // An airborne pixel must not hang in space for a long user-configured
        // fade. Settled material keeps its configured remain/fade behavior.
        const airborne = p.remainingPileMs === undefined;
        const duration = airborne ? Math.min(fadeDur, 1000) : fadeDur;
        if (airborne) p.timer = Math.min(p.timer, duration);
        const fadeProgress = duration > 0
          ? clamp01(1 - p.timer / duration)
          : 1;

        // Curve-based opacity
        p.alpha = Math.max(0, opacityLUT ? sampleLUT(opacityLUT, fadeProgress) : evaluateCurve(settings.fadeOpacityCurve, fadeProgress, 1, 0));

        // Material pixels occupy one full simulation cell until removed.
        // Effect particles have their own, finer-grained renderer.
        p.renderScale = 1;

        // The velocity curve is for particles that have already settled.
        // Applying it every frame to an airborne particle continuously
        // erases gravitational acceleration, creating floating specks.
        if (!airborne) {
            const velocityMul = velocityLUT ? sampleLUT(velocityLUT, fadeProgress) : evaluateCurve(settings.velocityCurve, fadeProgress, 1, 0);
            p.vx *= velocityMul;
            p.vy *= velocityMul;
        }

        // Continue ballistic motion during the fade. Formerly this was a
        // near-static 0.1*g drift that left tiny pixels hovering in midair.
        // Gases rise; unsupported solids/liquids keep falling.
        const direction = p.density <= 0 ? -0.5 : 1;
        p.vy += g * physicsStep * direction;
        p.vy *= drag;
        p.vx *= drag;
        p.x += p.vx * physicsStep;
        p.y = clamp(0, height - 1, p.y + p.vy * physicsStep);
        if (p.timer <= 0 || p.alpha <= 0) {
            this.kill(i);
            return true;
        }
        return false;
    }

    private handleColorShift(p: Particle, now: number): void {
        if (!p.colorShift || p.state === 'assemble' || p.state === 'sustain') return;

        const shift = Math.sin(now * 0.01 * p.colorShift.frequency + p.colorShift.offset) * p.colorShift.amplitude;
        // Reuse cached RGB; only re-parse when the source string changes.
        // Cache the unshifted source until an external animation/material updates it.
        const cached = p.renderColorRgb;
        const base = cached && cached.source === p.color && cached.baseRgb
            ? cached.baseRgb
            : parseColorToRgb(p.color);
        const r = Math.round(clampByte(base.r + shift));
        const g = Math.round(clampByte(base.g + shift));
        const b = Math.round(clampByte(base.b + shift));
        p.color = 'rgb(' + r + ',' + g + ',' + b + ')';
        p.renderColorRgb = { source: p.color, r, g, b, baseRgb: base };
    }

    private handleReactions(
        p: Particle,
        pSize: number,
        cols: number,
        rows: number,
        grid: Int32Array,
        settings: AppSettings
    ): void {
        const gx = Math.floor(p.x / pSize);
        const gy = Math.floor(p.y / pSize);
        if (gx < 0 || gx >= cols || gy < 0 || gy >= rows) return;

        // Check only 1 random neighbor per frame for performance (O(1) instead of full 3x3).
        const dx = Math.floor(Math.random() * 3) - 1;
        const dy = Math.floor(Math.random() * 3) - 1;
        if (dx === 0 && dy === 0) return;

        const nx = gx + dx;
        const ny = gy + dy;
        if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) return;

        const targetIdx = grid[ny * cols + nx];
        if (targetIdx < 0 || targetIdx >= this.maxParticles) return;

        const other = this.particles[targetIdx];
        if (other.active && other.state === 'settled' && other.alpha > 0.01 &&
            other.timer > 0 && Math.floor(other.x / pSize) === nx && Math.floor(other.y / pSize) === ny) {
            this.applyReaction(p, other, settings);
        }
    }

    private handleMagneticTextAttraction(p: Particle, i: number, settings: AppSettings): void {
        const magneticForce = settings.textMagneticForce ?? 0.8;
        if (magneticForce <= 0) return;
        let bestMagnetIdx = -1;
        // 10000 = 100px squared search radius (particles only consider magnets within ~100px).
        let bestDistSq = 10000;

        for (let m = 0; m < this.textMagnets.length; m++) {
            const magnet = this.textMagnets[m];
            if (magnet.particleIdx !== undefined) continue; // Occupied

            const dx = magnet.x - p.x;
            const dy = magnet.y - p.y;
            const d2 = dx * dx + dy * dy;
            if (d2 < bestDistSq) {
                bestDistSq = d2;
                bestMagnetIdx = m;
            }
        }

        if (bestMagnetIdx === -1) return;

        const magnet = this.textMagnets[bestMagnetIdx];
        const dx = magnet.x - p.x;
        const dy = magnet.y - p.y;
        const dist = Math.sqrt(bestDistSq);

        // dist < 3: snap distance (pixels) — once close enough, lock the particle to the magnet and switch to sustain.
        if (dist < 3) {
            p.x = magnet.x;
            p.y = magnet.y;
            p.vx = 0;
            p.vy = 0;
            p.state = 'sustain';
            p.timer = settings.sustainDuration;
            magnet.particleIdx = i; // Lock it
        } else {
            // Apply attraction force
            p.vx += (dx / dist) * magneticForce;
            p.vy += (dy / dist) * magneticForce;
            // 0.95 drag to prevent overshooting (local to magnet attraction only).
            p.vx *= 0.95;
            p.vy *= 0.95;
        }
    }

    private updateDestructTrail(p: Particle, trailLength: number): void {
        if (trailLength > 0 && p.material !== 'wood') {
            const cap = trailLength;
            // Allocation-free trail: grow/truncate to current cap on first use or when settings change.
            // After the initial growth to 'cap', all subsequent writes mutate existing slot objects.
            // The R3F renderer only read .trail + .trailHead + length.
            // 'wood' is excluded because burning wood/embers are not supposed to leave persistent trails (visual style).
            if (p.trail.length > cap) {
                p.trail.length = cap;
            } else {
                while (p.trail.length < cap) {
                    p.trail.push({ x: p.x, y: p.y });
                }
            }
            const slot = p.trail[p.trailHead];
            slot.x = p.x;
            slot.y = p.y;
            p.trailHead = (p.trailHead + 1) % cap;
        } else if (p.trail.length > 0) {
            p.trail = [];
            p.trailHead = 0;
        }
    }

    private applyCollisionRepulsion(
        p: Particle,
        i: number,
        cellSize: number,
        pSize: number,
        cCols: number,
        cRows: number,
        settings: AppSettings
    ): void {
        if (settings.collisionRepulsion <= 0) return;

        const cx = Math.floor(p.x / cellSize);
        const cy = Math.floor(p.y / cellSize);
        // Only resolve actual overlaps. Repelling particles one grid cell
        // apart pushes stable packed material upward against gravity.
        const checkDistSq = pSize * pSize;
        const checkDist = pSize;

        for (let ny = cy - 1; ny <= cy + 1; ny++) {
            for (let nx = cx - 1; nx <= cx + 1; nx++) {
                if (nx >= 0 && nx < cCols && ny >= 0 && ny < cRows) {
                    let nIdx = this.colGridHead![ny * cCols + nx];
                    while (nIdx !== -1) {
                        if (nIdx !== i) {
                            const other = this.particles[nIdx];
                            const dx = p.x - other.x;
                            const dy = p.y - other.y;
                            const distSq = dx * dx + dy * dy;
                            if (other.active && other.state === 'destruct' && distSq < checkDistSq && distSq > 0.001) {
                                const dist = Math.sqrt(distSq);
                                // Base repulsion force scaled by 0.8; surface tension adds a small cohesive term (0.08)
                                // when both particles have surfaceTension and positive density (liquids).
                                let f = (checkDist - dist) * settings.collisionRepulsion * 0.8;
                                if (p.surfaceTension > 0 && other.surfaceTension > 0 &&
                                    p.density > 0 && other.density > 0) {
                                    f += (p.surfaceTension + other.surfaceTension) * 0.08;
                                }
                                p.vx += (dx / dist) * f;
                                p.vy += (dy / dist) * f;
                            }
                        }
                        nIdx = this.colGridNext![nIdx];
                    }
                }
            }
        }
    }

    private finalBoundsClamp(p: Particle, width: number, height: number, pSize: number): void {
        // Ensure no particle escapes the canvas regardless of state or animation.
        // Without this, destruct styles (explode, vortex, firework) can fling
        // particles off the edges, and they remain visible until the next
        // update tick clips them by the camera frustum.
        if (p.x < 0) { p.x = 0; if (p.vx < 0) p.vx = 0; }
        else if (p.x > width - pSize) { p.x = width - pSize; if (p.vx > 0) p.vx = 0; }
        if (p.y < 0) { p.y = 0; if (p.vy < 0) p.vy = 0; }
        else if (p.y > height - pSize) { p.y = height - pSize; if (p.vy > 0) p.vy = 0; }
    }

    reserveSpawnSpot(
        totalW: number, 
        totalH: number, 
        duration: number,
        canvasWidth: number, 
        canvasHeight: number,
        pSize: number
    ): { x: number, y: number } | null {
        const now = Date.now();
        if (totalW > canvasWidth || totalH > canvasHeight) {
            return null;
        }
        // In-place compaction of expired areas
        let writeIdx = 0;
        for (let readIdx = 0; readIdx < this.spawnedAreas.length; readIdx++) {
            const a = this.spawnedAreas[readIdx];
            if (now - a.timestamp < a.reservationTime) {
                if (writeIdx !== readIdx) this.spawnedAreas[writeIdx] = a;
                writeIdx++;
            }
        }
        this.spawnedAreas.length = writeIdx;

        const maxX = Math.max(0, canvasWidth - totalW);
        const maxY = Math.max(0, canvasHeight - totalH);
        
        let startX = 0;
        let startY = 0;
        let success = false;
        
        for(let attempt = 0; attempt < 20; attempt++) {
            const rX = Math.random() * maxX;
            const rY = Math.random() * maxY;
            const alignedX = Math.floor(rX / pSize) * pSize;
            const alignedY = Math.floor(rY / pSize) * pSize;
            
            let collision = false;
            for (const area of this.spawnedAreas) {
                if (alignedX < area.x + area.w && alignedX + totalW > area.x &&
                    alignedY < area.y + area.h && alignedY + totalH > area.y) {
                    collision = true;
                    break;
                }
            }
            if (!collision) {
                startX = alignedX;
                startY = alignedY;
                success = true;
                break;
            }
        }

        if (success) {
            this.spawnedAreas.push({
                x: startX,
                y: startY,
                w: totalW,
                h: totalH,
                timestamp: now,
                reservationTime: duration + 1000 
            });
            return { x: startX, y: startY };
        }
        
        startX = Math.floor(Math.random() * maxX / pSize) * pSize;
        startY = Math.floor(Math.random() * maxY / pSize) * pSize;
        
        this.spawnedAreas.push({
            x: startX,
            y: startY,
            w: totalW,
            h: totalH,
            timestamp: now,
            reservationTime: duration + 1000
        });

        return { x: startX, y: startY };
    }

    clearArea(x: number, y: number, w: number, h: number) {
        for (let ai = 0; ai < this.activeIndices.length; ai++) {
            const i = this.activeIndices[ai];
            const p = this.particles[i];
            if (p.x >= x && p.x < x + w && p.y >= y && p.y < y + h) {
                this.kill(i);
                ai--;
            }
        }
    }

    spawnFromMaterialMap(
        startX: number,
        startY: number,
        map: MaterialMap,
        settings: AppSettings,
        clusterId?: string,
        clearTargets: boolean = true,
        initialAnimatedFrame?: ImageData
    ) {
        const totalPSize = 1;

        if (clearTargets) {
            const targets = new Set<number>();
            for (const pMap of map.particles) {
                const tx = startX + pMap.localX * totalPSize;
                const ty = startY + pMap.localY * totalPSize;
                targets.add(tx * 10000 + ty);
            }
            for (let ai = 0; ai < this.activeIndices.length; ai++) {
                const i = this.activeIndices[ai];
                const p = this.particles[i];
                if (targets.has(p.x * 10000 + p.y)) {
                    this.kill(i);
                    ai--;
                }
            }
        }

        const cx = startX + (map.width * totalPSize) / 2;
        const cy = startY + (map.height * totalPSize) / 2;

        const boostFactor = settings.duplicateChargeEnabled && settings.sustainDuration > DEFAULT_SETTINGS.sustainDuration
            ? (settings.sustainDuration / DEFAULT_SETTINGS.sustainDuration)
            : 1.0;
        const chargeMultiplier = computeChargeMultiplier(settings.duplicateChargeEnabled, boostFactor);

        const bloomOverride = (settings.duplicateChargeEnabled && chargeMultiplier > 1.0)
            ? Math.min(2.0, chargeMultiplier - 1.0)
            : undefined;

        if (bloomOverride !== undefined) {
            this.spawnEffect('glow_pulse', cx, cy, '#ffd36a', settings);
        }

        for (let i = 0; i < map.particles.length; i++) {
            const pMap = map.particles[i];
            const tx = startX + pMap.localX * totalPSize;
            const ty = startY + pMap.localY * totalPSize;

            const pIdx = this.spawn(
                tx, ty, cx, cy,
                pMap.color, pMap.alpha,
                pMap.material, pMap.variant,
                settings.particleShape,
                settings,
                bloomOverride,
                chargeMultiplier
            );

            if (pIdx !== -1 && clusterId) {
                const p = this.particles[pIdx];
                p.clusterId = clusterId;
                p.localX = pMap.localX;
                p.localY = pMap.localY;
                p.isAnimated = map.isAnimated;
                if (map.isAnimated && initialAnimatedFrame &&
                    initialAnimatedFrame.width === map.width && initialAnimatedFrame.height === map.height) {
                    const alpha = initialAnimatedFrame.data[(pMap.localY * map.width + pMap.localX) * 4 + 3];
                    // Union occupancy reserves a particle for later animation
                    // frames, but it must begin invisible if frame zero is clear.
                    p.alpha = isAlphaCovered(
                        alpha,
                        pMap.localX,
                        pMap.localY,
                        settings.transparencyThreshold,
                    ) ? 1 : 0;
                }
            }
        }
    }

    spawnText(text: string, x: number, y: number, style: 'magnetic' | 'volatile', settings: AppSettings, clusterId: string) {
        const chars = Array.from(text);
        const totalPSize = 1;
        const charSpacing = totalPSize * GLYPH_SPACING;
        
        let currentX = x;
        const material = style === 'volatile' ? settings.textVolatileMaterial : 'magic_blue';
        const color = this.getMaterialColor(material, settings);

        for (const char of chars) {
            const bitmap = getTextBitmap(char);
            if (!bitmap) continue;

            const charWidth = bitmap.length;
            const charHeight = bitmap[0].length;

            for (let bx = 0; bx < charWidth; bx++) {
                for (let by = 0; by < charHeight; by++) {
                    if (bitmap[bx][by] === 1) {
                        const px = currentX + bx * totalPSize;
                        const py = y + (charHeight - 1 - by) * totalPSize;

                        if (style === 'volatile') {
                            this.spawn(
                                px, py, px, py, 
                                color, 1, 
                                material, 'default' as const, 
                                settings.particleShape, settings
                            );
                        } else {
                            // Magnetic: Just add a target point
                            this.textMagnets.push({ x: px, y: py, clusterId, startTime: Date.now() });
                        }
                    }
                }
            }
            currentX += (charWidth * totalPSize) + charSpacing;
        }
    }

    spawnParticlesFromLayers(
        startX: number,
        startY: number,
        compositeWidth: number,
        compositeHeight: number,
        targetWidth: number,
        targetHeight: number,
        scale: number,
        layers: CompositeLayer[],
        settings: AppSettings,
        clusterId?: string,
        isAnimated?: boolean,
        processedImageData?: ImageData,
        initialAnimatedFrame?: ImageData,
        clearTargets: boolean = true
    ): MaterialMap | null {
        const map = generateMaterialMapFromLayers(
            compositeWidth, compositeHeight, 
            targetWidth, targetHeight, 
            scale, layers, settings, 
            this.getMaterialMapper(),
            (m) => this.getMaterialColor(m, settings),
            isAnimated,
            processedImageData
        );

        if (!map) return null;

        this.spawnFromMaterialMap(startX, startY, map, settings, clusterId, clearTargets, initialAnimatedFrame);
        return map;
    }

    update(dt: number, settings: AppSettings, width: number, height: number, clusterPixelData?: Map<string, { pixels: Uint8ClampedArray, w: number, h: number, origW?: number, origH?: number }>) {
        this.currentSettings = settings;
        this.frameCount++;

        // Check only while rendering: a completed reply must survive a long
        // render pause. A silent worker cannot freeze live motion indefinitely.
        if (this._physicsWorker && this._workerBusy &&
            performance.now() - this._workerPostedAt >= WORKER_REPLY_TIMEOUT_MS) {
            log.warn('Physics worker reply timed out, using main thread');
            this.disableWorker();
        }

        // Apply worker results from previous frame (if available)
        this.surfaceEffectBudget = SURFACE_HIT_LIMIT;
        this.impactBudget = 48;
        this.contactEffectBudget = 16;
        this.contactReactionBudget = 96;
        if (dt > 0) this.contactClockMs += dt;
        this._applyWorkerResults();
        if (dt > 0) this.applySweptContacts(settings, dt);
        this.chainReactionBudget = Math.max(20, Math.min(200, Math.floor(this.maxParticles * 0.005)));
        this.explosionBudget = 2;
        this.vortexBudget = 2;

        const now = Date.now();
        this.cleanupTextMagnets(now, settings.sustainDuration + MAX_MATERIAL_MOTION_LIFETIME_MS);

        const pSize = 1;
        this.prepareSpatialGrids(pSize, width, height);
        const cols = this._updateCols;
        const rows = this._updateRows;
        const grid = this._updateGrid!;
        const cellSize = pSize * 2;
        const cCols = this._cCols;
        const cRows = this._cRows;

        // Per-frame physics invariants (hoisted once to avoid repeated settings.* and property reads in the 60fps hot path).
        // cellSize = pSize * 2 defines the coarser collision grid used by destruct/chain paths (O(1) neighbor lookup, 4x fewer cells than the main pSize grid).
        const g = settings.physicsGravity;
        const drag = settings.physicsDrag;
        const physicsStep = Math.max(0, Math.min(6, dt / (1000 / 60)));
        const fadeDur = settings.fadeDuration;
        const opacityLUT = getPresetCurveLUT(settings.fadeOpacityCurve);
        const velocityLUT = getPresetCurveLUT(settings.velocityCurve);
        const pileDur = settings.pileDuration;
        const sustainDur = settings.sustainDuration;
        const assemblyDur = settings.assemblyDuration;
        const animSpeed = settings.animationSpeed || 1.0;

        this.populateSpatialGrids(pSize, cellSize, cCols, cRows);
        if (dt > 0) this.handleSettledContacts(settings, dt);
        this.prepareEmoteBodyGrid(dt, settings, clusterPixelData);

        // Snapshot obstacles and settled particles for read-only cellular updates.
        // Writes go to gridBuffer; reads come from this frame-start snapshot.
        const readStart = Math.min(this.materialFirstRow, this.materialEndRow) * cols;
        const readEnd = this.materialEndRow * cols;
        const read = this.gridBufferRead!;
        // Clear only portions of the previous snapshot not overwritten by the
        // new row band. Empty scenes touch no cells after the old band retires.
        if (this.materialReadStart < readStart) {
            read.fill(-1, this.materialReadStart, Math.min(readStart, this.materialReadEnd));
        }
        if (this.materialReadEnd > readEnd) {
            read.fill(-1, Math.max(readEnd, this.materialReadStart), this.materialReadEnd);
        }
        if (readEnd > readStart) read.set(this._updateGrid!.subarray(readStart, readEnd), readStart);
        this.materialReadStart = readStart;
        this.materialReadEnd = readEnd;

        this.updateTemperatureAndPhaseTransitions(grid, cols, rows, pSize, settings, dt);

        for (let ai = 0; ai < this.activeIndices.length; ai++) {
            const i = this.activeIndices[ai];
            const p = this.particles[i];
            if (!p.active) continue;
            if (p.state === 'destruct') {
                p.timer = Math.min(p.timer, p.remainingPileMs ?? Infinity, getMaterialMotionLifetimeMs(p.material));
            }
            p.timer -= dt;
            // Once a particle has landed, the remain lifetime is an overall
            // budget. Losing support must not restart another full hold.
            if (p.remainingPileMs !== undefined) {
                p.remainingPileMs = Math.max(0, p.remainingPileMs - dt);
            }

            if (p.alpha <= 0 && p.state === 'fading') {
                this.kill(i);
                ai--;
                continue;
            }

            // --- PRESENTATION LIFECYCLE ---
            // Assembly and sustain are deliberately not physics states. They
            // only update presentation position/timing/frame data, then stop
            // here. Material simulation starts after the particle enters
            // destruct (or a later post-destruction state).
            if (p.state === 'assemble') {
                this.handleAssemble(p, settings, assemblyDur, sustainDur);
                if (p.state === 'assemble') continue;
            }
            if (p.state === 'sustain') {
                this.handleSustainTransition(p, clusterPixelData, settings, animSpeed);
                if (!p.active) ai--;
                continue;
            }

            // --- PHYSICS / MATERIAL SIMULATION ---
            this.handleColorShift(p, now);

            if (p.state === 'settled' && p.alpha > 0.01 && p.timer > 0) {
                this.handleReactions(p, pSize, cols, rows, grid, settings);
                if (!p.active) {
                    ai--;
                    continue;
                }
            }

            if (p.active && p.state === 'destruct' && this.textMagnets.length > 0) {
                this.handleMagneticTextAttraction(p, i, settings);
            }

            this.applyBurnSystem(p, dt);

            const materialDef = MATERIAL_REGISTRY[p.material];
            if (materialDef?.tick) {
                materialDef.tick(p, { settings, deltaMs: dt });
            }

            // --- FADING ---
            if (p.state === 'fading') {
                if (this.handleFading(p, i, g, fadeDur, height, settings, physicsStep, Math.pow(drag, physicsStep), opacityLUT, velocityLUT)) {
                    ai--;
                } else {
                    this.finalBoundsClamp(p, width, height, pSize);
                }
                continue;
            }

            // --- DESTRUCT ---
            if (p.state === 'destruct') {
                // Firework's first phase rises; its second phase bursts when
                // vertical velocity reaches the apex, before collision physics.
                if (p.fireworkBurstPending) {
                    p.fireworkAscentMs = (p.fireworkAscentMs ?? 0) + dt;
                }
                // Low/zero gravity cannot produce a natural apex. Cap the
                // launch so Firework always gets its visible second phase.
                if (p.fireworkBurstPending && (p.vy >= 0 || (p.fireworkAscentMs ?? 0) >= 480)) {
                    burstFirework(p, settings, animSpeed);
                    if (p.id % 16 === 0) this.spawnEffect('spark_burst', p.x, p.y, p.color);
                }
                this.updateDestructTrail(p, settings.trailLength);
                // When worker is active, collision repulsion + destruct physics are handled by worker.
                // Results are applied at frame start via _applyWorkerResults().
                if (!this._physicsWorker) {
                    this.applyCollisionRepulsion(p, i, cellSize, pSize, cCols, cRows, settings);
                }
                this.handleChainReactions(p, i, cellSize, pSize, cCols, cRows, settings);
                if (!this._physicsWorker) {
                    this.applyDestructPhysics(
                        p, i,
                        cellSize, pSize, cCols, cRows,
                        cols, rows, grid,
                        g * physicsStep, Math.pow(drag, physicsStep), fadeDur, pileDur,
                        physicsStep
                    );
                }
                // Applies to both worker and local physics; stale worker
                // results are ignored after this state changes.
                if (p.state === 'destruct' && p.timer <= 0) {
                    p.state = 'fading';
                    p.timer = fadeDur;
                    p.gridCellX = undefined;
                    p.gridCellY = undefined;
                }
                continue;
            }

            // --- SETTLED ---
            if (p.state === 'settled') {
                this.handleCellularAutomata(p, i, pSize, g, fadeDur);
                continue;
            }

            // --- FINAL BOUNDS CLAMP ---
            this.finalBoundsClamp(p, width, height, pSize);
        }

        // Dispatch only after main-owned material ticks, magnetic forces,
        // chain reactions and firework impulses have updated live state.
        this._postWorkerSnapshot(pSize, cCols, cRows, dt);
        this.updateAmbientEmission(dt, settings);
        this.currentSettings = null;
    }

    // Note: The per-particle hot loop above is intentionally a thin state dispatch + scalar helpers.
    // All heavy logic (assemble styles, sustain resampling, burn, fading curves, gas/liquid/powder,
    // collision grids, chain reactions, cellular automata) lives in the private handle*/apply* methods.
    // Material-specific per-frame behavior is data-driven via MaterialDef.tick callbacks.
    // Scalars (g, drag, fadeDur, pileDur, etc.) are hoisted once per frame.

    settleParticle(p: Particle, settings: AppSettings, cols: number, rows: number, grid: Int32Array, idx: number) {
        this.settleParticleWithDur(p, settings.pileDuration, 1, cols, rows, grid, idx);
    }

    private isPowder(p: Particle): boolean {
        return p.density >= 3 && p.viscosity < 100000;
    }

    private settleParticleWithDur(p: Particle, pileDur: number, pSize: number, cols: number, rows: number, grid: Int32Array, idx: number) {
        let gx = Math.floor(p.x / pSize);
        let gy = Math.floor(p.y / pSize);
        gx = clamp(0, cols - 1, gx);
        gy = clamp(0, rows - 1, gy);

        // Several moving pixels can land in one occupied floor cell in the
        // same worker batch. Stack on the supported empty cell immediately
        // above it instead of endlessly bouncing through the occupied cell.
        // Bound the search so a landing doesn't teleport up an entire column.
        if (p.state === 'destruct' && grid[gy * cols + gx] !== -1) {
            for (let lift = 1; lift <= Math.min(8, gy); lift++) {
                const candidateY = gy - lift;
                if (grid[candidateY * cols + gx] === -1 &&
                    grid[(candidateY + 1) * cols + gx] !== -1) {
                    gy = candidateY;
                    break;
                }
            }
        }

        if (grid[gy * cols + gx] === -1) {
            p.state = 'settled';
            // A remain lifetime begins ONLY after the first successful grid
            // claim. Relanding after a collapse reuses its original budget.
            if (p.remainingPileMs === undefined) p.remainingPileMs = pileDur;
            p.timer = p.remainingPileMs;
            p.x = gx * pSize;
            p.y = gy * pSize;
            p.vx = 0;
            p.vy = 0;
            grid[gy * cols + gx] = idx;
            if (grid === this.gridBuffer) {
                this.materialFirstRow = Math.min(this.materialFirstRow, gy);
                this.materialEndRow = Math.max(this.materialEndRow, gy + 1);
            }
            p.gridCellX = gx;
            p.gridCellY = gy;
        } else {
            // If a settled duplicate loses its grid claim, it re-enters
            // destruct with bounded motion lifetime, not a full remain hold.
            if (p.state === 'settled') {
                p.timer = Math.min(p.timer, getMaterialMotionLifetimeMs(p.material));
            }
            p.state = 'destruct';
            p.gridCellX = undefined;
            p.gridCellY = undefined;
        }
    }

    private handleCellularAutomata(p: Particle, i: number, pSize: number, g: number, fadeDur: number) {
        if (p.trail.length > 0) p.trail.length = 0;

        const gx = Math.floor(p.x / pSize);
        const gy = Math.floor(p.y / pSize);

        // Reuse the bound helpers bound at the top of update(). Behavior is identical
        // for the `=== -1` and `>= 0` checks (any negative sentinel works).
        const getCell = (tx: number, ty: number) => this.getGridCell(tx, ty);
        const setCell = (tx: number, ty: number, val: number) => this.setGridCell(tx, ty, val);

        if (p.timer <= 0) {
            p.state = 'fading';
            p.timer = fadeDur;
            setCell(gx, gy, -1);
            p.gridCellX = undefined;
            p.gridCellY = undefined;
            return;
        }

        let moved = false;
        const down = gy + 1;

        const trySwap = (tx: number, ty: number) => {
             const targetIdx = getCell(tx, ty);
             if (targetIdx >= 0) {
                 const other = this.particles[targetIdx];
                 // Use cached densities (kept in sync via spawn + updateMaterialProperties)
                 if (other.active && other.state === 'settled' && Math.floor(other.x / pSize) === tx && Math.floor(other.y / pSize) === ty && p.density > other.density) {
                     const tempX = p.x; const tempY = p.y;
                     p.x = other.x; p.y = other.y;
                     other.x = tempX; other.y = tempY;
                     other.gridCellX = gx; other.gridCellY = gy;
                     setCell(gx, gy, targetIdx);
                     setCell(tx, ty, i);
                     return true;
                 }
             }
             return false;
        };

        const belowEmpty = getCell(gx, down) === -1;
        const leftBelowEmpty = getCell(gx - 1, down) === -1;
        const rightBelowEmpty = getCell(gx + 1, down) === -1;

        if (belowEmpty && leftBelowEmpty && rightBelowEmpty) {
            setCell(gx, gy, -1);
            p.state = 'destruct';
            p.timer = Math.min(p.timer, getMaterialMotionLifetimeMs(p.material));
            p.gridCellX = undefined;
            p.gridCellY = undefined;
            p.vy = g; // hoisted gravity (was settings.physicsGravity)
            return;
        }

        // Use cached density (baked at spawn via p.density = getDensity(...), kept in sync in updateMaterialProperties and burn paths)
        const density = p.density;
        const isLiquid = density > 0 && density < 3;
        const isGas = density <= 0;
        const isPowder = this.isPowder(p);

        if (isGas) {
            const up = gy - 1;
            if (getCell(gx, up) === -1) {
                 setCell(gx, gy, -1); p.y -= pSize; setCell(gx, up, i); moved = true;
            } else if (trySwap(gx, up)) {
                 moved = true;
            } else {
                 const l = getCell(gx - 1, up) === -1;
                 const r = getCell(gx + 1, up) === -1;
                 if (l || r) {
                     const dir = (l && r) ? (Math.random() > 0.5 ? -1 : 1) : (l ? -1 : 1);
                     setCell(gx, gy, -1); p.x += dir*pSize; p.y -= pSize; setCell(gx+dir, up, i); moved = true;
                 } else {
                     const lH = getCell(gx - 1, gy) === -1;
                     const rH = getCell(gx + 1, gy) === -1;
                     if (lH || rH) {
                         const dir = (lH && rH) ? (Math.random() > 0.5 ? -1 : 1) : (lH ? -1 : 1);
                         setCell(gx, gy, -1); p.x += dir*pSize; setCell(gx+dir, gy, i); moved = true;
                     }
                 }
            }
        } else if (isLiquid) {
            const viscMove = (Math.random() * 100) < (100 / Math.pow(p.viscosity || 1, 0.25));
            if (getCell(gx, down) === -1) {
                setCell(gx, gy, -1); p.y += pSize; setCell(gx, down, i); moved = true;
            } else if (trySwap(gx, down)) {
                moved = true;
            } else if (viscMove) {
                const l = getCell(gx - 1, down) === -1;
                const r = getCell(gx + 1, down) === -1;
                if (l || r) {
                    const dir = (l && r) ? (Math.random() > 0.5 ? -1 : 1) : (l ? -1 : 1);
                    setCell(gx, gy, -1); p.x += dir*pSize; p.y += pSize; setCell(gx+dir, down, i); moved = true;
                } else {
                    const lH = getCell(gx - 1, gy) === -1;
                    const rH = getCell(gx + 1, gy) === -1;
                    if (lH || rH) {
                        const dir = (lH && rH) ? (Math.random() > 0.5 ? -1 : 1) : (lH ? -1 : 1);
                        setCell(gx, gy, -1); p.x += dir*pSize; setCell(gx+dir, gy, i); moved = true;
                    } else {
                        const searchRange = Math.max(1, Math.floor(5 * (1 - (p.surfaceTension || 0))));
                        let levelDir = 0;
                        for (let d = 2; d <= searchRange; d++) {
                            const lE = getCell(gx - d, gy) === -1 && getCell(gx - d, gy + 1) === -1;
                            const rE = getCell(gx + d, gy) === -1 && getCell(gx + d, gy + 1) === -1;
                            if (lE && rE) { levelDir = Math.random() > 0.5 ? -1 : 1; break; }
                            else if (lE) { levelDir = -1; break; }
                            else if (rE) { levelDir = 1; break; }
                        }
                        if (levelDir !== 0) {
                            setCell(gx, gy, -1); p.x += levelDir * pSize; setCell(gx + levelDir, gy, i); moved = true;
                        }
                    }
                }
            }
        } else if (isPowder) {
            if (getCell(gx, down) === -1) {
                 setCell(gx, gy, -1); p.y += pSize; setCell(gx, down, i); moved = true;
            } else if (trySwap(gx, down)) {
                 moved = true;
            } else {
                 const flowChance = Math.max(0.1, Math.min(1, 1000 / (p.viscosity || 1000)));
                 const l = getCell(gx - 1, down) === -1;
                 const r = getCell(gx + 1, down) === -1;
                 if (l && r && Math.random() < flowChance) {
                     const dir = Math.random() > 0.5 ? -1 : 1;
                     setCell(gx, gy, -1); p.x += dir*pSize; p.y += pSize; setCell(gx+dir, down, i); moved = true;
                 } else if (l && Math.random() < flowChance) {
                     setCell(gx, gy, -1); p.x -= pSize; p.y += pSize; setCell(gx-1, down, i); moved = true;
                 } else if (r && Math.random() < flowChance) {
                     setCell(gx, gy, -1); p.x += pSize; p.y += pSize; setCell(gx+1, down, i); moved = true;
                 }
            }
        } else {
            if (getCell(gx, down) === -1) {
                 setCell(gx, gy, -1); p.y += pSize; setCell(gx, down, i); moved = true;
            } else if (trySwap(gx, down)) {
                moved = true;
            }
        }

        if (!moved) {
            p.settleCount = (p.settleCount || 0) + 1;
        } else {
            p.settleCount = 0;
            p.gridCellX = Math.floor(p.x / pSize);
            p.gridCellY = Math.floor(p.y / pSize);
        }
    }
}
