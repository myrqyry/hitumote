---
name: physics-worker-change
description: Use when modifying ParticleSystem destruct physics, worker transfer/snapshot protocol, swept collision solver or occupancy row bands. Not for shader/render-only or chat parsing changes.
---

# Physics engine and worker changes

Read AGENTS.md, utils/physicsEngine.ts, utils/physicsWorker.ts, utils/workerParticleBlock.ts and utils/emoteRicochet.ts, then relevant tests.

1. Locate ownership: shared swept geometry belongs in emoteRicochet; destruct forces and material flags must remain equivalent in main and worker paths. Add a deterministic regression against both paths before changing behavior.
2. Preserve assembly/sustain as presentation-only and keep intact body occupancy separate from material occupancy and thermal/reaction passes.
3. Snapshot/result changes must reconcile types, packing and both send/apply paths. Currently 13 fields share 40 bytes per capacity slot (8 float32, 1 uint32, 4 uint8). Capacity determines offsets, not live count. Deduplicate backing buffers through particleTransferBuffers; do not touch transferred views before return.
4. Preserve request IDs, per-slot generation invalidation on reuse and incompatible phase/material changes, contact identity validation and net intervening velocity impulses. Do not apply stale results. Maintain occupied half-open row ranges and offsets when writing grids; empty material occupancy must still support the zero-length snapshot fast path.
5. Keep timeout, disable/dispose and fallback behavior safe, including no concurrent reuse of detached storage. Preserve bounded impact/contact budgets; verify fast motion, stale reply, empty grid and changing occupancy cases.

```sh
pnpm type-check
pnpm lint
pnpm exec vitest run tests/physicsEngine.test.ts tests/physicsWorkerCadence.test.ts tests/physicsWorkerRecovery.test.ts tests/workerParticleBlock.test.ts tests/sweptMaterialContacts.test.ts tests/gridSnapshotBands.test.ts tests/coarseCollisionGrid.test.ts tests/emoteRicochet.test.ts tests/repulsionWorkerContact.test.ts tests/freeFallViscosity.test.ts
```

Run full suite and an actual browser Worker probe for protocol changes; unit fixtures alone do not establish transferable ownership in a browser.

Selection examples: new buoyancy snapshot field or swept collision fix → use; bloom threshold → do not use.
