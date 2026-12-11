// Tic Tac Twist — screens (home, online play) and the WebSocket client.
// The server (server/server.js) is authoritative: this file only sends intents and renders
// the state it receives via applyOnlineState() in game.js. Design: docs/ONLINE.md.
(function () {
    'use strict';

    // Production server (Azure Container Apps). Empty until deployed: online play is then
    // offered only on local/LAN hosts or with ?server=wss://...
    const PROD_SERVER_URL = '';
    const STORE_KEY = 'tictactwist-online';
    const GRACE_RECONNECT_MS = 110 * 1000; // a bit under the server's 2-min seat grace

    const $ = id => document.getElementById(id);
    const params = new URLSearchParams(location.search);

    // ---------- server address ----------
    function serverUrl() {
        const q = params.get('server');
        if (q) return /\/ws$/.test(q) ? q : q.replace(/\/$/, '') + '/ws';
        const h = location.hostname;
        const local = h === 'localhost' || h === '127.0.0.1' || h.endsWith('.local') ||
            /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h);
        if (local) return `ws://${h}:8787/ws`;
        return PROD_SERVER_URL;
    }
    const WS_URL = serverUrl();
    const HTTP_BASE = WS_URL.replace(/^ws/, 'http').replace(/\/ws$/, '');

    // ---------- screens ----------
    function show(name) {
        document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === 'screen-' + name));
        window.scrollTo(0, 0);
    }
    function sideBadge(el, side) { el.textContent = side; el.className = 'side-badge ' + side.toLowerCase(); }
    function setUrlRoom(code) {
        const u = new URL(location.href);
        if (code) u.searchParams.set('room', code); else u.searchParams.delete('room');
        history.replaceState(null, '', u);
    }
    function shareLink(code) {
        const u = new URL(location.origin + location.pathname);
        u.searchParams.set('room', code);
        if (params.get('server')) u.searchParams.set('server', params.get('server'));
        return u.toString();
    }

    // ---------- session (token survives reloads in this tab) ----------
    const store = {
        get() { try { return JSON.parse(sessionStorage.getItem(STORE_KEY)); } catch (_) { return null; } },
        set(v) { sessionStorage.setItem(STORE_KEY, JSON.stringify(v)); },
        clear() { sessionStorage.removeItem(STORE_KEY); },
    };

    // ---------- connection ----------
    let ws = null;
    let connecting = null;
    let room = null;          // { code, token, you } once created/joined
    let phase = 'idle';       // idle | waiting | playing | over | closed
    let leaving = false;
    let reconnectTimer = null, reconnectStarted = 0, reconnectDelay = 1000;
    let pendingOnOpen = null; // message to send once connected
    let opponentStatus = 'here';
    let lastState = null;

    function setPills(state, text) {
        for (const id of ['server-pill', 'invited-pill']) {
            const p = $(id);
            p.classList.toggle('ready', state === 'ready');
            p.classList.toggle('failed', state === 'failed');
            p.querySelector('.pill-text').textContent = text;
        }
    }

    function connect() {
        if (ws && ws.readyState === WebSocket.OPEN) return Promise.resolve();
        if (connecting) return connecting;
        setPills('waking', 'Waking up the server…');
        connecting = new Promise((resolve, reject) => {
            let sock;
            try { sock = new WebSocket(WS_URL); } catch (e) { connecting = null; return reject(e); }
            ws = sock;
            const slow = setTimeout(() => setPills('waking', 'Starting the server… a few seconds'), 2500);
            sock.onopen = () => {
                clearTimeout(slow);
                connecting = null;
                reconnectDelay = 1000;
                setPills('ready', 'Server ready');
                resolve();
            };
            sock.onerror = () => {};
            sock.onclose = () => {
                clearTimeout(slow);
                const wasConnecting = !!connecting;
                connecting = null;
                if (ws === sock) ws = null;
                if (wasConnecting) {
                    setPills('failed', "Can't reach the server");
                    reject(new Error('connect failed'));
                }
                onSocketLost();
            };
            sock.onmessage = e => {
                let msg;
                try { msg = JSON.parse(e.data); } catch (_) { return; }
                onMessage(msg);
            };
        });
        return connecting;
    }

    function send(msg) {
        if (ws && ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify(msg)); return true; }
        return false;
    }

    // Reconnect + resume while in a room (phone sleep, app switch, network blip).
    function onSocketLost() {
        if (!room || leaving || phase === 'closed') return;
        if (!reconnectStarted) reconnectStarted = Date.now();
        if (phase === 'playing' || phase === 'over') showBanner('Connection lost — reconnecting…');
        updateUI();
        scheduleReconnect();
    }
    function scheduleReconnect() {
        clearTimeout(reconnectTimer);
        if (Date.now() - reconnectStarted > GRACE_RECONNECT_MS) {
            return endRoom("Couldn't reconnect. The game has ended.");
        }
        reconnectTimer = setTimeout(resume, reconnectDelay);
        reconnectDelay = Math.min(reconnectDelay * 2, 8000);
    }
    function resume() {
        if (!room) return;
        connect().then(() => send({ t: 'resume', code: room.code, token: room.token }))
            .catch(() => scheduleReconnect());
    }
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && room && !leaving && phase !== 'closed' &&
            !(ws && ws.readyState === WebSocket.OPEN)) {
            reconnectDelay = 1000;
            resume();
        }
    });

    // ---------- messages ----------
    function onMessage(msg) {
        switch (msg.t) {
            case 'created':
                room = { code: msg.code, token: msg.token, you: msg.you };
                store.set(room);
                phase = 'waiting';
                setUrlRoom(msg.code);
                renderInvite();
                show('invite');
                return;
            case 'joined':
                room = { code: msg.code, token: msg.token, you: msg.you };
                store.set(room);
                setUrlRoom(msg.code);
                return;
            case 'resumed':
                reconnectStarted = 0;
                reconnectDelay = 1000;
                room.you = msg.you;
                hideBanner();
                if (!msg.started) { phase = 'waiting'; renderInvite(); show('invite'); }
                return;
            case 'start':
            case 'state':
                reconnectStarted = 0;
                room.you = msg.you;
                store.set(room);
                lastState = msg.state;
                opponentStatus = msg.opponent;
                if (msg.t === 'start') hideBanner();
                phase = msg.state.result ? 'over' : 'playing';
                enterGameScreen();
                applyOnlineState(msg.state, msg.you);
                renderOpponent();
                renderOver();
                return;
            case 'opponent':
                if (msg.status === 'rematch') { renderOver(); return; }
                opponentStatus = msg.status === 'back' ? 'here' : msg.status;
                renderOpponent();
                updateUI();
                return;
            case 'closed':
                if (msg.reason === 'idle') return endRoom('Game closed after 5 minutes without a move.');
                if (msg.reason === 'left' || msg.reason === 'player gone') return endRoom('Your friend left the game.');
                if (msg.reason === 'shutdown') return endRoom('The game server restarted, so this game has ended.');
                return endRoom('The game has ended.');
            case 'error':
                return onError(msg);
        }
    }

    function onError(msg) {
        const text = {
            NOT_FOUND: 'No game with that code. Check it, or ask your friend for a new link.',
            FULL: 'That game already has two players.',
            BAD_TOKEN: 'That game has ended.',
        }[msg.code];
        if (msg.resume) {
            // Our seat is gone (server restarted or room expired)
            return endRoom(text || 'The game has ended.');
        }
        if (msg.code === 'ILLEGAL' || msg.code === 'NOT_YOUR_TURN' || msg.code === 'GAME_OVER') {
            // UI should prevent these; resync just in case
            if (lastState) applyOnlineState(lastState, room.you);
            return;
        }
        if ($('screen-join').classList.contains('active')) {
            $('join-error').textContent = text || 'Something went wrong. Try again.';
            $('join-submit').disabled = false;
            $('join-submit').textContent = 'Join game';
        } else if ($('screen-invited').classList.contains('active')) {
            showInvitedError(text || 'Something went wrong.');
        }
    }

    // ---------- game screen (online) ----------
    function enterGameScreen() {
        $('ai-bar').hidden = true;
        $('online-bar').hidden = false;
        $('pve-settings').hidden = true;
        $('reset-btn').hidden = true;
        $('online-code').textContent = room.code;
        sideBadge($('online-side'), room.you);
        if (!$('screen-game').classList.contains('active')) show('game');
    }
    function showBanner(text, bad) {
        const b = $('online-banner');
        b.textContent = text;
        b.classList.toggle('bad', !!bad);
        b.hidden = false;
    }
    function hideBanner() { $('online-banner').hidden = true; }
    function renderOpponent() {
        if (phase === 'closed') return;
        if (opponentStatus === 'away') showBanner('Your friend lost connection — waiting for them to come back…');
        else if (opponentStatus === 'waiting') showBanner('Waiting for your friend…');
        else hideBanner();
    }
    function renderOver() {
        const over = phase === 'over' || phase === 'closed';
        $('online-over').hidden = !over;
        if (!over) return;
        const note = $('rematch-note');
        const btn = $('online-rematch');
        if (phase === 'closed') { btn.hidden = true; note.hidden = true; return; }
        btn.hidden = false;
        const asked = lastState ? lastState.rematch : [];
        const meAsked = asked.includes(room.you);
        const friendAsked = asked.length > 0 && !meAsked;
        btn.disabled = meAsked;
        btn.textContent = friendAsked ? '✅ Accept rematch (swap sides)' : '🔁 Rematch (swap sides)';
        note.hidden = !(meAsked || friendAsked);
        note.textContent = meAsked ? 'Waiting for your friend to accept the rematch…' : 'Your friend wants a rematch!';
    }
    function endRoom(text) {
        clearTimeout(reconnectTimer);
        const inGame = phase === 'playing' || phase === 'over';
        phase = 'closed';
        store.clear();
        room = null;
        if (ws) { try { ws.close(); } catch (_) {} }
        if (inGame) {
            showBanner(text, true);
            onlineHooks.locked = true;
            updateUI();
            renderOver();
        } else {
            goHome();
            if (text) alert(text);
        }
    }

    onlineHooks = {
        locked: false,
        canMove() {
            return !this.locked && phase === 'playing' && opponentStatus !== 'left' && !!ws && ws.readyState === WebSocket.OPEN;
        },
        sendMove(index) {
            send({ t: 'move', cell: index });
        },
    };

    // ---------- navigation ----------
    function goHome() {
        clearTimeout(reconnectTimer);
        room = null;
        phase = 'idle';
        opponentStatus = 'here';
        lastState = null;
        onlineHooks.locked = false;
        setUrlRoom(null);
        hideBanner();
        $('online-over').hidden = true;
        show('home');
    }
    function leaveRoom() {
        leaving = true;
        send({ t: 'leave' });
        store.clear();
        if (ws) { try { ws.close(); } catch (_) {} }
        leaving = false;
        goHome();
    }

    document.querySelectorAll('[data-nav]').forEach(b => b.addEventListener('click', () => show(b.dataset.nav)));

    $('home-ai').addEventListener('click', () => {
        $('ai-bar').hidden = false;
        $('online-bar').hidden = true;
        $('pve-settings').hidden = false;
        $('reset-btn').hidden = false;
        $('online-over').hidden = true;
        hideBanner();
        show('game');
        startAiGame();
    });
    $('ai-home').addEventListener('click', () => show('home'));

    if (!WS_URL) {
        $('home-friend').disabled = true;
        $('home-friend-desc').textContent = 'Coming soon';
    }
    $('home-friend').addEventListener('click', () => {
        show('friend');
        connect().catch(() => {});
    });
    $('friend-create').addEventListener('click', () => { $('side-error').textContent = ''; show('side'); });
    $('friend-join').addEventListener('click', () => { show('join'); resetCodeInputs(); connect().catch(() => {}); });

    // ---------- create ----------
    document.querySelectorAll('[data-side]').forEach(b => b.addEventListener('click', async () => {
        const buttons = document.querySelectorAll('[data-side]');
        buttons.forEach(x => { x.disabled = true; });
        $('side-error').textContent = ws && ws.readyState === WebSocket.OPEN ? '' : 'Starting the server…';
        try {
            await connect();
            $('side-error').textContent = '';
            send({ t: 'create', side: b.dataset.side });
        } catch (_) {
            $('side-error').textContent = "Can't reach the game server. Check your connection and try again.";
        } finally {
            buttons.forEach(x => { x.disabled = false; });
        }
    }));

    function renderInvite() {
        sideBadge($('invite-side'), room.you);
        $('invite-code').textContent = room.code;
        $('invite-link').textContent = shareLink(room.code);
    }
    const shareText = () => `Play Tic Tac Twist with me! Tap to join (code ${room.code}): ${shareLink(room.code)}`;
    $('share-wa').addEventListener('click', () => {
        window.open('https://wa.me/?text=' + encodeURIComponent(shareText()), '_blank', 'noopener');
    });
    $('share-native').addEventListener('click', async () => {
        if (navigator.share) {
            try { await navigator.share({ title: 'Tic Tac Twist', text: shareText() }); } catch (_) {}
        } else {
            copyLink();
        }
    });
    async function copyLink() {
        const link = shareLink(room.code);
        try { await navigator.clipboard.writeText(link); }
        catch (_) { // non-secure context (LAN http): fall back to a selection copy
            const t = document.createElement('textarea');
            t.value = link; document.body.appendChild(t); t.select();
            try { document.execCommand('copy'); } catch (__) {}
            t.remove();
        }
        $('share-copy').textContent = '✓ Copied';
        setTimeout(() => { $('share-copy').textContent = '📋 Copy link'; }, 1500);
    }
    $('share-copy').addEventListener('click', copyLink);
    $('invite-cancel').addEventListener('click', leaveRoom);

    // ---------- join with code ----------
    const inputs = [...$('code-inputs').querySelectorAll('input')];
    const codeValue = () => inputs.map(i => i.value).join('');
    function resetCodeInputs() {
        inputs.forEach(i => { i.value = ''; });
        $('join-error').textContent = '';
        $('join-submit').disabled = true;
        $('join-submit').textContent = 'Join game';
        setTimeout(() => inputs[0].focus(), 50);
    }
    inputs.forEach((inp, i) => {
        inp.addEventListener('input', () => {
            const v = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
            if (v.length > 1) { // pasted or autocompleted several characters
                v.split('').slice(0, 4 - i).forEach((ch, k) => { inputs[i + k].value = ch; });
                inputs[Math.min(i + v.length, 3)].focus();
            } else {
                inp.value = v;
                if (v && i < 3) inputs[i + 1].focus();
            }
            $('join-error').textContent = '';
            $('join-submit').disabled = codeValue().length !== 4;
        });
        inp.addEventListener('keydown', e => {
            if (e.key === 'Backspace' && !inp.value && i > 0) inputs[i - 1].focus();
            if (e.key === 'Enter' && !$('join-submit').disabled) $('join-submit').click();
        });
    });
    $('join-submit').addEventListener('click', async () => {
        $('join-submit').disabled = true;
        $('join-submit').textContent = 'Joining…';
        try {
            await connect();
            send({ t: 'join', code: codeValue() });
        } catch (_) {
            $('join-error').textContent = "Can't reach the game server. Try again.";
            $('join-submit').disabled = false;
            $('join-submit').textContent = 'Join game';
        }
    });

    // ---------- opened an invite link ----------
    function showInvitedError(text) {
        $('invited-title').textContent = 'Game not available';
        $('invited-sub').textContent = text;
        $('invited-side-line').hidden = true;
        $('invited-pill').hidden = true;
        $('invited-accept').hidden = true;
        $('invited-decline').textContent = 'Home';
    }
    async function openInvite(code) {
        show('invited');
        $('invited-code').textContent = code;
        $('invited-accept').disabled = true;
        $('invited-accept').textContent = 'Join game';
        if (!WS_URL) return showInvitedError('Online play is not available yet.');
        try {
            const [peek] = await Promise.all([
                fetch(`${HTTP_BASE}/rooms/${encodeURIComponent(code)}`, { cache: 'no-store' }).then(r => r.json()),
                connect(),
            ]);
            if (!peek.exists) return showInvitedError('This game has ended, or the link is wrong. Ask your friend for a new one.');
            if (peek.full) return showInvitedError('That game already has two players.');
            sideBadge($('invited-side'), peek.guestSide);
            $('invited-side-desc').textContent = peek.guestSide === 'X' ? '(you move first)' : '(second, with the lifeline)';
            $('invited-side-line').hidden = false;
            $('invited-accept').disabled = false;
        } catch (_) {
            setPills('failed', "Can't reach the server");
            $('invited-sub').textContent = "Can't reach the game server. Check your connection and reload.";
        }
    }
    $('invited-accept').addEventListener('click', () => {
        $('invited-accept').disabled = true;
        $('invited-accept').textContent = 'Joining…';
        send({ t: 'join', code: $('invited-code').textContent });
    });
    $('invited-decline').addEventListener('click', goHome);

    // ---------- in-game buttons ----------
    $('online-leave').addEventListener('click', () => {
        if (phase === 'closed' || confirm('Leave this game? Your friend will be told you left.')) leaveRoom();
    });
    $('online-home').addEventListener('click', () => { if (room) leaveRoom(); else goHome(); });
    $('online-rematch').addEventListener('click', () => { send({ t: 'rematch' }); $('online-rematch').disabled = true; });

    // ---------- boot ----------
    document.addEventListener('DOMContentLoaded', () => {
        const code = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
        const saved = store.get();
        if (code && saved && saved.code === code) {
            // Reload during a game in this tab: resume our seat
            room = saved;
            phase = 'waiting';
            show('invited');
            $('invited-code').textContent = code;
            $('invited-title').textContent = 'Reconnecting…';
            $('invited-accept').hidden = true;
            resume();
        } else if (code) {
            openInvite(code);
        } else {
            show('home');
        }
    });
})();
