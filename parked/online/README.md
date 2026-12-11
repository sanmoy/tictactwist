# Parked: online "Play a Friend" UI (2026-12-11)

Online 2-player mode is built and tested locally but **parked** (user decision, 2026-12-11) so the
current game can be released first. Nothing here is loaded by the live site.

- `index.html`, `style.css`, `game.js` here are snapshots of the online-mode UI as built and
  tested on 2026-12-11 (home screen, Play a Friend, invite, join, online game bar).
- Still live in the repo and unchanged: `online.js` (client), `server/` (Node room server),
  `tools/test-online.js` (13 passing tests), `docs/ONLINE.md` (finalised design and protocol).
- `game.js` at the repo root still has the online hooks (`gameMode = 'online'`,
  `applyOnlineState`, `onlineHooks`), inert unless `online.js` is loaded.

To resume: compare these snapshots with the current root files and merge the online screens
into the new layout (themes, side panel, difficulty). See docs/ONLINE.md.
