// Tic Tac Twist — online play server.
// One process holds all rooms in memory, validates every move with the shared rules in
// solver-core.js and relays authoritative state to both players over WebSocket.
// Design: docs/ONLINE.md. Run: `node server.js` (PORT, default 8787).
'use strict';

const http = require('http');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const path = require('path');
const { WINNING_LINES, isAdjacent, getValidMoves } = require(
    process.env.SOLVER_CORE || path.join(__dirname, '..', 'solver-core.js'));

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L
const CODE_LEN = 4;

const DEFAULTS = {
    idleMs: 5 * 60 * 1000,        // started room with no move
    waitingMs: 10 * 60 * 1000,    // room waiting for its second player
    graceMs: 2 * 60 * 1000,       // seat kept for a disconnected player
    sweepMs: 15 * 1000,
    pingMs: 30 * 1000,
};

// ---------- pure game logic ----------
function newGame() {
    return { board: Array(16).fill(null), turn: 'X', lastMove: -1, lifelineSpent: false,
        result: null, winLine: null, lastMoveLifeline: false, moves: 0 };
}

function checkWin(board) {
    for (const line of WINNING_LINES) {
        const v = board[line[0]];
        if (v && line.every(i => board[i] === v)) return { winner: v, line };
    }
    return null;
}

// Returns null if applied, else an error code. Mutates g.
function applyMove(g, side, cell) {
    if (g.result) return 'GAME_OVER';
    if (side !== g.turn) return 'NOT_YOUR_TURN';
    if (!Number.isInteger(cell) || cell < 0 || cell > 15) return 'ILLEGAL';
    if (!getValidMoves(g.board, g.lastMove, side, g.lifelineSpent).includes(cell)) return 'ILLEGAL';
    const usesLifeline = side === 'O' && g.lastMove !== -1 && isAdjacent(cell, g.lastMove);
    if (usesLifeline) g.lifelineSpent = true;
    g.board[cell] = side;
    g.lastMove = cell;
    g.lastMoveLifeline = usesLifeline;
    g.moves++;
    const win = checkWin(g.board);
    if (win) { g.result = win.winner; g.winLine = win.line; return null; }
    g.turn = side === 'X' ? 'O' : 'X';
    if (getValidMoves(g.board, g.lastMove, g.turn, g.lifelineSpent).length === 0) g.result = 'draw';
    return null;
}

