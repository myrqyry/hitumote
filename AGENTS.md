# Hitumote contributor guide

Hitumote is a browser-based pixel physics overlay for live chat. See [architecture](docs/ARCHITECTURE.md) and [verification](docs/README.md).

## Working conventions

- Use pnpm, TypeScript ES modules, existing relative imports, single quotes and semicolons. Keep changes focused and preserve the overlay’s visual behavior unless the change explicitly requires otherwise.
- Keep authoritative simulation state in ParticleSystem and refs. Preserve one quantized image pixel per particle; do not mix presentation-only particles into material occupancy or thermal/reaction passes.
- Keep worker/main physics behavior aligned, preserve transferable ownership and generation checks, and retain changed-prefix GPU upload discipline. Keep core and WebGPU Three.js entrypoints in the same vendor chunk.
- Treat vendor/chatbus as a pinned upstream snapshot. Preserve third-party notices, license metadata and the build’s emitted license assets; see [NOTICE](NOTICE) and [LICENSE](LICENSE).
- Never embed credentials in public builds. Pages has its own environment prefix; any exposed client variable is visible to users.
- Rebuild the checked-in Wasm binary when shipping Rust kernels change, with the CI-pinned compiler. Do not bypass the reproducibility check.
- Add deterministic regression coverage for behavior changes. Preserve strict zero-warning lint; run the applicable checks in the documentation index. Report tests that were not run and do not claim native OBS or live-provider verification from unit tests alone.

## Project-local skills

- [Material/reaction changes](.agents/skills/add-material-or-reaction/SKILL.md)
- [Rust/Wasm image kernels](.agents/skills/modify-wasm-core/SKILL.md)
- [Physics worker changes](.agents/skills/physics-worker-change/SKILL.md)

Read the matching skill before changing that subsystem. Cross-cutting changes may require more than one skill.
