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
