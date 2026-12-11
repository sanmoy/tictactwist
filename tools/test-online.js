// End-to-end tests for server/server.js: two real WebSocket clients per room.
// Rules are checked against an independent reference implementation written here
// (deliberately not using solver-core.js). Run: node tools/test-online.js
'use strict';

const path = require('path');
const assert = require('assert');
const WebSocket = require(path.join(__dirname, '..', 'server', 'node_modules', 'ws'));
const { createServer } = require(path.join(__dirname, '..', 'server', 'server.js'));

// ---------- independent reference rules ----------
const LINES = [];
for (let r = 0; r < 4; r++) LINES.push([0, 1, 2, 3].map(c => r * 4 + c));
for (let c = 0; c < 4; c++) LINES.push([0, 1, 2, 3].map(r => r * 4 + c));
LINES.push([0, 5, 10, 15], [3, 6, 9, 12]);
const adj = (a, b) => a !== b && Math.abs(Math.floor(a / 4) - Math.floor(b / 4)) <= 1 && Math.abs(a % 4 - b % 4) <= 1;
function refLegal(g, cell) {
    if (g.board[cell]) return false;
    if (g.last < 0 || !adj(cell, g.last)) return true;
    return g.turn === 'O' && !g.ll;
}
function refApply(g, cell) {
    if (g.turn === 'O' && g.last >= 0 && adj(cell, g.last)) g.ll = true;
    g.board[cell] = g.turn; g.last = cell;
    const win = LINES.find(l => l.every(i => g.board[i] === g.turn));
    if (win) { g.result = g.turn; g.line = win; return; }
    g.turn = g.turn === 'X' ? 'O' : 'X';
    let any = false;
    for (let i = 0; i < 16; i++) if (refLegal(g, i)) any = true;
    if (!any) g.result = 'draw';
}
const refNew = () => ({ board: Array(16).fill(null), turn: 'X', last: -1, ll: false, result: null, line: null });

