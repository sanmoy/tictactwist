// Measures how strong each AI level is by playing it against simulated humans.
//   node --max-old-space-size=8000 tools/sim-levels.js [games=400] [seed=1]
//
// Opponents (human stand-ins):
//   novice  — any legal move at random.
//   casual  — wins if it can, blocks a line of 3 if it can, never wastes the lifeline; else random.
//   careful — casual, plus it avoids moves that hand the AI an immediate win (1-ply safety).
//   perfect — exact solver, random among the best-valued moves.
// For each level and opponent, the AI plays half the games as X and half as O.
// "Mistakes" = share of AI moves that lower the exact game value (checked by the perfect solver).
'use strict';
const path = require('path');
const core = require(path.join(__dirname, '..', 'solver-core.js'));
const levels = require(path.join(__dirname, '..', 'ai-levels.js'));

const GAMES = parseInt(process.argv[2] || '400', 10);
const SEED = parseInt(process.argv[3] || '1', 10);

function mulberry32(a) {
    return function () {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}
const rand = mulberry32(SEED);
const pick = a => a[Math.floor(rand() * a.length)];
const other = p => (p === 'X' ? 'O' : 'X');
const solver = core.createSolver();

function winner(b) {
    for (const l of core.WINNING_LINES) {
        const v = b[l[0]];
        if (v && v === b[l[1]] && v === b[l[2]] && v === b[l[3]]) return v;
    }
    return null;
}
function winsAt(b, m, p) { b[m] = p; const w = winner(b) === p; b[m] = null; return w; }
const usesLifeline = (m, last, turn) => turn === 'O' && last !== -1 && core.isAdjacent(m, last);

// ---------- human stand-ins ----------
function novice(s) { return pick(s.moves); }

function casualMove(s, careful) {
    const { b, moves, turn, last } = s;
    const opp = other(turn);
    const win = moves.filter(m => winsAt(b, m, turn));
    if (win.length) return pick(win);
    const blocks = moves.filter(m => winsAt(b, m, opp));
    // Prefer moves that keep the lifeline.
    const thrifty = ms => { const k = ms.filter(m => !usesLifeline(m, last, turn)); return k.length ? k : ms; };
    if (blocks.length) return pick(thrifty(blocks));
    let pool = thrifty(moves);
    if (careful) {
        // Avoid a move after which the opponent can win at once.
        const safe = pool.filter(m => {
            b[m] = turn;
            const ll = s.ll || usesLifeline(m, last, turn);
            const replies = core.getValidMoves(b, m, opp, ll);
            const bad = replies.some(r => winsAt(b, r, opp));
            b[m] = null;
            return !bad;
        });
        if (safe.length) pool = safe;
    }
    return pick(pool);
}

function perfectMove(s) {
    const vals = solver.moveValues(s.b, s.last, s.turn, s.ll);
    const top = Math.max(...vals.map(v => v.value));
    return pick(vals.filter(v => v.value === top)).move;
}

const OPPONENTS = {
    novice,
    casual: s => casualMove(s, false),
    careful: s => casualMove(s, true),
    perfect: perfectMove,
};

// ---------- AI levels ----------
function aiMove(level, s) {
    if (level === 'hard') {
        if (s.b.every(c => c === null)) return core.openingMove(rand);
        return solver.bestMove(s.b, s.last, s.turn, s.ll).move;
    }
    return levels.chooseMove(s.b, s.last, s.turn, s.ll, CUSTOM[level] || level, rand).move;
}

function playGame(level, oppFn, aiSide, stats) {
    const b = Array(16).fill(null);
    let turn = 'X', last = -1, ll = false;
    for (;;) {
        const moves = core.getValidMoves(b, last, turn, ll);
        if (moves.length === 0) return 'draw';
        const s = { b, moves, turn, last, ll };
        let m;
        if (turn === aiSide) {
            m = aiMove(level, s);
            if (stats && !b.every(c => c === null)) {
                const vals = solver.moveValues(b, last, turn, ll);
                const top = Math.max(...vals.map(v => v.value));
                const mine = vals.find(v => v.move === m).value;
                stats.aiMoves++;
                if (mine < top) stats.mistakes++;
            }
        } else {
            m = oppFn(s);
        }
        if (!moves.includes(m)) throw new Error(`illegal move ${m} by ${turn === aiSide ? level : 'opponent'}`);
        if (usesLifeline(m, last, turn)) ll = true;
        b[m] = turn;
        last = m;
        if (winner(b)) return turn === aiSide ? 'ai' : 'human';
        turn = other(turn);
    }
}

// Tuning: CONFIGS='{"e12":{"depth":1,"noise":12}}' tries custom levels (OPPS=casual,careful limits opponents).
const CUSTOM = process.env.CONFIGS ? JSON.parse(process.env.CONFIGS) : {};
const LEVEL_NAMES = process.env.CONFIGS ? Object.keys(CUSTOM) : process.env.LEVELS ? process.env.LEVELS.split(',') : ['easy', 'medium', 'hard'];
if (process.env.OPPS) for (const k of Object.keys(OPPONENTS)) if (!process.env.OPPS.split(',').includes(k)) delete OPPONENTS[k];
const t0 = Date.now();
console.log(`Games per cell: ${GAMES} (half as X, half as O), seed ${SEED}`);
console.log('AI level | Opponent | Human wins | Draws | AI wins | AI mistakes');
for (const level of LEVEL_NAMES) {
    for (const [name, fn] of Object.entries(OPPONENTS)) {
        const r = { ai: 0, draw: 0, human: 0 };
        const stats = { aiMoves: 0, mistakes: 0 };
        for (let g = 0; g < GAMES; g++) r[playGame(level, fn, g % 2 ? 'O' : 'X', stats)]++;
        const pct = n => (100 * n / GAMES).toFixed(0).padStart(3) + '%';
        console.log(`${level.padEnd(8)} | ${name.padEnd(8)} | ${pct(r.human)} | ${pct(r.draw)} | ${pct(r.ai)} | ${(100 * stats.mistakes / stats.aiMoves).toFixed(1)}% of ${stats.aiMoves}`);
    }
}
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
