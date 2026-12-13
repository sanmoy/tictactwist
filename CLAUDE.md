# Tic Tac Twist — project guide for Claude

4x4 tic-tac-toe variant with an adjacency rule and a one-time lifeline for Player 2. Static site: plain HTML/CSS/JS, no build. Optional Node server (`server/`) for online 2-player play.

## Run
- `python3 -m http.server 8790` from repo root, open http://localhost:8790 (port 8000/8765 are used by other local projects).
- Online play (parked) locally: also run `node server/server.js` (port 8787; first time `cd server && npm install`). Phones on the same Wi-Fi open `http://<Mac LAN IP>:8790/`. See docs/ONLINE.md.
- `.claude/launch.json` defines the `tictactwist` and `tictactwist-server` preview configs.
- Must be served over HTTP (Web Worker). Under `file://` the game falls back to a main-thread solver.

## Publish
- GitHub Pages serves `main` (repo root) at https://nascentsoftware.com/tictactwist/ — merging to main redeploys (~1 min). Every file in the repo is public there.

## Files
- `index.html` / `style.css` — UI shell and styling. Themes = `[data-theme]` variable blocks at the top of style.css (paper default, midnight, sage, mono); 🎨 cycles them, saved in localStorage `tt-theme`, `?theme=` forces one. Layout: one column on phones/tablet portrait; landscape ≥768×500 puts the board left and options + rules right. **Bump the `?v=` asset version in index.html on every deploy.**
- `solver-core.js` — **single source of truth** for move rules and the perfect-play solver (negamax, W/D/L, alpha-beta, bound-flagged TT). Loaded by the worker, game.js, simulate.html and Node tools.
- `ai-levels.js` — Easy/Medium AI (depth-limited search + heuristic + noise). Hard uses solver-core. Strength measured with `tools/sim-levels.js` (results in docs/NOTES.md); re-run it after changing levels.
- **Online mode is PARKED** (2026-12-11): `online.js` is not loaded; the online UI snapshot is in `parked/online/`. Kept as-is: `online.js`, `server/`, `tools/test-online.js`, `docs/ONLINE.md`.
- `online.js` — home/online screens + WebSocket client (server is authoritative; renders via `applyOnlineState` in game.js).
- `server/server.js` — online room/relay server; validates moves with solver-core.js. Not deployed yet (Azure Container Apps planned).
- `tools/test-online.js` — end-to-end server tests vs an independent rule reference. **Run after any rule or server change:** `node tools/test-online.js` (~3 s, must print ALL ONLINE TESTS PASSED).
- `docs/ONLINE.md` — online mode design, protocol, UI decisions, local phone testing.
- `game.js` — state, win check/highlight, UI rendering, draw detection, main-thread fallback (file://), dev hint easter egg (click title 5x in 3s).
- `solver-worker.js` — Web Worker: Hard → solver-core, Easy/Medium → ai-levels. Replies carry a request id; game.js drops replies from a reset game.
- `simulate.html` — in-browser per-opening solve visualizer (with lifeline).
- `tools/solve-exact.js` — independent exact reference solver (do not merge with solver-core; it's the cross-check).
- `tools/prove-ai.js` — exhaustive proof the AI never loses / never drops value. **Run after any rule or AI change:** `node --max-old-space-size=20000 tools/prove-ai.js` (~90 s, must print PROOF PASSED).
- `test-minimax.js` — legacy, superseded by tools/prove-ai.js.
- Landing page = published layout: Mode (vs Computer / vs Human), Play As, Difficulty (Easy/Medium/Hard, default Hard), Lifeline, New Game. (While online mode was active, Local 2-Player was hidden; with online parked it is back as "vs Human".)
- `docs/ANALYTICS.md` — Google Analytics 4 setup (own "Tic Tac Twist" property 569255835, G-48VQECMGVK; one GA property per game), game events and parameters, custom definitions to register. **Update it when changing events in game.js.** gtag only loads on nascentsoftware.com; test locally with `?analytics=debug` and read `window.dataLayer`.
- `feedback.js` + `docs/FEEDBACK.md` — "Send feedback" footer link to a Google Form (name, country, feedback); country pre-filled from the browser time zone. Form owner, IDs and notification setup are in docs/FEEDBACK.md.
- `docs/NOTES.md` — findings, decisions, known issues. **Read it before changing rules or AI.** Append new findings there.

## Rules (as implemented)
- Board cells indexed 0–15, row-major. Win = 4 in a row/column/main diagonal (10 lines).
- X always moves first. A player may not play in any cell adjacent (8-neighbourhood) to the opponent's last move.
- O (Player 2) has one lifeline: a single move that ignores the adjacency rule. Playing an adjacent cell as O auto-spends it.
- If the side to move has no legal move → Draw ("Stalemate"). Rule logic lives in `solver-core.js`; `tools/solve-exact.js` deliberately re-implements it as an independent check — update both if rules change.
- Game value with perfect play: draw from every opening (with lifeline). Without the lifeline, a corner opening is a forced X win.

## Working conventions
- Investigate and confirm with the user before fixing; reproduce in the browser preview when behaviour is in question.
- Don't commit unless asked.
