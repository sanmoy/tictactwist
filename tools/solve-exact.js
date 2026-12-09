// Independent exact solver (reference implementation, deliberately separate from solver-core.js).
// Plain memoised minimax over win/draw/loss with a safe early exit on a found win; no bound caching.
//
// CLI:    node --max-old-space-size=14000 tools/solve-exact.js [life|nolife]
//         Solves each opening class (corner 0, edge 1, centre 5) and lists O's replies.
// Module: const { createExact } = require('./solve-exact');
//         createExact(lifeline).value(board, lastMove, turn, lifelineSpent) -> 1 / 0 / -1 for side to move.
'use strict';

const L = [[0,1,2,3],[4,5,6,7],[8,9,10,11],[12,13,14,15],[0,4,8,12],[1,5,9,13],[2,6,10,14],[3,7,11,15],[0,5,10,15],[3,6,9,12]];
const ADJ = [];
for (let i = 0; i < 16; i++) { ADJ[i] = []; for (let j = 0; j < 16; j++) ADJ[i][j] = Math.abs((i >> 2) - (j >> 2)) <= 1 && Math.abs(i % 4 - j % 4) <= 1; }
const P3 = []; { let p = 1; for (let i = 0; i < 16; i++) { P3[i] = p; p *= 3; } }

function createExact(LIFE) {
    const S = 64, M = Array.from({ length: S }, () => new Map());
    const b = new Int8Array(16); // 0 empty, 1 X, 2 O
    let code = 0;
    const won = (m, p) => { for (const l of L) if (l.includes(m) && b[l[0]] === p && b[l[1]] === p && b[l[2]] === p && b[l[3]] === p) return true; return false; };

    // Value from X's view: 1 X wins, 0 draw, -1 O wins. turn 1=X, 2=O.
    function solve(last, turn, ll) {
        const key = (((code * 17 + (last + 1)) * 2 + (ll ? 1 : 0)) * 2) + (turn - 1);
        const c = M[key % S].get(key); if (c !== undefined) return c;
        const want = turn === 1 ? 1 : -1;
        let best = -2 * want, any = false;
        for (let i = 0; i < 16; i++) {
            if (b[i]) continue;
            let nll = ll;
            if (last >= 0 && ADJ[i][last]) { if (turn === 2 && LIFE && !ll) nll = true; else continue; }
            any = true;
            b[i] = turn; code += turn * P3[i];
            const v = won(i, turn) ? want : solve(i, 3 - turn, nll);
            b[i] = 0; code -= turn * P3[i];
            if (turn === 1 ? v > best : v < best) best = v;
            if (best === want) break;
        }
        if (!any) best = 0;
        M[key % S].set(key, best);
        return best;
    }

    // Position value for the side to move. Assumes the previous move did not win.
    function value(board, lastMove, turn, lifelineSpent) {
        code = 0;
        for (let i = 0; i < 16; i++) { b[i] = board[i] === 'X' ? 1 : board[i] === 'O' ? 2 : 0; code += b[i] * P3[i]; }
        const t = turn === 'X' ? 1 : 2;
        const v = solve(lastMove, t, lifelineSpent);
        return (t === 1 ? v : -v) || 0;
    }
    const size = () => M.reduce((a, m) => a + m.size, 0);
    return { value, size, _solve: solve, _b: b, _setCode: c => { code = c; }, _P3: P3, _ADJ: ADJ };
}

module.exports = { createExact };

if (require.main === module) {
    const LIFE = process.argv[2] === 'life';
    const ex = createExact(LIFE);
    const lab = { 1: 'X wins', 0: 'Draw', '-1': 'O wins' };
    const t = Date.now();
    for (const first of [0, 1, 5]) {
        const board = Array(16).fill(null); board[first] = 'X';
        const v = -ex.value(board, first, 'O', false) || 0; // X's view
        const replies = {};
        for (let i = 0; i < 16; i++) {
            if (board[i]) continue;
            const adj = ADJ[i][first];
            if (adj && !LIFE) continue;
            const nb = board.slice(); nb[i] = 'O';
            replies[i] = lab[ex.value(nb, i, 'X', adj)];
        }
        console.log(`first=${first} -> ${lab[v]} | O replies:`, JSON.stringify(replies));
    }
    console.log('mode', LIFE ? 'WITH lifeline' : 'NO lifeline', 'states', ex.size(), 'secs', (Date.now() - t) / 1000);
}