// ---------- client helper ----------
let URL_;
function client() {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(URL_);
        const queue = [], waiters = [];
        ws.on('message', d => {
            const m = JSON.parse(d);
            const i = waiters.findIndex(w => w.pred(m));
            if (i >= 0) { const w = waiters.splice(i, 1)[0]; clearTimeout(w.timer); w.resolve(m); } else queue.push(m);
        });
        const c = {
            ws,
            send: m => ws.send(JSON.stringify(m)),
            next(pred = () => true, ms = 2000) {
                const i = queue.findIndex(pred);
                if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
                return new Promise((res, rej) => {
                    const w = { pred, resolve: res, timer: setTimeout(() => rej(new Error('timeout waiting for message')), ms) };
                    waiters.push(w);
                });
            },
            nextT(t, ms) { return c.next(m => m.t === t, ms); },
            drain() { queue.length = 0; },
            close() { ws.close(); },
        };
        ws.on('open', () => resolve(c));
        ws.on('error', reject);
    });
}
async function pair(hostSide = 'X') {
    const a = await client(), b = await client();
    a.send({ t: 'create', side: hostSide });
    const created = await a.nextT('created');
    b.send({ t: 'join', code: created.code });
    const joined = await b.nextT('joined');
    await a.nextT('start'); await b.nextT('start');
    const bySide = { [created.you]: a, [joined.you]: b };
    return { a, b, code: created.code, aTok: created.token, bTok: joined.token, X: bySide.X, O: bySide.O };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- tests ----------
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('create/join assigns opposite sides; guest of O-host is X', async () => {
    for (const side of ['X', 'O']) {
        const p = await pair(side);
        assert.strictEqual(p.X === p.a, side === 'X');
        p.a.close(); p.b.close();
    }
});

test('join errors: NOT_FOUND, FULL; peek endpoint', async () => {
    const c = await client();
    c.send({ t: 'join', code: 'ZZZZ' });
    assert.strictEqual((await c.nextT('error')).code, 'NOT_FOUND');
    const p = await pair('X');
    const peek = await (await fetch(URL_.replace('ws', 'http').replace('/ws', `/rooms/${p.code}`))).json();
    assert.deepStrictEqual(peek, { exists: true, full: true, guestSide: null });
    c.send({ t: 'join', code: p.code.toLowerCase() });
    assert.strictEqual((await c.nextT('error')).code, 'FULL');
    const h = await client();
    h.send({ t: 'create', side: 'O' });
    const cr = await h.nextT('created');
    const peek2 = await (await fetch(URL_.replace('ws', 'http').replace('/ws', `/rooms/${cr.code}`))).json();
    assert.deepStrictEqual(peek2, { exists: true, full: false, guestSide: 'X' });
    const missing = await (await fetch(URL_.replace('ws', 'http').replace('/ws', '/rooms/QQQQ'))).json();
    assert.deepStrictEqual(missing, { exists: false });
    [c, h, p.a, p.b].forEach(x => x.close());
});

test('turn order, adjacency block for X, lifeline once for O', async () => {
    const p = await pair('X');
    p.O.send({ t: 'move', cell: 0 });
    assert.strictEqual((await p.O.nextT('error')).code, 'NOT_YOUR_TURN');
    p.X.send({ t: 'move', cell: 5 });
    let s = (await p.O.nextT('state')).state; await p.X.nextT('state');
    assert.strictEqual(s.turn, 'O'); assert.strictEqual(s.lastMove, 5);
    // O plays adjacent (6) -> allowed, spends lifeline
    p.O.send({ t: 'move', cell: 6 });
    s = (await p.X.nextT('state')).state; await p.O.nextT('state');
    assert.strictEqual(s.lifelineSpent, true); assert.strictEqual(s.lastMoveLifeline, true);
    // X adjacent to 6 (e.g. 2) -> ILLEGAL
    p.X.send({ t: 'move', cell: 2 });
    assert.strictEqual((await p.X.nextT('error')).code, 'ILLEGAL');
    // occupied -> ILLEGAL
    p.X.send({ t: 'move', cell: 5 });
    assert.strictEqual((await p.X.nextT('error')).code, 'ILLEGAL');
    p.X.send({ t: 'move', cell: 0 }); // not adjacent to 6
    await p.X.nextT('state'); await p.O.nextT('state');
    // O adjacent to 0 (1) with lifeline spent -> ILLEGAL
    p.O.send({ t: 'move', cell: 1 });
    assert.strictEqual((await p.O.nextT('error')).code, 'ILLEGAL');
    // bad payloads
    p.O.send({ t: 'move', cell: 99 });
    assert.strictEqual((await p.O.nextT('error')).code, 'ILLEGAL');
    p.O.send({ t: 'move', cell: '3' });
    assert.strictEqual((await p.O.nextT('error')).code, 'ILLEGAL');
    p.a.close(); p.b.close();
});

test('win detected with line; moves after game over rejected', async () => {
    const p = await pair('X');
    // X completes row 0-3; the sequence is checked legal by the reference rules
    const moves = [0, 15, 2, 12, 3, 8, 1];
    const g = refNew();
    let last;
    for (const m of moves) {
        assert.ok(refLegal(g, m), 'test sequence must be legal: ' + m);
        const who = g.turn;
        refApply(g, m);
        p[who].send({ t: 'move', cell: m });
        last = (await p[who].nextT('state')).state; await p[who === 'X' ? 'O' : 'X'].nextT('state');
    }
    assert.strictEqual(g.result, 'X');
    assert.strictEqual(last.result, 'X');
    assert.deepStrictEqual(last.winLine, [0, 1, 2, 3]);
    p.O.send({ t: 'move', cell: 5 });
    assert.strictEqual((await p.O.nextT('error')).code, 'GAME_OVER');
    p.a.close(); p.b.close();
});

test('fuzz: 400 random games (legal + illegal attempts) match reference rules', async () => {
    let rng = 12345;
    const rand = n => { rng = (rng * 1103515245 + 12345) & 0x7fffffff; return rng % n; };
    let wins = 0, draws = 0, lifelines = 0, rejects = 0, moves = 0;
    for (let game = 0; game < 400; game++) {
        const p = await pair(game % 2 ? 'O' : 'X');
        const g = refNew();
        while (!g.result) {
            const who = g.turn, opp = who === 'X' ? 'O' : 'X';
            // 30%: try a random illegal-or-legal cell, else a random legal cell
            const legal = [...Array(16).keys()].filter(i => refLegal(g, i));
            const cell = rand(10) < 3 ? rand(16) : legal[rand(legal.length)];
            const isLegal = refLegal(g, cell);
            // occasionally the wrong player tries to move
            if (rand(10) === 0) {
                p[opp].send({ t: 'move', cell });
                assert.strictEqual((await p[opp].nextT('error')).code, 'NOT_YOUR_TURN');
            }
            p[who].send({ t: 'move', cell });
            if (!isLegal) {
                const e = await p[who].nextT('error');
                assert.strictEqual(e.code, 'ILLEGAL', `cell ${cell} should be illegal`);
                rejects++;
                continue;
            }
            const llBefore = g.ll;
            refApply(g, cell);
            moves++;
            if (!llBefore && g.ll) lifelines++;
            const sa = (await p[who].nextT('state')).state, sb = (await p[opp].nextT('state')).state;
            for (const s of [sa, sb]) {
                assert.deepStrictEqual(s.board, g.board);
                assert.strictEqual(s.turn, g.turn);
                assert.strictEqual(s.lastMove, g.last);
                assert.strictEqual(s.lifelineSpent, g.ll);
                assert.strictEqual(s.result, g.result);
                if (g.line) assert.deepStrictEqual(s.winLine, g.line);
            }
        }
        g.result === 'draw' ? draws++ : wins++;
        p.a.close(); p.b.close();
    }
    console.log(`    ${wins} wins, ${draws} draws, ${moves} moves, ${rejects} illegal rejected, ${lifelines} lifelines`);
    assert.ok(draws > 0 && wins > 0 && lifelines > 0 && rejects > 0);
});

test('stalemate draw: known position where O (lifeline spent) has no move', async () => {
    // Search with the reference rules for a short sequence ending in a draw.
    let found = null;
    (function dfs(g, seq) {
        if (found || seq.length > 12) return;
        if (g.result) { if (g.result === 'draw') found = seq; return; }
        for (let i = 0; i < 16 && !found; i++) if (refLegal(g, i)) {
            const h = JSON.parse(JSON.stringify(g)); refApply(h, i); dfs(h, [...seq, i]);
        }
    })(refNew(), []);
    assert.ok(found, 'reference should find a short draw');
    const p = await pair('X');
    const g = refNew(); let s;
    for (const m of found) {
        const who = g.turn; refApply(g, m);
        p[who].send({ t: 'move', cell: m });
        s = (await p[who].nextT('state')).state; await p[who === 'X' ? 'O' : 'X'].nextT('state');
    }
    assert.strictEqual(s.result, 'draw');
    console.log('    draw sequence:', found.join(' '));
    p.a.close(); p.b.close();
});

test('disconnect -> opponent sees away; resume with token -> back + state', async () => {
    const p = await pair('X');
    p.X.send({ t: 'move', cell: 0 });
    await p.X.nextT('state'); await p.O.nextT('state');
    const tokX = p.X === p.a ? p.aTok : p.bTok;
    p.X.close();
    assert.strictEqual((await p.O.nextT('opponent')).status, 'away');
    const x2 = await client();
    x2.send({ t: 'resume', code: p.code, token: 'wrong' });
    assert.strictEqual((await x2.nextT('error')).code, 'BAD_TOKEN');
    x2.send({ t: 'resume', code: p.code, token: tokX });
    const r = await x2.nextT('resumed');
    assert.strictEqual(r.you, 'X');
    const st = await x2.nextT('state');
    assert.strictEqual(st.state.board[0], 'X');
    assert.strictEqual(st.opponent, 'here');
    assert.strictEqual((await p.O.nextT('opponent')).status, 'back');
    p.O.send({ t: 'move', cell: 15 });
    assert.strictEqual((await x2.nextT('state')).state.board[15], 'O');
    x2.close(); p.O.close();
});

test('host can drop while waiting and resume; guest joining meanwhile starts game', async () => {
    const h = await client();
    h.send({ t: 'create', side: 'O' });
    const cr = await h.nextT('created');
    h.close();
    await sleep(100);
    const g = await client();
    g.send({ t: 'join', code: cr.code });
    const j = await g.nextT('joined');
    assert.strictEqual(j.you, 'X');
    const st = await g.nextT('start');
    assert.strictEqual(st.opponent, 'away');
    const h2 = await client();
    h2.send({ t: 'resume', code: cr.code, token: cr.token });
    assert.strictEqual((await h2.nextT('resumed')).started, true);
    assert.strictEqual((await h2.nextT('state')).you, 'O');
    assert.strictEqual((await g.nextT('opponent')).status, 'back');
    g.close(); h2.close();
});

test('grace expiry: opponent gets left + closed', async () => {
    const p = await pair('X');
    p.a.close();
    assert.strictEqual((await p.b.nextT('opponent')).status, 'away');
    assert.strictEqual((await p.b.nextT('opponent', 3000)).status, 'left');
    assert.strictEqual((await p.b.nextT('closed')).reason, 'player gone');
    p.b.close();
});

test('leave: opponent told; room gone', async () => {
    const p = await pair('X');
    p.a.send({ t: 'leave' });
    assert.strictEqual((await p.b.nextT('opponent')).status, 'left');
    await p.b.nextT('closed');
    const c = await client();
    c.send({ t: 'join', code: p.code });
    assert.strictEqual((await c.nextT('error')).code, 'NOT_FOUND');
    [c, p.a, p.b].forEach(x => x.close());
});

test('rematch needs both; swaps sides; fresh board', async () => {
    const p = await pair('X');
    const g = refNew();
    for (const m of [0, 15, 2, 12, 3, 8, 1]) {
        const who = g.turn; refApply(g, m);
        p[who].send({ t: 'move', cell: m });
        await p[who].nextT('state'); await p[who === 'X' ? 'O' : 'X'].nextT('state');
    }
    const oldX = p.X, oldO = p.O;
    oldX.send({ t: 'rematch' });
    assert.strictEqual((await oldO.nextT('opponent')).status, 'rematch');
    const s1 = await oldX.nextT('state');
    assert.deepStrictEqual(s1.state.rematch, ['X']);
    oldO.drain();
    oldO.send({ t: 'rematch' });
    const sa = await oldX.nextT('start'), sb = await oldO.nextT('start');
    assert.strictEqual(sa.you, 'O'); assert.strictEqual(sb.you, 'X');
    assert.ok(sa.state.board.every(v => v === null));
    assert.strictEqual(sa.state.lifelineSpent, false);
    oldO.send({ t: 'move', cell: 5 }); // old O is now X and moves first
    assert.strictEqual((await oldX.nextT('state')).state.board[5], 'X');
    p.a.close(); p.b.close();
});

test('bad messages rejected without crashing', async () => {
    const c = await client();
    c.ws.send('not json');
    assert.strictEqual((await c.nextT('error')).code, 'BAD_MESSAGE');
    c.send({ t: 'nope' });
    assert.strictEqual((await c.nextT('error')).code, 'BAD_MESSAGE');
    c.send({ t: 'move', cell: 1 });
    assert.strictEqual((await c.nextT('error')).code, 'NO_GAME');
    c.close();
});

test('idle room expires', async () => {
    const p = await pair('X');
    assert.strictEqual((await p.a.nextT('closed', 4000)).reason, 'idle');
    p.a.close(); p.b.close();
});

(async () => {
    // Short timers so expiry paths run quickly; fuzz/other tests finish well within them.
    const srv = createServer({ quiet: true, graceMs: 1000, idleMs: 60000, waitingMs: 60000, sweepMs: 200 });
    const port = await srv.listen(0, '127.0.0.1');
    URL_ = `ws://127.0.0.1:${port}/ws`;
    let failed = 0;
    for (const t of tests) {
        if (t.name === 'idle room expires') { // run with its own short idle limit
            await srv.close();
            const s2 = createServer({ quiet: true, idleMs: 500, sweepMs: 100 });
            URL_ = `ws://127.0.0.1:${await s2.listen(0, '127.0.0.1')}/ws`;
            try { await t.fn(); console.log('PASS', t.name); } catch (e) { failed++; console.log('FAIL', t.name, '\n   ', e.message); }
            await s2.close();
            continue;
        }
        try { await t.fn(); console.log('PASS', t.name); } catch (e) { failed++; console.log('FAIL', t.name, '\n   ', e.stack); }
    }
    console.log(failed ? `${failed} FAILED` : 'ALL ONLINE TESTS PASSED');
    process.exit(failed ? 1 : 0);
})();
