---
name: modify-wasm-core
description: Use when changing the shipping Rust/Wasm image kernels or TypeScript ABI bridge, including kernel crossover selection. Not for unrelated TS-only image changes or the benchmark-only thermal experiment.
---

# Shipping Rust/Wasm image kernels

Read crates/noita-core/src, utils/wasmCore.ts, the reference TS kernels and parity tests. The CI workflow is the authority for the toolchain pin and build sequence; do not use an arbitrary newer compiler.

1. Keep the production crate dependency-free and offline-buildable. Preserve workspace bounds, invalid-input return behavior, first-index tie-breaking, exact host-prepared Lab values and edge-clamped contrast/morphology semantics. Establish a failing parity test before changing behavior.
2. When the exported ABI/layout changes, update abi_version and its TS check together. Obtain typed views after prepare/image_prepare, which may grow memory; copy returned results out before another job. Preserve optional Wasm and null-on-error TS fallback, including conservative crossover selection.
3. Install the exact CI-pinned toolchain and target only if missing. Use the pinned RUSTUP_TOOLCHAIN for formatting, Clippy, native tests and pnpm wasm:build (see docs/README.md developer qualification). Rebuild utils/noita_core.wasm with source changes and check a second rebuild matches the staged binary. Never hand-edit generated Wasm.
4. Run:

```sh
pnpm type-check
pnpm lint
pnpm exec vitest run tests/wasmQuantizer.test.ts tests/wasmPixelOE.test.ts tests/pixelOEResize.test.ts tests/quantizePipeline.test.ts
```

Use pnpm wasm:bench for a measured crossover change; validate the real bundled worker and fallback if changing browser wiring. Do not interpret a kernel benchmark as overlay FPS.

Selection examples: Rust morphology or ABI/crossover change → use; TypeScript-only Bayer matrix change → do not use.
