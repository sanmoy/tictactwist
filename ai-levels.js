// Tic Tac Twist — beatable AI levels (Easy, Medium).
// Hard uses the perfect solver in solver-core.js; this file never touches it.
//
// A level looks only `depth` plies ahead and then scores the board with a simple heuristic
// (open lines, weighted by how full they are). It always takes an immediate win and spends
// O's lifeline only to win, to block a winning square, or when nothing else is legal. Random
// noise on the root scores gives variety and the occasional slip. Strength is measured, not
// guessed: see tools/sim-levels.js and docs/NOTES.md.
(function (root) {
    'use strict';

    const core = root.TicTacTwistSolver || require('./solver-core.js');
    const LINES = core.WINNING_LINES;
    const LINES_AT = [];
    for (let i = 0; i < 16; i++) LINES_AT[i] = LINES.filter(l => l.includes(i));

    // depth: plies searched (1 = only its own move). noise: random +/- added to each root score.
    const LEVELS = {
        easy: { depth: 1, noise: 50 },
        medium: { depth: 2, noise: 30 },
    };

    const WIN = 10000;
    const LINE_W = [0, 1, 4, 16];   // value of an open line holding 1, 2, 3 own marks
    const LIFELINE_W = 3;           // an unspent lifeline is worth a little to O

    const other = p => (p === 'X' ? 'O' : 'X');

    function winsAt(b, m, p) {
        const ls = LINES_AT[m];
        for (let k = 0; k < ls.length; k++) {
            const l = ls[k];
            let n = 0;
            for (let t = 0; t < 4; t++) if (l[t] === m || b[l[t]] === p) n++;
            if (n === 4) return true;
        }
        return false;
    }

    // Static score from `me`'s point of view.
    function evaluate(b, me, lifelineSpent) {
        const opp = other(me);
        let s = 0;
        for (let k = 0; k < LINES.length; k++) {
            const l = LINES[k];
            let m = 0, t = 0;
            for (let j = 0; j < 4; j++) {
                if (b[l[j]] === me) m++;
                else if (b[l[j]] === opp) t++;
            }
            if (t === 0) s += LINE_W[m];
            else if (m === 0) s -= LINE_W[t];
        }
        if (!lifelineSpent) s += me === 'O' ? LIFELINE_W : -LIFELINE_W;
        return s;
    }

    // Negamax to `depth` plies; score from `turn`'s point of view. The leaf is a static score,
    // so a level cannot see a threat beyond its horizon.
    function search(b, last, turn, ll, depth) {
        const moves = core.getValidMoves(b, last, turn, ll);
        if (moves.length === 0) return 0; // stalemate = draw
        if (depth === 0) return evaluate(b, turn, ll);
        for (const m of moves) if (winsAt(b, m, turn)) return WIN + depth;
        let best = -Infinity;
        for (const m of moves) {
            const nll = ll || (turn === 'O' && last !== -1 && core.isAdjacent(m, last));
            b[m] = turn;
            const v = -search(b, m, other(turn), nll, depth - 1);
            b[m] = null;
            if (v > best) best = v;
        }
        return best;
    }

    // Move for the side to move at `level` ('easy' | 'medium').
    // Returns { move, lifelineUsed } like the perfect solver.
    function chooseMove(board, lastMove, turn, lifelineSpent, level, random = Math.random) {
        const cfg = typeof level === 'object' ? level : LEVELS[level];
        if (!cfg) throw new Error('unknown level ' + level);
        if (board.every(c => c === null)) return { move: core.openingMove(random), lifelineUsed: false };
        const b = board.slice();
        const moves = core.getValidMoves(b, lastMove, turn, lifelineSpent);
        if (moves.length === 0) return { move: -1, lifelineUsed: false };
        const used = m => turn === 'O' && lastMove !== -1 && core.isAdjacent(m, lastMove);

        const win = moves.find(m => winsAt(b, m, turn));
        if (win !== undefined) return { move: win, lifelineUsed: used(win) };

        // Like a sensible human, spend the lifeline only to block a winning square, or when it
        // is the only way to move. (Winning with it is handled above.)
        let pool = moves.filter(m => !used(m));
        const opp = other(turn);
        const blocks = moves.filter(m => used(m) && winsAt(b, m, opp));
        if (pool.length === 0) pool = moves;
        else if (blocks.length && !pool.some(m => winsAt(b, m, opp))) pool = pool.concat(blocks);

        let best = -1, bestScore = -Infinity;
        for (const m of pool) {
            b[m] = turn;
            let v = -search(b, m, other(turn), lifelineSpent || used(m), cfg.depth - 1);
            b[m] = null;
            v += (random() * 2 - 1) * cfg.noise;
            if (v > bestScore) { bestScore = v; best = m; }
        }
        return { move: best, lifelineUsed: used(best) };
    }

    const api = { LEVELS, chooseMove, evaluate };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.TicTacTwistLevels = api;
})(typeof self !== 'undefined' ? self : this);
