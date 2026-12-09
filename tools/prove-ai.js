// Exhaustive proof that the game AI (solver-core.js bestMove) plays perfectly.
//
// For each AI side (X and O), walks every game the opponent can force: at opponent turns
// every legal move (including lifeline uses) is tried; at AI turns the AI's actual move is
// played (all 4 random centre openings when the AI is X). Checks, against the independent
// exact solver in tools/solve-exact.js:
//   1. The AI never loses.
//   2. Every AI move keeps the exact game value (never throws away a win or a draw),
//      so the AI wins every game in which the opponent errs into a lost position.
//
// Run: node --max-old-space-size=20000 tools/prove-ai.js
'use strict';

const path = require('path');
const { createSolver, getValidMoves, isAdjacent, WINNING_LINES } = require(path.join(__dirname, '..', 'solver-core.js'));
const { createExact } = require('./solve-exact');

const ai = createSolver();
const exact = createExact(true); // the game always has the lifeline

const wins = (board, p) => WINNING_LINES.some(l => l.every(i => board[i] === p));
const CENTERS = [5, 6, 9, 10]; // the AI's random opening choices (solver-worker.js)

function prove(aiSide) {
    const memo = new Map(); // position -> { outcome (AI view, worst case), games }
    const stats = { aiDecisions: 0, valueViolations: 0, losses: 0, aiWinPositions: 0, examples: [] };

    function key(board, last, ll) { return board.map(c => c || '.').join('') + last + (ll ? 1 : 0); }

    // Returns { outcome: AI-view result vs worst-case opponent (1/0/-1), games: number of complete games }
    function walk(board, last, turn, ll) {
        const k = key(board, last, ll);
        const hit = memo.get(k); if (hit) return hit;

        const moves = getValidMoves(board, last, turn, ll);
        let res;
        if (moves.length === 0) {
            res = { outcome: 0, games: 1 };
        } else if (turn === aiSide) {
            const choices = board.every(c => c === null)
                ? CENTERS.map(m => ({ move: m, lifelineUsed: false }))
                : [ai.bestMove(board, last, turn, ll)];
            const posValue = board.every(c => c === null) ? null : exact.value(board, last, turn, ll);
            if (posValue === 1) stats.aiWinPositions++;
            let outcome = 1, games = 0;
            for (const c of choices) {
                stats.aiDecisions++;
                const nb = board.slice(); nb[c.move] = turn;
                const used = turn === 'O' && last !== -1 && isAdjacent(c.move, last);
                const nll = ll || used;
                const next = turn === 'X' ? 'O' : 'X';
                let r;
                if (wins(nb, turn)) r = { outcome: 1, games: 1 };
                else r = walk(nb, c.move, next, nll);
                // Value check: exact value after the AI's move must equal the position value.
                if (posValue !== null) {
                    const after = wins(nb, turn) ? 1 : (-exact.value(nb, c.move, next, nll) || 0);
                    if (after !== posValue) {
                        stats.valueViolations++;
                        if (stats.examples.length < 5) stats.examples.push({ board: board.join(','), last, ll, move: c.move, posValue, after });
                    }
                }
                outcome = Math.min(outcome, r.outcome);
                games += r.games;
            }
            res = { outcome, games };
        } else {
            let outcome = 1, games = 0;
            const next = turn === 'X' ? 'O' : 'X';
            for (const m of moves) {
                const nb = board.slice(); nb[m] = turn;
                const nll = ll || (turn === 'O' && last !== -1 && isAdjacent(m, last));
                let r;
                if (wins(nb, turn)) { r = { outcome: -1, games: 1 }; stats.losses++; }
                else r = walk(nb, m, next, nll);
                outcome = Math.min(outcome, r.outcome);
                games += r.games;
            }
            res = { outcome, games };
        }
        memo.set(k, res);
        return res;
    }

    const t = Date.now();
    const root = walk(Array(16).fill(null), -1, 'X', false);
    return { aiSide, ...root, positions: memo.size, secs: (Date.now() - t) / 1000, ...stats };
}

let ok = true;
for (const side of ['O', 'X']) {
    const r = prove(side);
    const label = { 1: 'AI wins', 0: 'Draw', '-1': 'AI LOSES' }[r.outcome];
    console.log(`\nAI plays ${side}`);
    console.log(`  worst-case result vs perfect opponent: ${label}`);
    console.log(`  complete games enumerated: ${r.games.toLocaleString()}  (distinct positions ${r.positions.toLocaleString()})`);
    console.log(`  AI decisions checked: ${r.aiDecisions.toLocaleString()}  | positions where AI had a forced win: ${r.aiWinPositions.toLocaleString()}`);
    console.log(`  games lost by AI: ${r.losses}  | moves that dropped exact value: ${r.valueViolations}`);
    if (r.examples.length) console.log('  examples:', r.examples);
    console.log(`  time ${r.secs}s`);
    if (r.losses || r.valueViolations || r.outcome < 0) ok = false;
}
console.log(ok ? '\nPROOF PASSED: AI never loses and never drops a win or draw.' : '\nPROOF FAILED');
process.exit(ok ? 0 : 1);
