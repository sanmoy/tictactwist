# Tic Tac Twist — project guide for Claude

4x4 tic-tac-toe variant with an adjacency rule and a one-time lifeline for Player 2. Static site: plain HTML/CSS/JS, no build, no dependencies.

## Run
- `python3 -m http.server 8790` from repo root, open http://localhost:8790 (port 8000/8765 are used by other local projects).
- `.claude/launch.json` defines the `tictactwist` preview config.
- Must be served over HTTP (Web Worker). Under `file://` the game falls back to a main-thread solver.

## Publish
- GitHub Pages serves `main` (repo root) at https://nascentsoftware.com/tictactwist/ — merging to main redeploys (~1 min). Every file in the repo is public there.

## Files
- `index.html` / `style.css` — UI shell and styling.
- `solver-core.js` — **single source of truth** for move rules and the perfect-play solver (negamax, W/D/L, alpha-beta, bound-flagged TT). Loaded by the worker, game.js, simulate.html and Node tools.
- `game.js` — state, win check/highlight, UI rendering, draw detection, main-thread fallback (file://), dev hint easter egg (click title 5x in 3s).
- `solver-worker.js` — thin Web Worker wrapper around solver-core.
- `simulate.html` — in-browser per-opening solve visualizer (with lifeline).
- `tools/solve-exact.js` — independent exact reference solver (do not merge with solver-core; it's the cross-check).
- `tools/prove-ai.js` — exhaustive proof the AI never loses / never drops value. **Run after any rule or AI change:** `node --max-old-space-size=20000 tools/prove-ai.js` (~90 s, must print PROOF PASSED).
- `test-minimax.js` — legacy, superseded by tools/prove-ai.js.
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
