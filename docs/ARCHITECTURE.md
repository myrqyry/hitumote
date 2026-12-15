# Hitumote architecture reference

This describes Hitumote’s public implementation contracts, not a new runtime qualification. See [developer qualification](README.md) and [troubleshooting](TROUBLESHOOTING.md).

## Data and control flow

```text
Twitch (Chatbus EventSub / anonymous TMI) ─┐
Kick (local relay / browser Chatbus)       ├─ normalized messages → clusterSegments → App queue
Disconnected sandbox / triggers           ┘
  → serial useParticleSpawner → useEmoteLoader / animationController
  → bitmap worker / quantization pool → PixelOE → Lab quantization / palette / dither
  → contextual material map → ParticleSystem
  → R3F frame driver → instanced pixels / point effects → WebGPU or WebGL
```

## State and transport

- `stores/settingsStore.ts`, `utils/settingsSchema.ts`, and `utils/settingsPersistence.ts` own validated settings and localStorage persistence, including individual invalid-field recovery, URL channel overrides and debounced saving with page lifecycle flush. `utils/enforcedSettings.ts` defines core overrides (advanced material detection, no legacy preview mode, square pixels) applied by defaults and App/settings-panel normalization. The low-level persistence/store APIs do not themselves enforce these overrides. The v18 migration enables WebGPU preference on older profiles but preserves a current-version explicit opt-out.
- `stores/connectionStore.ts` tracks each platform independently; `stores/uiStore.ts` manages queue/UI state.
- `services/twitchService.ts` selects EventSub when configured, falling back to anonymous TMI. `services/kickService.ts` prefers the same-origin relay in local dev/preview, uses Chatbus browser transport for Pages, and has a direct Chatbus fallback. Live provider connectivity is not guaranteed. See [static hosting](../README.md#static-hosting-including-github-pages).
- `services/emoteService.ts` and `services/chat/` resolve native ranges before text matches, custom codes before third-party text codes, and cluster zero-width overlays. Do not fork provider negotiation from the pinned Chatbus source.

## Image preparation and spawning

- `components/hooks/useEmoteLoader.ts` attempts alternate formats and bounded image/fetch recovery. `components/hooks/useParticleSpawner.ts` owns serialized requests, cache hits and fresh spawn completion; cancelled sandbox work must not enter a live connection.
- `utils/emoteProcessor.worker.ts`, `utils/quantizationWorker.ts`, `utils/pixelOEResize.ts`, and `utils/colorScience.ts` preserve the same native-resolution composition, single target-size reduction and palette/dither path on worker and fallback. Ordered alpha coverage preserves one particle per quantized pixel. Contextual material mapping remains distinct from palette assignment.
- `utils/animationController.ts` reserves the union of animated frame silhouettes; invisible slots are removed on destruction. Cached processed frames/maps stay immutable; each active cluster has its own aligned animation clock. The bounded caches do not cap overall browser memory.
- `crates/noita-core` and `utils/wasmCore.ts` implement optional bundled image kernels with ABI and size checks, conservative crossover and TypeScript fallback. Thermal Wasm under the experiments directory is benchmark-only. See [rebuilding the kernels](../README.md#rebuilding-the-rustwasm-image-kernels).

## Physics and rendering

- `utils/physicsEngine.ts` owns the live particle pool, reservations and material occupancy. Assembly/sustain are presentation states, not physical matter; intact pixels are rasterized separately into the body grid for foreign-fragment ricochet. Destruct/settled matter participates in motion, chemistry and thermal stepping; fading is a separate lifecycle state.
- `utils/physicsWorker.ts` handles destruct motion, sharing the swept collision solver in `utils/emoteRicochet.ts`. Request IDs and slot generations reject stale replies; returned velocities preserve intervening impulses. `utils/workerParticleBlock.ts` packs 13 fields into a capacity-aligned 40-byte-per-particle buffer. Transfer each backing store once; cropped material/body grid offsets are part of the protocol. Timeout restores main-thread motion.
- `components/R3FCanvas.tsx` prefers WebGPU when configured and available; initialization failure falls back to WebGL. `components/r3f/InstancedParticles.tsx` uses StaticDrawUsage with exact change detection and active-prefix updates in `components/hooks/instancedMeshUtils.ts`. Unchanged attribute uploads are intentionally skipped; initial allocations and changed prefixes still cost bandwidth. Historical WebGL measurements are fixture-specific, not a hardware WebGPU or OBS guarantee.
- Pixel scaling and orthographic rendering preserve the internal simulation resolution. Trail, glow, reaction points and bloom have independent render paths.

## Build boundaries

`vite.config.ts` keeps Three core/WebGPU in one vendor chunk and isolates Pages mode from local relay and ordinary VITE-prefixed values. Public-prefixed values are client-visible; never place credentials there. Standard builds also expose referenced VITE variables to the client, so keep authenticated local builds private. Pages uses restricted BTTV pixel proxy routing in `utils/emoteUrl.ts`.

[Repository verification commands](README.md#developer-qualification) · [Root agent guide](../AGENTS.md)