// ---------- server ----------
function createServer(opts = {}) {
    const cfg = { ...DEFAULTS, ...opts };
    const rooms = new Map(); // code -> room
    const log = cfg.quiet ? () => {} : (...a) => console.log(new Date().toISOString(), ...a);

    function newCode() {
        for (let tries = 0; tries < 1000; tries++) {
            let c = '';
            for (let i = 0; i < CODE_LEN; i++) c += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
            if (!rooms.has(c)) return c;
        }
        throw new Error('no free room codes');
    }
    const token = () => crypto.randomBytes(16).toString('hex');
    const other = s => (s === 'X' ? 'O' : 'X');

    function send(ws, msg) {
        if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
    }
    function seatOf(room, ws) {
        return ['X', 'O'].find(s => room.seats[s] && room.seats[s].ws === ws);
    }
    function publicState(room) {
        const g = room.game;
        return { board: g.board, turn: g.turn, lastMove: g.lastMove, lifelineSpent: g.lifelineSpent,
            result: g.result, winLine: g.winLine, lastMoveLifeline: g.lastMoveLifeline, moves: g.moves,
            rematch: [...room.rematch] };
    }
    function broadcastState(room, type = 'state') {
        for (const s of ['X', 'O']) {
            const seat = room.seats[s];
            if (seat) send(seat.ws, { t: type, code: room.code, you: s, state: publicState(room),
                opponent: opponentStatus(room, s) });
        }
    }
    function opponentStatus(room, s) {
        const o = room.seats[other(s)];
        return !o ? 'waiting' : o.ws ? 'here' : 'away';
    }
    function notifyOpponent(room, s, status) {
        const o = room.seats[other(s)];
        if (o) send(o.ws, { t: 'opponent', status });
    }
    function closeRoom(room, reason) {
        for (const s of ['X', 'O']) {
            const seat = room.seats[s];
            if (!seat) continue;
            clearTimeout(seat.graceTimer);
            if (seat.ws) {
                send(seat.ws, { t: 'closed', reason });
                seat.ws.room = null;
            }
        }
        rooms.delete(room.code);
        log('room', room.code, 'closed:', reason, `(${rooms.size} open)`);
    }
    function touch(room) { room.lastActivity = Date.now(); }

    function attach(room, side, ws) {
        const seat = room.seats[side];
        clearTimeout(seat.graceTimer);
        seat.graceTimer = null;
        if (seat.ws && seat.ws !== ws) { // stale socket for same seat
            seat.ws.room = null;
            try { seat.ws.close(4000, 'replaced'); } catch (_) {}
        }
        seat.ws = ws;
        ws.room = room;
    }

    function handle(ws, msg) {
        switch (msg.t) {
            case 'create': {
                if (ws.room) return send(ws, { t: 'error', code: 'ALREADY_IN_ROOM' });
                const side = msg.side === 'O' ? 'O' : 'X';
                const room = { code: newCode(), seats: { X: null, O: null }, game: newGame(),
                    started: false, rematch: new Set(), lastActivity: Date.now() };
                room.seats[side] = { token: token(), ws: null, graceTimer: null };
                rooms.set(room.code, room);
                attach(room, side, ws);
                log('room', room.code, 'created, host plays', side, `(${rooms.size} open)`);
                return send(ws, { t: 'created', code: room.code, token: room.seats[side].token, you: side });
            }
            case 'join': {
                if (ws.room) return send(ws, { t: 'error', code: 'ALREADY_IN_ROOM' });
                const room = rooms.get(String(msg.code || '').toUpperCase());
                if (!room) return send(ws, { t: 'error', code: 'NOT_FOUND' });
                const free = ['X', 'O'].find(s => !room.seats[s]);
                if (!free) return send(ws, { t: 'error', code: 'FULL' });
                room.seats[free] = { token: token(), ws: null, graceTimer: null };
                attach(room, free, ws);
                room.started = true;
                touch(room);
                send(ws, { t: 'joined', code: room.code, token: room.seats[free].token, you: free });
                log('room', room.code, 'guest joined as', free);
                return broadcastState(room, 'start');
            }
            case 'resume': {
                const room = rooms.get(String(msg.code || '').toUpperCase());
                if (!room) return send(ws, { t: 'error', code: 'NOT_FOUND', resume: true });
                const side = ['X', 'O'].find(s => room.seats[s] && room.seats[s].token === msg.token);
                if (!side) return send(ws, { t: 'error', code: 'BAD_TOKEN', resume: true });
                attach(room, side, ws);
                send(ws, { t: 'resumed', code: room.code, you: side, started: room.started });
                if (room.started) {
                    send(ws, { t: 'state', code: room.code, you: side, state: publicState(room),
                        opponent: opponentStatus(room, side) });
                    notifyOpponent(room, side, 'back');
                }
                return;
            }
            case 'move': {
                const room = ws.room;
                if (!room || !room.started) return send(ws, { t: 'error', code: 'NO_GAME' });
                const side = seatOf(room, ws);
                const err = applyMove(room.game, side, msg.cell);
                if (err) return send(ws, { t: 'error', code: err, cell: msg.cell });
                touch(room);
                return broadcastState(room);
            }
            case 'rematch': {
                const room = ws.room;
                if (!room || !room.game.result) return send(ws, { t: 'error', code: 'NO_GAME' });
                const side = seatOf(room, ws);
                room.rematch.add(side);
                touch(room);
                if (room.rematch.size < 2) {
                    notifyOpponent(room, side, 'rematch');
                    return broadcastState(room);
                }
                // both agreed: swap sides, fresh game
                room.seats = { X: room.seats.O, O: room.seats.X };
                room.game = newGame();
                room.rematch.clear();
                log('room', room.code, 'rematch');
                return broadcastState(room, 'start');
            }
            case 'leave': {
                const room = ws.room;
                if (!room) return;
                const side = seatOf(room, ws);
                notifyOpponent(room, side, 'left');
                ws.room = null;
                room.seats[side].ws = null;
                return closeRoom(room, 'left');
            }
            case 'ping':
                return send(ws, { t: 'pong' });
            default:
                return send(ws, { t: 'error', code: 'BAD_MESSAGE' });
        }
    }

    function onDisconnect(ws) {
        const room = ws.room;
        if (!room) return;
        const side = seatOf(room, ws);
        if (!side) return;
        const seat = room.seats[side];
        seat.ws = null;
        // Host dropped while waiting (typically switched to WhatsApp to share the link): keep the
        // room until waitingMs; the host resumes with its token and sees the guest if one joined.
        if (!room.started) return;
        notifyOpponent(room, side, 'away');
        seat.graceTimer = setTimeout(() => {
            notifyOpponent(room, side, 'left');
            closeRoom(room, 'player gone');
        }, cfg.graceMs);
    }

    // ---- HTTP: health check + room peek (CORS-open, read-only) ----
    const httpServer = http.createServer((req, res) => {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cache-Control', 'no-store');
        const url = new URL(req.url, 'http://x');
        if (url.pathname === '/health') {
            res.writeHead(200, { 'Content-Type': 'text/plain' });
            return res.end('ok');
        }
        const m = url.pathname.match(/^\/rooms\/([A-Za-z0-9]{1,8})$/);
        if (m) {
            const room = rooms.get(m[1].toUpperCase());
            res.writeHead(200, { 'Content-Type': 'application/json' });
            if (!room) return res.end(JSON.stringify({ exists: false }));
            const free = ['X', 'O'].find(s => !room.seats[s]);
            return res.end(JSON.stringify({ exists: true, full: !free, guestSide: free || null }));
        }
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('not found');
    });

    const wss = new WebSocketServer({ server: httpServer, path: '/ws', maxPayload: 1024 });
    wss.on('connection', ws => {
        ws.isAlive = true;
        ws.room = null;
        ws.on('pong', () => { ws.isAlive = true; });
        ws.on('message', data => {
            let msg;
            try { msg = JSON.parse(data); } catch (_) { return send(ws, { t: 'error', code: 'BAD_MESSAGE' }); }
            if (!msg || typeof msg.t !== 'string') return send(ws, { t: 'error', code: 'BAD_MESSAGE' });
            handle(ws, msg);
        });
        ws.on('close', () => onDisconnect(ws));
    });

    // Dead-socket detection and idle-room expiry. Closing idle rooms closes their sockets,
    // which lets Container Apps scale to zero.
    const pingTimer = setInterval(() => {
        for (const ws of wss.clients) {
            if (!ws.isAlive) { ws.terminate(); continue; }
            ws.isAlive = false;
            try { ws.ping(); } catch (_) {}
        }
    }, cfg.pingMs);
    const sweepTimer = setInterval(() => {
        const now = Date.now();
        for (const room of rooms.values()) {
            const limit = room.started ? cfg.idleMs : cfg.waitingMs;
            if (now - room.lastActivity > limit) closeRoom(room, 'idle');
        }
    }, cfg.sweepMs);

    return {
        listen(port, host = '0.0.0.0') {
            return new Promise(resolve => httpServer.listen(port, host, () => resolve(httpServer.address().port)));
        },
        close() {
            clearInterval(pingTimer);
            clearInterval(sweepTimer);
            for (const room of [...rooms.values()]) closeRoom(room, 'shutdown');
            for (const ws of wss.clients) ws.terminate();
            return new Promise(r => wss.close(() => httpServer.close(() => r())));
        },
        rooms,
    };
}

module.exports = { createServer, applyMove, newGame, checkWin };

if (require.main === module) {
    const port = Number(process.env.PORT) || 8787;
    const srv = createServer();
    srv.listen(port).then(p => console.log(`Tic Tac Twist server on :${p} (ws path /ws, health /health)`));
    const stop = () => srv.close().then(() => process.exit(0));
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
}
