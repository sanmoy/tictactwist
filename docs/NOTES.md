# Tic Tac Twist — notes & findings

Newest entries at the bottom. Dates are absolute.

## 2026-12-09 — "Draw not detected" investigation (resolved: valid behaviour)
- Draw check (`game.js` executeMove → getValidMoves) is correct.
- Apparent misses happen when it's O's turn, every empty cell is adjacent to X's last move, and O's lifeline is unspent. O still has legal (lifeline) moves, so the game continues. The UI renders all empty cells as `blocked-cell`, so the board looks frozen; clicking just shakes until "Use Lifeline" is pressed.
- Repro (Local 2-Player): X0 O2 X4 O3 X1 O8 X6 O12 X10.
- The lifeline move matters there: 5/7/9/15 draw, 11/13/14 lose for O (perfect play).
- **Decision (user):** valid case, no rule or UI change needed. At most, tell the player what's going on.

## 2026-12-09 — Game-theoretic value (exact solve, `tools/solve-exact.js`)
Exhaustive memoised minimax, no bound caching. Openings reduce to 3 symmetry classes (corner 0, edge 1, center 5).

| X opening | No lifeline | With O lifeline |
|---|---|---|
| Corner (0,3,12,15) | **X wins** (every O reply loses) | Draw |
| Edge (1,2,4,7,8,11,13,14) | Draw | Draw |
| Center (5,6,9,10) | Draw | Draw |

- Without the lifeline, X wins with perfect play **only by opening in a corner**; edge/center openings are draws. So "X always wins" holds for corner openings, not every opening.
- With the lifeline, the game is a draw from every opening — lifeline fully neutralises X's corner win.
- After a corner opening, O must **not** use the lifeline immediately on 1, 4 or 5 (adjacent to the corner) — those lose; all other replies draw.
- After a center opening (5), O replies 6 or 9 lose; others draw.
- Solve sizes: ~10.5M states (no lifeline, ~7s), ~40M states (lifeline, ~42s, needs ~14GB heap and sharded Maps).

## 2026-12-09 — AI fixed to perfect play, proven exhaustively
**Bug (confirmed):** old `solver-worker.js`, `game.js` runMinimax and `simulate.html` stored alpha-beta results in the transposition table as exact even when pruned (only a bound). Proof run against the old worker (from git HEAD `b616d8e`):
- AI as O **could lose**: 2 losing lines. E.g. X1, O5, X12 (lifeline spent): old AI played 0 → forced loss.
- 6 positions where it dropped a forced win to a draw (or a draw to a loss).

**Fix:** new `solver-core.js` — one exact solver shared by the worker (`importScripts`), `game.js` (fallback + dev hints), `simulate.html` and Node tools.
- Negamax, win/draw/loss values, alpha-beta, TT entries flagged EXACT/LOWER/UPPER. TT is position-only, so the worker keeps it across moves (cleared above 8M entries).
- Rule helpers `isAdjacent` / `getValidMoves` now live only in the core; `game.js` uses them (`checkWin` with line highlighting stays in game.js).
- Move choice: highest exact value → immediate win → tie-break by "trap score" (share of opponent replies that lose) → centre/corner → lowest index. Deterministic except the random centre opening.
- Speed: hardest AI move ~0.2–0.8 s (first reply after an opening); later moves ~ms.

**Proof (`node --max-old-space-size=20000 tools/prove-ai.js`, ~90 s):** at opponent turns every legal move (incl. lifeline) is tried; at AI turns the AI's real move (all 4 random centre openings). Checked against the independent `tools/solve-exact.js`.

| AI side | Games enumerated | AI decisions | Losses | Value drops | vs perfect opponent |
|---|---|---|---|---|---|
| O | 77,882 | 54,978 | 0 | 0 | Draw |
| X | 162,152 | 151,955 | 0 | 0 | Draw |

So the AI never loses and converts every opponent mistake that creates a forced win. It cannot win against perfect play (the game value is a draw).

