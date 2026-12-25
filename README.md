# Hitumote

**Every pixel has a life of its own.**

Hitumote turns live Twitch and Kick chat emotes into reactive pixel matter. Inspired by Noita and falling-sand games; independent and not affiliated with the game or its developers.

**Requirements:** A modern browser with WebGL2 (Chrome/Edge/Firefox latest, or OBS Browser Source). WebGPU is optional. A hardware GPU is recommended for large particle counts. For local development use Node.js 22+ and pnpm 10.30.3. Rust is only needed when rebuilding the checked-in Wasm kernels.

## Quick Start

```bash
pnpm install
pnpm dev
```

Open `http://127.0.0.1:3000` (use the port printed by Vite if it differs). Enter a Twitch and/or Kick channel in settings and connect. Saved settings are scoped to the browser origin, so keep the same hostname and port to reuse them.

## Development

```bash
pnpm lint          # strict lint: zero warnings or errors
pnpm type-check    # type-check
pnpm exec vitest run # run tests once
pnpm build          # production build
pnpm preview        # serve production build locally
```

## Environment Variables

| Variable | Default | Purpose |
|----------|---------|---------|
| `VITE_SKIP_EMOTE_WORKER` | `false` | Set to `true` to bypass the OffscreenCanvas bitmap processor. The separate quantization pool can still use workers. |
| `VITE_TWITCH_ACCESS_TOKEN` | *(optional)* | Twitch user access token (`user:read:chat`) for Chatbus EventSub; anonymous TMI is used when omitted or unavailable |
| `VITE_TWITCH_CLIENT_ID` | *(optional)* | Twitch client ID paired with the EventSub token |

The standard Vite build can embed referenced environment values in client JavaScript. Use personal credentials only in a trusted local environment; never publish an authenticated build.

Kick connections are managed by Chatbus, which negotiates Kick's current realtime transport and connection details. No Kick Pusher environment variables are needed. Keep transport credentials and provider negotiation in Chatbus rather than the overlay.

**Kick connection:** local Vite dev/preview automatically prefers the shared
Chatbus same-origin relay, using the shared Chatbus implementation. Use the local
`http://127.0.0.1:3000` overlay URL for dev, or the printed local preview URL after building.
The relay uses anonymous negotiated Kick realtime, not an OAuth sign-in,
webhook, or separately provisioned service. Hitumote requests live messages
only. Third-party and custom emote catalogs remain overlay-owned.
If the local relay is unavailable, the direct Chatbus browser path remains
the compatibility fallback; hosted browser connectivity is not guaranteed.

## Static hosting (including GitHub Pages)

Build with `pnpm build:pages` and serve the resulting `dist-pages/` directory under the chosen project URL. The Pages build uses relative asset paths, omits the local Chatbus relay, and selects Chatbus's browser-only Kick source. BetterTTV images in the Pages build use the restricted shared emote image service already hosted by Sketchy Chat. Cached local rewrite URLs are converted back to their original CDN source before routing; other providers remain direct. Only `VITE_NOITA_PUBLIC_`-prefixed variables are exposed by this build; keep credentials out of that namespace. Twitch anonymous chat remains available subject to provider connectivity, and Kick depends on the public Chatbus transport configuration and browser networking. The shared image service permits the project Pages origin and only approved image URLs; unavailable, unsupported or oversized assets may still fall back to a substitute image. Provider availability can change. The GitHub Pages URL is https://myrqyry.github.io/hitumote/ once deployment succeeds.

The bundled Chatbus source is pinned in [UPSTREAM_COMMIT](vendor/chatbus/UPSTREAM_COMMIT), with its license and notices preserved.

## URL Parameters

| Parameter | Purpose |
|-----------|---------|
| `channel=<name>` or `channels=<name>` | Override the Twitch channel on load, including for startup auto-connect. `channel` takes precedence when usable; a comma-separated value selects only the first usable name. |
| `stats=true` | Show FPS overlay |

New settings default to **Fall** assembly: pixels descend into their targets over 900 ms. Existing saved assembly preferences are preserved; change the style in Settings → Lifecycle & Break → Assemble.

## Offline Physics Sandbox

Open **Settings → Triggers → Physics Sandbox** while both chat platforms are disconnected. Spawn one of three bundled sample emotes, drop real material pixels, try an explosion or vortex, or clear the sandbox. Expand a custom trigger and press **Preview Trigger** to test its current action without sending a chat event. Breakout also has a bundled offline preview.

