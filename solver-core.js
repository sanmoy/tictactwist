// Tic Tac Twist — perfect-play solver core.
// Shared by solver-worker.js (importScripts), game.js (<script>), simulate.html and Node tools (require).
//
// Values are win/draw/loss from the side to move: 1 = win, 0 = draw, -1 = loss.
// Negamax + alpha-beta + transposition table that records whether each stored value is
// EXACT, a LOWER bound or an UPPER bound, so pruned results are never reused as exact.
// TT entries are facts about a position (independent of the root), so the table may be
// kept across moves and games.
(function (root) {
    'use strict';

    const WINNING_LINES = [
        [0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15], // Rows
        [0, 4, 8, 12], [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15], // Columns
        [0, 5, 10, 15], [3, 6, 9, 12]                                 // Diagonals
    ];

    const ADJ = [];
    const LINES_AT = [];
    const P3 = [];
    for (let i = 0, p = 1; i < 16; i++, p *= 3) {
        P3[i] = p;
        ADJ[i] = [];
        for (let j = 0; j < 16; j++) {
            ADJ[i][j] = Math.abs((i >> 2) - (j >> 2)) <= 1 && Math.abs((i & 3) - (j & 3)) <= 1;
        }
        LINES_AT[i] = WINNING_LINES.filter(l => l.includes(i));
    }
    // Static ordering weight: centre > corner > edge.
    const STATIC_W = [];
    for (let i = 0; i < 16; i++) {
        const r = i >> 2, c = i & 3;
        STATIC_W[i] = (r === 1 || r === 2) && (c === 1 || c === 2) ? 10
            : (r === 0 || r === 3) && (c === 0 || c === 3) ? 5 : 1;
    }

    const EXACT = 0, LOWER = 1, UPPER = 2;

    function isAdjacent(a, b) {
        return a !== -1 && b !== -1 && ADJ[a][b];
    }

    // Legal moves for `turn` ('X'/'O') given the opponent's last move. O may ignore
    // adjacency while its lifeline is unspent.
    function getValidMoves(board, opponentLastMove, turn, lifelineSpent) {
        const moves = [];
        const canBypass = turn === 'O' && !lifelineSpent;
        for (let i = 0; i < 16; i++) {
            if (board[i] !== null) continue;
            if (opponentLastMove === -1 || !ADJ[i][opponentLastMove] || canBypass) moves.push(i);
        }
        return moves;
    }

    // Opening move for an AI playing X on an empty board. With the lifeline every opening is a
    // draw under perfect play, so this only affects variety and traps: a corner opening leaves a
    // human O the most losing replies. 60% a random corner, 40% a random other cell.
    const CORNERS = [0, 3, 12, 15];
    const NON_CORNERS = [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14];
    const CORNER_OPENING_PROBABILITY = 0.6;
    const OPENING_MOVES = CORNERS.concat(NON_CORNERS); // every possible opening (for proofs)

    function openingMove(random = Math.random) {
        const pool = random() < CORNER_OPENING_PROBABILITY ? CORNERS : NON_CORNERS;
        return pool[Math.floor(random() * pool.length)];
    }

    function createSolver() {
        // Sharded TT: a single Map is capped at ~16.7M entries.
        const SHARDS = 64;
        let tt = [];
        const clear = () => { tt = Array.from({ length: SHARDS }, () => new Map()); };
        clear();

        const b = new Int8Array(16); // 0 empty, 1 X, 2 O
        let code = 0;                 // base-3 board code
        let nodes = 0;

        function load(board) {
            code = 0;
            for (let i = 0; i < 16; i++) {
                b[i] = board[i] === 'X' ? 1 : board[i] === 'O' ? 2 : 0;
                code += b[i] * P3[i];
            }
        }

        function winsAt(m, p) { // would p complete a line by playing m (b[m] empty)?
            const lines = LINES_AT[m];
            for (let k = 0; k < lines.length; k++) {
                const l = lines[k];
                let n = 0;
                for (let t = 0; t < 4; t++) if (l[t] === m || b[l[t]] === p) n++;
                if (n === 4) return true;
            }
            return false;
        }

        function legal(m, last, turn, ll) {
            return b[m] === 0 && (last === -1 || !ADJ[m][last] || (turn === 2 && !ll));
        }

        // Value for side to move (`turn` 1=X, 2=O). The previous move did not win.
        function search(last, turn, ll, alpha, beta) {
            nodes++;
            // Side to move is implied by mark counts, so it is not part of the key.
            const key = code * 34 + (last + 1) * 2 + (ll ? 1 : 0);
            const shard = tt[key % SHARDS];
            const alphaOrig = alpha;
            const e = shard.get(key);
            if (e !== undefined) {
                const v = ((e / 3) | 0) - 1, f = e % 3;
                if (f === EXACT) return v;
                if (f === LOWER) { if (v > alpha) alpha = v; }
                else if (v < beta) beta = v;
                if (alpha >= beta) return v;
            }

            const moves = [];
            const opp = 3 - turn;
            for (let m = 0; m < 16; m++) {
                if (!legal(m, last, turn, ll)) continue;
                if (winsAt(m, turn)) { shard.set(key, (1 + 1) * 3 + EXACT); return 1; }
                moves.push(m);
            }
            if (moves.length === 0) { shard.set(key, (0 + 1) * 3 + EXACT); return 0; }

            const w = moves.map(m => (winsAt(m, opp) ? 500 : 0) + STATIC_W[m]);
            const order = moves.map((m, i) => i).sort((x, y) => w[y] - w[x]);

            let best = -2;
            for (let k = 0; k < order.length; k++) {
                const m = moves[order[k]];
                const nll = ll || (turn === 2 && last !== -1 && ADJ[m][last]);
                b[m] = turn; code += turn * P3[m];
                const v = -search(m, opp, nll, -beta, -alpha);
                b[m] = 0; code -= turn * P3[m];
                if (v > best) {
                    best = v;
                    if (v > alpha) alpha = v;
                    if (alpha >= beta) break;
                }
            }
            const flag = best <= alphaOrig ? UPPER : best >= beta ? LOWER : EXACT;
            shard.set(key, (best + 1) * 3 + flag);
            return best;
        }

        function toTurn(t) { return t === 'X' ? 1 : 2; }

        // Exact value of every legal move for the side to move.
        // Returns [{ move, value, lifelineUsed }] where value is from the mover's view.
        function moveValues(board, lastMove, turn, lifelineSpent) {
            load(board);
            const t = toTurn(turn);
            const out = [];
            for (const m of getValidMoves(board, lastMove, turn, lifelineSpent)) {
                const used = t === 2 && lastMove !== -1 && ADJ[m][lastMove];
                let v;
                if (winsAt(m, t)) v = 1;
                else {
                    b[m] = t; code += t * P3[m];
                    v = -search(m, 3 - t, lifelineSpent || used, -1, 1) || 0; // avoid -0
                    b[m] = 0; code -= t * P3[m];
                }
                out.push({ move: m, value: v, lifelineUsed: used });
            }
            return out;
        }

        // Exact value of the position for the side to move.
        function evaluate(board, lastMove, turn, lifelineSpent) {
            load(board);
            const t = toTurn(turn);
            if (getValidMoves(board, lastMove, turn, lifelineSpent).some(m => winsAt(m, t))) return 1;
            return search(lastMove, t, lifelineSpent, -1, 1);
        }

        // Fraction of the opponent's replies to `move` that lose for the opponent.
        // Used to break ties between equally valued moves: set traps for imperfect humans.
        function trapScore(board, lastMove, turn, lifelineSpent, mv) {
            const next = board.slice();
            next[mv.move] = turn;
            const oppTurn = turn === 'X' ? 'O' : 'X';
            const replies = moveValues(next, mv.move, oppTurn, lifelineSpent || mv.lifelineUsed);
            if (replies.length === 0) return 0;
            return replies.filter(r => r.value === -1).length / replies.length;
        }

        // Perfect move: highest exact value; ties broken by trap score, then centre/corner
        // preference, then lowest index (deterministic).
        function bestMove(board, lastMove, turn, lifelineSpent) {
            const vals = moveValues(board, lastMove, turn, lifelineSpent);
            if (vals.length === 0) return { move: -1, value: 0, lifelineUsed: false };
            const top = Math.max(...vals.map(v => v.value));
            const cands = vals.filter(v => v.value === top);
            // An immediate win needs no tie-break.
            const t = toTurn(turn);
            load(board);
            const instant = cands.find(c => winsAt(c.move, t));
            if (instant) return instant;
            let best = null, bestTrap = -1;
            for (const c of cands) {
                const trap = cands.length > 1 ? trapScore(board, lastMove, turn, lifelineSpent, c) : 0;
                if (best === null || trap > bestTrap ||
                    (trap === bestTrap && STATIC_W[c.move] > STATIC_W[best.move])) {
                    best = c; bestTrap = trap;
                }
            }
            return best;
        }

        function size() { return tt.reduce((a, m) => a + m.size, 0); }

        return { evaluate, moveValues, bestMove, clear, size, nodes: () => nodes };
    }

    const api = { WINNING_LINES, isAdjacent, getValidMoves, createSolver, openingMove, OPENING_MOVES, CORNER_OPENING_PROBABILITY };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.TicTacTwistSolver = api;
})(typeof self !== 'undefined' ? self : this);
