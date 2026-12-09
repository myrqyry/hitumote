# Pinned Chatbus runtime snapshot

Use the exact tracked runtime snapshot (src and package.json) from
UPSTREAM_COMMIT. Noita follows the same vendoring policy as Sketchy Chat
and Overlay Kit so builds do not require local sibling checkouts or tokens
for a private repository. Never modify the vendored implementation.
Update from a clean verified upstream commit with git archive, update the
receipt, reinstall the lockfile and run the consumer verification gate.

The pinned browser-capable snapshot includes an optional Node-only YouTube
reader. Keep `youtube-chat-next` at the exact upstream-declared version in
Noita's development dependencies as well: the root TypeScript project
checks the original vendored source, which cannot resolve pnpm's private
file-package dependency links. This mirrors Overlay Kit's host dependency
resolution without editing Chatbus or adding YouTube support to Noita.
The reader is not part of either browser bundle.