These actions use the actual overlay canvas, so they can appear in OBS if this browser source is being captured. Use a private preview or a non-live scene for testing. The controls are disabled while either platform is connecting, connected, reconnecting, or in an error state. Clear and Breakout reject a preview request while emote work is queued, rather than discarding an in-flight spawn. Retry once the queue is empty. Connecting to a nonempty channel cancels queued preview requests and clears the offline sandbox scene if it was used, including its effects and leftover material from an earlier disconnected session. Live queue entries are preserved. An already-running image decode may finish before the serial spawner can process the next live item. Connecting a second platform does not clear the live scene.

## Material customization and access

- **Settings → Advanced → Material & Reaction Overrides**: edit material properties and reaction rules, then select **Apply Overrides** to activate staged changes independently of an engine restart.
- Moving material pixels can react with settled material from previous emotes. Strong approaches can dislodge loose piles; rigid supports remain stable. Destruct fragments use swept collision against settled material, obstacles, canvas boundaries and visible pixels of other intact emotes without damaging their images. They can ricochet up to three times per motion update and slide along intact bodies at low downward speeds. Hard swept impacts can awaken loose piles without restarting their remain lifetime. New dust, frost, vapor and shock-ring animations are available in the reaction override editor.
- **Settings → Access**: control which subscriber, VIP and moderator roles receive full matter access. Bits boosts increase reaction intensity and destructive force; they do not multiply the emote's particle count.
- Invalid saved settings are recovered independently, retaining valid custom emotes, triggers and boost thresholds when individual entries cannot be validated. Failed material override saves keep the draft available for retry. Material selectors display customized names, and acid reactivity inherits the material default unless overridden.

## OBS Integration

1. Run the app (`pnpm dev`, or `pnpm build && pnpm preview` for the local production build). A static hosted build does not provide the local Kick relay.
2. Under **Settings → Advanced → Canvas**, leave Width and Height at `0 × 0` (the default) to match the browser-source viewport automatically, or set a fixed size if you prefer. Connect channels.
3. In OBS: **Sources → Add → Browser**.
4. URL: `http://127.0.0.1:3000` (dev; check the printed port) or the printed loopback preview URL. Use a hosted URL only for transports supported by that deployment. Append `?stats=true` while tuning FPS.
5. Set OBS Browser Source Width/Height to your stream resolution (e.g. `1920` × `1080`). If you chose a fixed app canvas size, match it here.
6. Check **Shutdown source when not visible** only if you want it fully paused off-scene.
7. Enable **Control audio via OBS** only if needed; the overlay itself is silent.
8. The overlay background is transparent. Leave OBS Browser Source custom CSS empty or use `body { background-color: rgba(0, 0, 0, 0); }`.

During setup, use `?stats=true` to confirm frame rate stays healthy under chat load.

## Custom Emotes

Add your own emotes in **Settings → Emotes → Custom Emotes**:

1. Enter a **code** — the text that will be replaced in chat (e.g. `hitu_doge`).
2. Provide an **image URL** (`https://…`) or click **Upload Image** to use a file from your computer (stored as a data URL).
3. Click **Add Emote**. Repeat for more; remove any with its red button.

Custom emotes take precedence in text-code matching and work on both Twitch and Kick channels. Provider-native emote ranges still win when supplied in the chat message. Custom emotes persist in the app settings. Unsupported URLs, oversized image values and invalid codes show an error without clearing the draft.

## Tech Stack

React 19, TypeScript, Vite, Tailwind CSS v4, React Three Fiber, @react-three/postprocessing, Chatbus, tmi.js (anonymous Twitch fallback), Zod, GSAP.

### Runtime architecture

The shared processing pipeline preserves **one quantized image pixel per material particle**. Animated emotes retain transparent reserved positions during playback so later frames can reveal them; when an emote breaks apart, invisible positions are discarded rather than becoming hidden pile debris. Both image workers share PixelOE reduction, Lab k-means, theme palette assignment and dithering. A small bundled Rust/Wasm module accelerates expensive image kernels; TypeScript handles small jobs and provides a transparent fallback when Wasm is unavailable. Frame-local material classification caches repeated RGB and Lab calculations without bypassing spatial context. If image workers fail, the main-thread quantizer retains palette assignment and dithering. Known BetterTTV zero-width overlays share consistent composition geometry across static and animated images. Image loading tries alternate formats, including WebP fallback when AVIF fails, with bounded per-attempt deadlines. Provider cache refreshes retain usable stale emotes on failure, with bounded memory fallback when browser storage cannot be written.