## Known issues
- `test-minimax.js` is legacy (no lifeline, old buggy TT scheme). Superseded by `tools/prove-ai.js`; safe to delete.
- Browsers may cache old `solver-worker.js` after edits — hard-reload when testing.

## 2026-12-09 — AI opening: 60% corner, 40% other cells
- Previously the AI as X always opened on a random centre (5, 6, 9, 10).
- Now `solver-core.js` `openingMove()`: 60% a random corner, 40% a random one of the other 12 cells. Used by the worker and the file:// fallback.
- Rationale (user decision): with the lifeline every opening is a draw, so this costs nothing; a corner leaves a human O the most losing first replies (3/15 vs centre 2/15, edge 0/15). Remaining 40% keeps variety.
- Proof rerun with all 16 openings: AI as X — 711,693 games, 424,872 AI decisions, 0 losses, 0 value drops. AI as O unchanged (77,882 games, 0/0).

## 2026-12-09 — Online 2-player mode: design decisions
- Full design: `docs/ONLINE.md`. Architecture: Azure Container Apps (scale-to-zero, max 1 replica, Node + WebSocket, rooms in memory). UI implemented in `index.html` + `online.js` (prototype page removed).
- Home screen = **vs Computer** and **Play a Friend** only. **Local 2-Player (Pass & Play) is hidden from the UI but its code stays in `game.js`.** Don't delete it.
- Host picks X or O (no random). A `?room=CODE` link goes straight to the online join screen, with no mode or side controls.

## 2026-12-11 — Online mode built (local), not deployed
- Server `server/server.js` plus client `online.js`. `game.js` gained `gameMode = 'online'`; the server is authoritative and the client never applies its own moves.
- Tests: `node tools/test-online.js` (independent rule reference, 400 fuzzed games). Re-run after any rule or server change, and keep the server's rules in sync with `solver-core.js` (the server imports it).
- While a waiting room's host is away (sharing in WhatsApp), the room is kept for 10 min, not just the 2-min seat grace.
- The in-app Browser pane needs per-origin approval, so a LAN-IP page couldn't reach :8787 there. curl over the LAN IP works and the macOS firewall allows node and python, so phones should connect.
- Not done: Dockerfile, Azure deployment, `PROD_SERVER_URL`.

## 2026-12-11 — Online mode PARKED; release-polish round
**Online parked (user decision).** Release the current game first. Code and design kept: `online.js`, `server/`, `tools/test-online.js` (still passes), `docs/ONLINE.md`. The online UI (home, Play a Friend, invite, join screens) is snapshotted in `parked/online/` because `index.html`/`style.css` were rebuilt. `game.js` keeps its inert online hooks. The earlier "hide Local 2-Player" decision is reversed for now: the landing page matches the published one, with "Local 2-Player" renamed **"vs Human"**.

**UI changes (user requests):**
- 🎨 theme button (top-right of the header, like Chinese checkers) cycles 4 flat themes: Paper & Ink (default), Midnight Citrus, Sage Studio, Mono Pop. Saved in `localStorage` key `tt-theme`; `?theme=<id>` forces one. Applied by an inline script in `<head>` before first paint. CSS: `[data-theme]` variable blocks at the top of `style.css`; list in `THEMES` (game.js) and the inline script.
- Layout: phones = one column (title, status, board, options, rules). Tablet portrait = same, wider. Landscape ≥768 px wide and ≥500 px tall (iPad landscape, desktops) = board left, title + options + rules in a side panel.
- ★ after the title and a "★ Rules below" link scroll to the rules and flash them (link hidden in landscape, where rules are always visible).
- Game-over dialog: You win / The computer wins / Player X wins / Stalemate, with New Game and View Board (Esc or backdrop also closes).
- AI replies wait at least 450 ms; the spinner shows only after 700 ms. Late AI replies from a reset game are ignored (request id). Previously a reset during a slow Hard reply could apply the old move to the new game.
- Assets carry `?v=` (bump on every deploy); the worker reuses it for `importScripts`.

