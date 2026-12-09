# Changelog

All notable changes to Hitumote are documented here. Format based on [Keep a Changelog](https://keepachangelog.com/), and this project adheres to [Semantic Versioning](https://semver.org/).

## Hitumote public release preparation

- Original Hitumote material moves to Elastic License 2.0; dependency licenses remain intact.

## [Unreleased]

### Animation reliability
- All entrance styles use monotone interpolation and smooth subpixel motion before aligning to the pixel grid. Rotating entrances retain visible turns, Implode accelerates inward, and zero duration enters sustain immediately.
- Clear stale assembly scale on reused particles; Bounce always launches upward.


### Changed
- Default assembly style is Fall rather than Converge; saved styles and timing are unchanged.
- Converge uses staggered, non-overshooting pixel motion with subpixel assembly rendering and exact final alignment.

### Added
- Offline physics sandbox with bundled emotes, material samples, explosions, vortex, clear, and custom trigger/Breakout previews.
- Moving/settled material reactions, bounded momentum transfer and dust, frost, vapor and shock-ring effects.
- Swept collisions against material, obstacles, intact emote silhouettes and canvas edges; up to three impacts per motion update.
- Dependency-free Rust/Wasm image kernels with transparent TypeScript fallback, checked-in reproducible binary, parity tests and opt-in benchmarks.
- Reusable Chromium renderer qualification via `pnpm profile:renderer`.
- Explicit Apply Overrides for staged material/reaction customization; role-access controls and bits force/intensity boosts.

### Performance
- Bound quantization concurrency and retained animation/processed-asset cache costs; reuse fully decoded animated maps and palette lookups.
- Accelerate PixelOE contrast/morphology and Lab k-means in Wasm; reuse frame-local material classifications and Lab distance vectors.
- Pack thirteen worker fields into a reusable structure-of-arrays backing buffer; omit empty material grids, crop occupied row bands, and adapt coarse-grid clearing to sparse/dense populations.
- Write 2D instance transforms directly, hide empty render layers, update only live attribute prefixes and skip unchanged square/circle attributes.
- Bypass zero-strength bloom and preserve reusable renderer resources.
- Use bounded preset curve lookup tables and constant-time rolling FPS statistics; preserve exact custom curve evaluation.
- Retain thermal Rust prototype separately: measured packing/writeback overhead exceeded its kernel benefit.

### Reliability
- Number and validate physics worker replies; ignore retired/duplicate results and fall back to local motion after an unanswered request.
- Preserve target generations and remaining pile lifetime during deferred material contacts and multi-impact ricochets.
- Recover individual invalid settings and retain valid custom emotes, triggers and thresholds.
- Cancel queued/in-flight sandbox spawn results at connection handoff, reset the offline scene once and preserve live queue ownership.
- Flush pending settings on page lifecycle boundaries; retain material override drafts after failed persistence and validate imported reaction fields.
- Recover from corrupt, stale and quota-limited provider caches; bound in-memory fallback data.
- Try alternate image candidates and revoke temporary object URLs; return drawable placeholders only.
- Preserve full quantization and dithering in the main-thread fallback.
- Verify Rust formatting, Clippy, native tests and checked-in Wasm rebuild in CI, alongside strict ESLint, TypeScript, Vitest and build.

The December checkpoint covered the test evidence,
reproduction commands, and remaining boundaries. No release tag or version
bump is implied by these unreleased changes.

### Changed
- Removed dead `utils/webgpuPhysics.ts` (unused WebGPU skeleton).
- Removed unimplemented trigger action types (`matter_boost`, `reference_pack`, `scene_event`) and their settings controls.
- Added GitHub Actions CI (type-check, test, build).

### Fixed
- Correct BetterTTV zero-width overlay positioning and AVIF capability detection.
- Distinguish sand/gas worker motion, preserve intervening velocity impulses, clamp fading particles horizontally and correct text glyph orientation/centering.
- Correct acid-reactivity defaults, custom curve selection, optional trigger controls, toast lifecycle and malformed CSS rules.
- Exercise real production hydration, dither output, gravity/settling and basic material classification in regression tests.
- Registered cached static emotes in the active frame/cluster map; duplicate limits and charged physics now match fresh spawns.
- Aligned cached and fresh animation phases with the actual boosted sustain time without mutating cached originals.
- Unified Twitch/Kick native emote range precedence; native ranges override conflicting external/custom codes.
- Scoped per-message duplicate counts by provider and emote ID, preventing cross-provider ID collisions.
- Preserved unchanged custom Twitch emotes across third-party refreshes.
- Preserved the bounded emote queue while the OBS canvas or particle system is initializing/recovering; retried readiness without losing items, and canceled retries on unmount.
- Made processed-emote cache keys unambiguous across different ordered overlay URLs and processing signatures.
- Guarded the reconnect cleanup slot against stale attempts from older generations.
- Kick heartbeat timeouts now follow the reconnect path instead of fully disconnecting.
- Reset the kick reconnect ceiling only after both subscriptions succeed.
- Isolated deduped emote requests from consumer aborts; kept the in-flight dedup entry across the first consumer abort.
- Discarded stale worker results after particle slot reuse.
- Disposed the particle system and dead emote worker on replacement and crash.
- Kept the last-known-good emote set when a refresh returns empty.
- Persisted 7TV `altUrls` in the emote cache (cache version bumped).
- Applied the URL channel override on top of saved settings.

### Removed
- Removed the unused legacy 2D renderer and orphaned settings components while retaining shared frame resolution for R3F.
- Removed the experimental regl-based GPU particle demo (`GPUPhysicsDemo`, `?gpu_demo=1`).

## [1.0.0] - 2026-07-24

### Fixed
- Resolved 5 particle physics and chat processing bugs.
- Hardened store updates and persistence.
- Normalized emote height to `emoteHeight` setting, preserving aspect ratio.
- Added Twitch CDN MIME type detection and palette-mapped animated emote sustain colors.
- Corrected state bit-shift in worker destruct particle filter.
- Removed `indexMap.buffer` from worker transfer list to prevent detached buffer.
- Applied code review findings (stale deps, timeout aliasing, crash loop state, clearError side-effect).
- Fixed 12 bugs across stores, services, hooks, and utils.
- Preserved one-to-one emote pixel scale; normalized emotes to bounding box; unified emote sizing and 4x canvas downscale.
- Maintained particle indices without frame rebuilds.
- Used 7TV API files array for emote fallback URLs; added fetch-blob QUIC workaround.

### Added
- Pixel Signal visual pass: crisp instanced particle edges, stepped signal-like trails, compact palette-derived reaction effects, sparse glows, conservative bloom, original default palette, and settings reorganized around visible outcomes.
- Persistent grid, double buffering, and Web Worker offloading for physics.
- Defined pixel signal visual pass spec/plan docs.

## [Earlier] - 2026-07-23 and before

- Apply comprehensive code review fixes, unverified boundary audits, and docs reconciliation.
- Eval removal, O(n) scans, dead code, pixel-perfect mapping, and storage hardening.
- Correct R3F alpha blending; premultiply additive point alpha; discard near-zero alpha.
- Batch queue invalidations to the canvas; harden connection cleanup; replace `onError` with `onDisconnected` in connectors.
- License changed from MIT to GPL-3.0.
- Emote pipeline: k-means centroid → theme palette mapping before dithering (main thread and worker), shared worker DTO, SpawnerContext type, palette-based defaults consolidated into Zod schema.
- Pull largest emotes (128/112/96px), normalize to 32px with pixel-art downscaling; EPX upscaling wired into emote pipeline; dithering wired through (was dead code).
- BTTV CDN CORS fixes (Vercel same-origin rewrite + CORS proxy retry, SVG canvas fallback replacement); 7TV fallback URLs.
- Physics: per-material tick callback with migrated fire behavior; balanced particle lifetime defaults; persistent spatial grid + double-buffered collision grid + Worker offloading; O(1) active-index maintenance.
- Settings accessibility improvements, sizing settings type alignment, and dead-code removal across the app.