The custom cellular/particle simulation uses persistent grids, swept multi-impact collisions, chemistry between moving and settled material, and recycled transferable worker snapshots. Thirteen worker particle fields share a capacity-aligned backing buffer. Occupied row bands and adaptive coarse-grid clearing avoid unnecessary copies. Numbered worker requests are validated; a one-second unanswered-request deadline restores main-thread motion. Worker material flags distinguish sand and gas from other solids and gases, and returned velocities preserve net intervening main-thread impulses. Known fade/velocity presets use cached lookup tables; custom curves and null defaults retain exact evaluation. The authoritative particle pool remains TypeScript; Rust thermal diffusion is an experimental benchmark only, not a shipping backend.

React Three Fiber renders square/circle pixels using direct translation/scale matrices and independent trail, reaction-effect and glow layers. Empty layers are hidden; changed attributes upload only the active prefix, and unchanged square/circle attributes skip uploads. WebGPU is preferred when available, with WebGL fallback. Fully decoded animated emotes reuse immutable processed frames and maps with independent playback clocks.

### Performance and verification

Selected local measurements (specific fixtures, not universal device or FPS guarantees):

| Workload | Reference | Optimized |
|---|---:|---:|
| PixelOE 128×128 → 32×32 | 53.84 ms | 8.31 ms |
| Advanced material mapping 64×64 / 42 colors | 33.31 ms | 11.66 ms |
| 250,000 pulse curve evaluations | 3.6 ms | 0.6 ms |
| 16,000 particle transforms | 374.7 µs | 217.5 µs |
| Two sparse occupancy layers at 320×180 | 450 KiB | 3.75 KiB logical data |
| Unchanged 400-pixel square emote, WebGL updates per frame | 5,056,000 bytes (original) | 0 bytes |

Repository qualification runs the complete Vitest suite, TypeScript, strict ESLint and both production builds. See the [developer documentation](docs/README.md) for commands and evidence boundaries. The curve measurement is an isolated Chromium microbenchmark, not whole-frame acceleration. The renderer measurement excludes initial GPU allocations. Changed matrix data still uploads the live matrix prefix. Native OBS/CEF, hardware WebGPU and long-running live chat performance have not been qualified by these tests.

### Rebuilding the Rust/Wasm image kernels

The checked-in `utils/noita_core.wasm` asset allows the regular pnpm build and
development server to run without a Rust installation. Only developers
changing `crates/noita-core` need the toolchain. The verified compiler is
Rust 1.100.1 with the `wasm32-unknown-unknown` target; CI rebuilds and compares
the binary, runs native Rust tests, formatting and Clippy, and executes
the TypeScript/real-Wasm parity tests.

```sh
rustup toolchain install 1.100.1 --profile minimal --component rustfmt --component clippy --target wasm32-unknown-unknown
# Use the installed rustup toolchain on PATH.
pnpm wasm:test
pnpm wasm:build
pnpm wasm:bench
```

For reproducibility use the verified compiler (e.g. set
`RUSTUP_TOOLCHAIN=1.100.1` in your environment). Rebuild the asset after
modifying the crate. Benchmarks are opt-in and report warmed pipeline costs,
not OBS frame rates.

## Documentation

- [Developer documentation](docs/README.md)
- [Architecture reference](docs/ARCHITECTURE.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Contributor guide](AGENTS.md)
- [Changelog](CHANGELOG.md)
- [Third-party notices](NOTICE)

## License

Original Hitumote material is licensed under [Elastic License 2.0](LICENSE), a source-available license. Third-party material retains its own terms. The vendored Chatbus snapshot preserves its original [license](vendor/chatbus/LICENSE) and [notice](vendor/chatbus/NOTICE). PixelOE-derived material retains [Apache 2.0](licenses/pixeloe/LICENSE), with both the original implementation and JavaScript port credited in [NOTICE](NOTICE).


### Synapse Browser Link

In OBS, add Hitumote as a Browser Source. Open **Tools → Synapse Browser Link**
(Timeline), select the Hitumote source, and Save. The settings sidebar shows
waiting, linked (no fresh native signal), or live status. The link reconnects
when the source is shown; a changed URL or local file requires linking again.
Arm Timeline Crowd Conductor for audience levels, or load/play an authored
music-intent track. There are no ports, tokens or additional services.
Native signals affect only an alpha-aware glow on the visible particle canvas,
not physics, spawn queues, chat, saved settings or the settings sidebar.
Stale signals clear independently, and reduced-motion preferences suppress
the effect. Ordinary browser use remains unchanged without OBS.