**Difficulty levels (`ai-levels.js`, worker + fallback).** Hard = the proven perfect solver, unchanged (prove-ai.js re-run: PROOF PASSED). Easy/Medium = depth-limited negamax with a static line heuristic (open lines weighted 1/4/16, unspent lifeline +3 for O), random noise on root scores, always takes an immediate win, and spends O's lifeline only to block a winning square or when nothing else is legal (otherwise Medium wasted it on move 1). Easy: depth 1, noise 50. Medium: depth 2 (sees the opponent's immediate win, so it blocks), noise 30. Default level: Medium (later changed to Hard, see below).

Measured with `node --max-old-space-size=8000 tools/sim-levels.js 1000 7` (1000 games per row, AI half X / half O). Human stand-ins: novice = random legal; casual = wins/blocks if possible, keeps lifeline, else random; careful = casual + never allows an immediate AI win; perfect = exact solver. Mistake = AI move that lowers the exact game value.

| Level | vs novice (H/D/AI) | vs casual | vs careful | vs perfect | AI mistakes/move |
|---|---|---|---|---|---|
| Easy | 11/20/69 | 46/31/23 | 41/37/22 | 72/28/0 | ~24% |
| Medium | 3/27/71 | 13/55/32 | 14/56/30 | 43/57/0 | ~16% |
| Hard | 0/1/100 | 0/9/91 | 0/8/92 | 0/100/0 | 0% |

Tuning notes: noise has a floor effect at depth 2 (noise 30→40 only moved careful-human wins 13%→15%); depth 2's blocking is what makes Medium solid. Real humans who build double threats should beat Medium more often than the "careful" stand-in does. Tune with `CONFIGS='{"name":{"depth":2,"noise":30}}' OPPS=careful,perfect node tools/sim-levels.js 1000`.

## 2026-12-11 — Small follow-ups (user)
- Default difficulty is now **Hard** (was Medium).
- Lifeline label "P2 Lifeline" → **"Second Player Lifeline"**.
- Online code, design and the parked UI snapshot are committed to the repo so work can resume on another machine.

## 2026-12-12 — Analytics added (branch `analytics`, not published)
- Own GA4 property "Tic Tac Twist" (569255835, G-48VQECMGVK). First wired to the Zen Triangle property; switched 2026-12-12 at the user's request: one property per game (Chinese checkers will get its own). The 13 Tic Tac Twist custom definitions first registered in the Zen property were archived 2026-12-12 (Zen keeps only Game Name, Stage Number, Time to Complete Stage). Details: docs/ANALYTICS.md.
- Events: game_start (on first move), game_end, game_abandoned, theme_change, rules_view. Verified locally via `window.dataLayer` with scripted games (vs Computer, vs Human, mid-game difficulty change, page close).
- Age/gender: only via Google Signals, which small traffic mostly hides (thresholding). Not enabled; user to decide.
- Custom definitions registered in GA 2026-12-12 (9 dimensions, 4 metrics). Pending: Data Studio dashboard (needs the user to authorise Data Studio API), publish.

## 2026-12-12 — Full-board draw vs stalemate
- End messages now split: board full with no winner → "Board full! It's a Draw." / dialog "It's a draw!"; squares left but none legal for the side to move → "Stalemate!" (unchanged). Both still report `result: draw` to analytics.
- `tools/count-endings.js` enumerates every reachable position (with lifeline, 84.7M): 85,440 distinct full-board-draw finals and 1,118,572 stalemate finals, so both endings occur. Examples (cells 0–15) — full board: 0,1,3,4,2,8,6,13,11,9,7,14,5,15,12,10; stalemate: 0,1,3,4,2,8,6,12,5,7,9,11,13,15. Both replayed in the browser (vs Human) and showed the right message.
- Theme name toast removed (it pushed the layout down/up on every 🎨 click).
