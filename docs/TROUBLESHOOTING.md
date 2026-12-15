# Overlay troubleshooting

Use the [architecture reference](ARCHITECTURE.md) to identify the owning subsystem. These are source-derived diagnostic paths, not a claim that every symptom has been reproduced on the current checkout.

## Emotes missing or replaced with placeholder pixels

- `components/hooks/useEmoteLoader.ts` falls back to a 24×24 placeholder after exhausting image candidates; image and fetch attempts have separate deadlines. Inspect the failing URL/status and browser console before changing rendering settings.
- For restrictive OBS/CSP hosts, Settings → Advanced → Static Compatibility Mode bypasses animation probing/frame decoding; it does not fix a blocked static image.
- Check `utils/emoteUrl.ts`: recognized BTTV CDN assets use the fixed same-origin rewrite in standard dev/Vercel deployments and the restricted shared pixel proxy in Pages. Never proxy arbitrary hosts.
- To isolate the bitmap worker, set `VITE_SKIP_EMOTE_WORKER=true` and restart/rebuild as appropriate. The separate quantization pool can still use workers. Compare pixels and settings between paths.

## Kick does not connect

- Dev/preview: open the exact local Vite origin shown at startup; inspect `/api/chatbus/status` and `/api/chatbus/live` on that origin. The relay is integrated into Vite, not a manually started helper.
- Pages: no local relay is present. Inspect connectivity and CSP for the public Chatbus transport configuration at https://myrqyry.github.io/chatbus/kick-public-transport.json and provider endpoints. A working local relay does not prove static-host connectivity.
- `services/kickService.ts` has an initial 15-second timeout. Capture the connection error and distinguish transport negotiation, subscription and emote failures. See [static hosting](../README.md#static-hosting-including-github-pages).

## Blank or unstable canvas

- `components/R3FCanvas.tsx` logs WebGPU initialization failures and falls back to WebGL. Try disabling Settings → Advanced → Prefer WebGPU, save and reload/restart the overlay.
- Context-loss recovery uses bounded retries and a failure-window circuit breaker. If disabled, inspect the console and refresh the browser source after resolving the underlying failure.
- Shift+H or the Show controls button restores hidden overlay controls. Keep OBS browser source dimensions aligned with the overlay and preserve transparent background.

## Stalled simulation or low FPS

- Enable FPS Monitor or append `?stats=true`; controls must not be hidden for the monitor to display.
- Inspect worker timeout/fallback messages in `utils/physicsEngine.ts`; determine whether main-thread fallback still advances particles. Reduce particle/trail budgets if saturated; inspect actual browser performance before changing physics.
- Run `pnpm profile:renderer` for an isolated Chromium renderer probe. It measures selected frame/attribute behavior, not native OBS or all hardware. See [qualification limitations](README.md#evidence-and-limitations).

## Rust/Wasm CI mismatch

- Check the toolchain pinned in `.github/workflows/ci.yml`; run the corresponding format, Clippy, native tests and Wasm rebuild commands in [developer qualification](README.md#developer-qualification).
- A binary diff after rebuilding may mean stale generated output or a toolchain mismatch. Inspect both before staging; never hand-edit the binary or bypass the reproducibility check.

## Settings or material overrides not saving

- Browser localStorage is origin-scoped; verify the same hostname/port and whether storage is blocked or full. Back up settings before clearing storage.
- `utils/settingsSchema.ts` recovers invalid individual fields; `utils/enforcedSettings.ts` defines overrides applied by the App/settings panel and defaults, not by raw storage reads/writes. A value forced by the UI normalization path is not a persistence failure.
- Material/reaction drafts remain available after a failed save. Apply Overrides commits that independent draft; retry after resolving storage problems. Emote catalog persistence can fall back to bounded memory.

[Back to documentation index](README.md)
