# Hitumote developer documentation

- [Architecture reference](ARCHITECTURE.md) — subsystem ownership and contracts.
- [Troubleshooting](TROUBLESHOOTING.md) — chat, images, rendering, physics and settings.
- [Contributor guide](../AGENTS.md) — project conventions and specialized procedures.
- [Changelog](../CHANGELOG.md) · [Third-party notices](../NOTICE) · [License](../LICENSE).

## Developer qualification

Use Node.js 22 or newer and the pnpm version pinned in package.json. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm type-check
pnpm lint
pnpm exec vitest run --maxWorkers=4
pnpm build
pnpm build:pages
git diff --check
```

For shipping Rust/Wasm changes, use the compiler pinned in [CI](../.github/workflows/ci.yml). The current commands are:

```sh
rustup toolchain install 1.100.1 --profile minimal --component rustfmt --component clippy --target wasm32-unknown-unknown
export RUSTUP_TOOLCHAIN=1.100.1
cargo fmt --manifest-path crates/noita-core/Cargo.toml -- --check
cargo clippy --locked --offline --manifest-path crates/noita-core/Cargo.toml --all-targets -- -D warnings
pnpm wasm:test
pnpm wasm:build
git diff --exit-code -- utils/noita_core.wasm
```

When deliberately changing the binary, review and stage the regenerated asset before comparing a repeat build to the index. Rust is not required for normal frontend builds.

## Evidence and limitations

The December 14 documentation checkpoint passed TypeScript, strict lint, all 743 tests across 110 files, and both production builds. Both builds emitted all five expected license/notice files byte-for-byte. The Pages build excluded two injected dummy Twitch environment values; this is a targeted regression check, not a comprehensive security audit.

The automated suite exercises the application and its simulation contracts. It is not a substitute for native OBS/CEF or prolonged real-chat testing. WebGPU preference does not prove hardware WebGPU was used. Cache limits bound retained assets, not total browser memory.

Optional `pnpm profile:renderer` uses local Chromium to measure selected frame and upload behavior; `pnpm wasm:bench` measures warmed kernel/pipeline costs. Neither is a universal FPS guarantee. See [performance and verification](../README.md#performance-and-verification). The thermal experiment is not a shipping backend.

Both builds must preserve the distributed license and notice assets. For public deployment, check that the Pages bundle excludes local credential values and that public-prefixed values contain no secrets. The workflow publishes Pages only on qualifying main-branch runs in the public repository.
