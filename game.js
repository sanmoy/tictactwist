// 4x4 Tic-Tac-Toe Twist - Client Controller (With Adjacency Lifeline & Developer Hint Easter Egg)
// Manages board state, UI rendering, event handlers, and coordinates with AI solver.

// Winning lines definition
const WINNING_LINES = [
    [0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15], // Rows
    [0, 4, 8, 12], [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15], // Columns
    [0, 5, 10, 15], [3, 6, 9, 12]                                 // Diagonals
];

// Game State variables
let board = Array(16).fill(null);
let currentPlayer = 'X'; // 'X' always goes first
let gameMode = 'pve'; // 'pve' (vs Computer), 'pvp' (vs Human, same device), 'online' (parked, see parked/online)
let humanColor = 'X'; // Human player's color in PvE
let aiColor = 'O'; // AI player's color in PvE
let lastMove = -1; // Index of the last placed mark
let winner = null; // 'X', 'O', 'Draw', or null
let winningCells = []; // Highlight winning cells
let isAiThinking = false;
let difficulty = 'hard';   // default (user decision 2026-12-11); 'easy' | 'medium' (ai-levels.js) | 'hard' (perfect solver)
let aiRequestId = 0;       // bumps on every reset so a late AI reply from an old game is ignored
let resultTimer = null;
const AI_MIN_THINK_MS = 450;     // feels less abrupt than an instant reply
const AI_OVERLAY_DELAY_MS = 700; // only show the spinner if the AI is genuinely slow
const LEVEL_NAMES = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

// Themes: cycle order = this list. CSS lives in style.css under [data-theme="..."].
// The choice is kept in localStorage ('tt-theme'); ?theme=<name> forces one (see index.html).
const THEMES = [
    { id: 'paper', label: 'Paper & Ink' },
    { id: 'midnight', label: 'Midnight Citrus' },
    { id: 'sage', label: 'Sage Studio' },
    { id: 'mono', label: 'Mono Pop' },
];

// Online mode state (driven by online.js; the server is authoritative)
let onlineSide = null;     // 'X' or 'O' — this device's side
let onlineHooks = null;    // { sendMove(index), canMove() } provided by online.js
let onlineMoveCount = -1;  // server move counter, to detect new moves

// Lifeline State (Only for Player 2 / 'O')
let lifelineSpent = false;  // Tracks if the lifeline has been used in this game
let lifelineActive = false; // Tracks if the player has toggled the lifeline on for this turn
let statusAnnouncement = ""; // For temporary messages (e.g. "AI used Lifeline!")

// Developer Mode Hint Easter Egg State
let hintActive = false;
let titleClicks = [];

// Worker configuration
let worker = null;
let useFallbackSolver = false;

// Main-thread exact solver (file:// fallback and developer hints). See solver-core.js.
const mainSolver = TicTacTwistSolver.createSolver();

// Initialize the game when DOM content is loaded
document.addEventListener('DOMContentLoaded', () => {
    buildBoard();
    initWorker();
    setupEventListeners();
    resetGame();
});

// Build the HTML board cells dynamically
function buildBoard() {
    const boardContainer = document.getElementById('board');
    boardContainer.innerHTML = '';
    for (let i = 0; i < 16; i++) {
        const cell = document.createElement('div');
        cell.classList.add('cell');
        cell.setAttribute('data-index', i);
        cell.addEventListener('click', () => handleCellClick(i));
        boardContainer.appendChild(cell);
    }
}

// Initialize Web Worker or set fallback flag
function initWorker() {
    try {
        if (window.location.protocol === 'file:') {
            useFallbackSolver = true;
            console.log("Running under file:// protocol. Using synchronous main-thread fallback solver.");
            return;
        }
        
        // Same asset version as the page, so the worker never mixes old and new files.
        const v = (document.querySelector('script[src^="game.js"]') || {}).src || '';
        worker = new Worker('solver-worker.js' + (v.includes('?') ? v.slice(v.indexOf('?')) : ''));
        worker.onmessage = function(e) {
            applyAiMove(e.data);
        };
        worker.onerror = function(err) {
            console.warn("Worker error, switching to main-thread solver fallback:", err);
            useFallbackSolver = true;
            hideThinking();
            if (gameMode === 'pve' && !winner && currentPlayer === aiColor) triggerAiMove();
        };
    } catch (e) {
        console.warn("Web Worker initialization failed. Using main-thread solver fallback:", e);
        useFallbackSolver = true;
    }
}

// Bind UI controls and events
function setupEventListeners() {
    // Game Title Click Tracker (Easter Egg: 5 clicks within 3 seconds)
    const titleEl = document.getElementById('game-title');
    titleEl.addEventListener('click', () => {
        const now = Date.now();
        titleClicks.push(now);
        
        // Retain only last 5 clicks
        if (titleClicks.length > 5) {
            titleClicks.shift();
        }
        
        // Verify click window
        if (titleClicks.length === 5 && (titleClicks[4] - titleClicks[0] <= 3000)) {
            hintActive = !hintActive;
            titleClicks = []; // Clear
            
            // Set brief announcement
            statusAnnouncement = hintActive ? "🛠️ Developer Mode Enabled! " : "🛠️ Developer Mode Disabled! ";
            setTimeout(() => {
                statusAnnouncement = "";
                updateUI();
            }, 2500);
            
            updateUI();
        }
    });

    // Mode selector
    const btnPve = document.getElementById('mode-pve');
    const btnPvp = document.getElementById('mode-pvp');
    const pveRows = document.querySelectorAll('.pve-only');
    
    btnPve.addEventListener('click', () => {
        btnPve.classList.add('active');
        btnPvp.classList.remove('active');
        pveRows.forEach(r => { r.hidden = false; });
        gameMode = 'pve';
        resetGame();
    });
    
    btnPvp.addEventListener('click', () => {
        btnPvp.classList.add('active');
        btnPve.classList.remove('active');
        pveRows.forEach(r => { r.hidden = true; });
        gameMode = 'pvp';
        resetGame();
    });

    // Difficulty (vs Computer)
    document.querySelectorAll('#difficulty-group .btn-option').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('#difficulty-group .btn-option').forEach(b => b.classList.toggle('active', b === btn));
            difficulty = btn.dataset.level;
            resetGame();
        });
    });

    // Theme button: cycle and remember
    document.getElementById('theme-btn').addEventListener('click', nextTheme);

    // Rules: the star by the title and the "Rules below" link scroll to the rules
    const showRules = (e) => {
        e.preventDefault();
        e.stopPropagation(); // don't count towards the title easter egg
        track('rules_view', { source: e.currentTarget.id === 'rules-star' ? 'star' : 'link' });
        const rules = document.getElementById('rules');
        rules.scrollIntoView({ behavior: 'smooth', block: 'center' });
        rules.classList.add('flash');
        setTimeout(() => rules.classList.remove('flash'), 1200);
    };
    document.getElementById('rules-star').addEventListener('click', showRules);
    document.getElementById('rules-link').addEventListener('click', showRules);

    // Game-over dialog
    document.getElementById('result-new').addEventListener('click', resetGame);
    document.getElementById('result-close').addEventListener('click', hideResult);
    document.getElementById('result').addEventListener('click', (e) => { if (e.target.id === 'result') hideResult(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideResult(); });

    // Color/Who goes first selector
    const btnPlayX = document.getElementById('play-x');
    const btnPlayO = document.getElementById('play-o');
    
    btnPlayX.addEventListener('click', () => {
        btnPlayX.classList.add('active', 'x-theme');
        btnPlayO.classList.remove('active', 'o-theme');
        humanColor = 'X';
        aiColor = 'O';
        resetGame();
    });
    
    btnPlayO.addEventListener('click', () => {
        btnPlayO.classList.add('active', 'o-theme');
        btnPlayX.classList.remove('active', 'x-theme');
        humanColor = 'O';
        aiColor = 'X';
        resetGame();
    });

    // Lifeline Button
    const btnLifeline = document.getElementById('lifeline-btn');
    btnLifeline.addEventListener('click', () => {
        if (winner || isAiThinking) return;
        if (currentPlayer !== 'O') return; // Only Player 2 (O) can use lifeline
        if (lifelineSpent) return;
        if (gameMode === 'online' && onlineSide !== 'O') return;
        
        lifelineActive = !lifelineActive;
        updateUI();
    });

    // Reset Button
    document.getElementById('reset-btn').addEventListener('click', resetGame);
}

// Reset Game State to start fresh
function resetGame() {
    board = Array(16).fill(null);
    currentPlayer = 'X';
    lastMove = -1;
    winner = null;
    winningCells = [];
    isAiThinking = false;
    lifelineSpent = false;
    lifelineActive = false;
    statusAnnouncement = "";
    aiRequestId++;
    trackAbandoned('new_game');
    resetGameStats();
    hideThinking();
    hideResult();
    
    updateUI();
    
    // If PvE mode and AI is X, AI makes the first move
    if (gameMode === 'pve' && aiColor === 'X') {
        triggerAiMove();
    }
}

// Handle cell clicks by player
function handleCellClick(index) {
    if (winner || isAiThinking) return;
    if (board[index] !== null) return;
    if (gameMode === 'online' && (currentPlayer !== onlineSide || !onlineHooks || !onlineHooks.canMove())) return;
    
    // Check if cell is blocked (adjacent to the opponent's last move)
    const blocked = lastMove !== -1 && isAdjacent(index, lastMove);
    if (blocked && !lifelineActive) {
        triggerCellShake(index);
        return;
    }

    if (gameMode === 'online') {
        onlineHooks.sendMove(index); // board updates when the server confirms
        return;
    }
    
    executeMove(index);
}

// Triggers a visual shake on blocked cell clicks
function triggerCellShake(index) {
    const cellEl = document.querySelector(`.cell[data-index="${index}"]`);
    if (cellEl) {
        cellEl.style.animation = 'none';
        cellEl.offsetHeight; // trigger reflow
        cellEl.style.animation = 'shake 0.2s ease-in-out';
    }
}

// Core move logic
function executeMove(index) {
    if (gameMode === 'online') return; // online moves come from the server (a late AI reply is dropped)
    if (board[index] !== null || winner) return;
    
    // Check if player used their lifeline by placing in an adjacent cell on P2's turn
    if (currentPlayer === 'O' && lastMove !== -1 && isAdjacent(index, lastMove)) {
        lifelineSpent = true;
        stats.lifeline = gameMode !== 'pve' ? 'o_player' : currentPlayer === aiColor ? 'ai' : 'player';
        statusAnnouncement = gameMode !== 'pve' ? "Player O used Lifeline! "
            : currentPlayer === aiColor ? "AI used its Lifeline! " : "You used your Lifeline! ";
        setTimeout(() => {
            statusAnnouncement = "";
            updateUI();
        }, 3000);
    }
    
    // Always reset active lifeline state after a move is made
    lifelineActive = false;
    
    if (stats.moves === 0) trackGameStart(index);
    stats.moves++;
    if (gameMode === 'pve' && currentPlayer === humanColor) stats.playerMoves++;

    board[index] = currentPlayer;
    lastMove = index;
    
    // Check winning conditions
    const winResult = checkWin(board);
    if (winResult) {
        winner = winResult.winner;
        winningCells = winResult.line;
    } else {
        // Switch turn
        currentPlayer = (currentPlayer === 'X' ? 'O' : 'X');
        
        // Check if next player has any valid moves left
        const nextMoves = getValidMoves(board, lastMove, currentPlayer, lifelineSpent);
        if (nextMoves.length === 0) {
            winner = 'Draw';
        }
    }
    
    updateUI();
    if (winner) {
        trackGameEnd();
        scheduleResult();
    }
    
    // If game is not over, check if it's AI's turn
    if (!winner && gameMode === 'pve' && currentPlayer === aiColor) {
        triggerAiMove();
    }
}

// Start a vs Computer game (home screen "vs Computer")
function startAiGame() {
    gameMode = 'pve';
    onlineSide = null;
    onlineMoveCount = -1;
    resetGame();
}

// Online: adopt the server's authoritative state. `you` is this device's side.
function applyOnlineState(s, you) {
    const isNewMove = s.moves !== onlineMoveCount;
    gameMode = 'online';
    onlineSide = you;
    board = s.board.slice();
    currentPlayer = s.turn;
    lastMove = s.lastMove;
    lifelineSpent = s.lifelineSpent;
    winner = s.result === 'draw' ? 'Draw' : s.result;
    winningCells = s.winLine || [];
    isAiThinking = false;
    if (isNewMove) {
        lifelineActive = false;
        if (s.lastMoveLifeline && s.moves > 0) {
            statusAnnouncement = (onlineSide === 'O' ? "You used your Lifeline! " : "Friend used their Lifeline! ");
            setTimeout(() => { statusAnnouncement = ""; updateUI(); }, 3000);
        }
    }
    onlineMoveCount = s.moves;
    updateUI();
}

// Rule helpers come from solver-core.js so the UI and the AI share one rule implementation.
const isAdjacent = TicTacTwistSolver.isAdjacent;
const getValidMoves = TicTacTwistSolver.getValidMoves;

// Simple check for 4-in-a-row
function checkWin(currentBoard) {
    for (let i = 0; i < WINNING_LINES.length; i++) {
        const [a, b, c, d] = WINNING_LINES[i];
        const val = currentBoard[a];
        if (val !== null && val === currentBoard[b] && val === currentBoard[c] && val === currentBoard[d]) {
            return { winner: val, line: WINNING_LINES[i] };
        }
    }
    return null;
}

// Best moves for the current player, from exact (perfect-play) move values
function getHintMoves() {
    const values = mainSolver.moveValues(board, lastMove, currentPlayer, lifelineSpent);
    if (values.length === 0) return [];

    const maxValue = Math.max(...values.map(v => v.value));
    const bestMoves = values.filter(v => v.value === maxValue).map(v => v.move);

    // Pick up to 3 random moves from the tied best moves
    const selected = bestMoves.sort(() => Math.random() - 0.5).slice(0, 3);
    const outcomeLabel = maxValue > 0 ? "(Win)" : maxValue < 0 ? "(Loss)" : "(Draw)";

    return selected.map(move => {
        const row = Math.floor(move / 4) + 1;
        const col = (move % 4) + 1;
        const isAdjacentMove = lastMove !== -1 && isAdjacent(move, lastMove);
        const lifelineLabel = (currentPlayer === 'O' && isAdjacentMove) ? " [Requires Lifeline]" : "";
        return `Cell ${move + 1} (Row ${row}, Col ${col}) ${outcomeLabel}${lifelineLabel}`;
    });
}

// Update the UI presentation
function updateUI() {
    const boardContainer = document.getElementById('board');
    
    // Toggle active lifeline styles on the board container
    if (lifelineActive) {
        boardContainer.classList.add('lifeline-active');
    } else {
        boardContainer.classList.remove('lifeline-active');
    }
    const online = gameMode === 'online';
    const myOnlineTurn = online && !winner && currentPlayer === onlineSide && onlineHooks && onlineHooks.canMove();
    boardContainer.classList.toggle('not-my-turn', online && !myOnlineTurn);
    
    const cells = document.querySelectorAll('.cell');
    cells.forEach((cell, idx) => {
        cell.className = 'cell'; // Reset classes
        cell.textContent = '';
        
        if (board[idx] !== null) {
            cell.textContent = board[idx];
            cell.classList.add(board[idx] === 'X' ? 'x-mark' : 'o-mark');
            
            if (idx === lastMove) {
                cell.classList.add('last-move-cell');
            }
            
            if (winningCells.includes(idx)) {
                cell.classList.add('winning-cell');
            }
        } else {
            // Empty cell styling
            if (winner) return; // Do not apply hover or blocked state if game is over
            
            // Check if cell is blocked
            const blocked = lastMove !== -1 && isAdjacent(idx, lastMove);
            if (blocked) {
                cell.classList.add('blocked-cell');
            } else if (!online || myOnlineTurn) {
                // Apply hover preview class
                cell.classList.add(currentPlayer === 'X' ? 'x-hover' : 'o-hover');
            }
        }
    });

    // Update Lifeline Button UI state
    const btnLifeline = document.getElementById('lifeline-btn');
    document.getElementById('lifeline-label').textContent =
        !online ? 'Second Player Lifeline' : onlineSide === 'O' ? 'Your Lifeline' : "Friend's Lifeline";
    if (online && onlineSide === 'X') {
        // X only sees whether the friend still holds the lifeline
        btnLifeline.disabled = true;
        btnLifeline.classList.remove('active');
        btnLifeline.textContent = lifelineSpent ? 'Spent' : 'Available';
    } else if (lifelineSpent) {
        btnLifeline.disabled = true;
        btnLifeline.textContent = "Lifeline (Spent)";
        btnLifeline.classList.remove('active');
    } else if (winner || isAiThinking) {
        btnLifeline.disabled = true;
        btnLifeline.classList.remove('active');
    } else if (currentPlayer === 'O' && (!online || myOnlineTurn)) {
        // Player 2's turn and lifeline is available
        btnLifeline.disabled = false;
        if (lifelineActive) {
            btnLifeline.textContent = "Cancel Lifeline";
            btnLifeline.classList.add('active');
        } else {
            btnLifeline.textContent = "Use Lifeline";
            btnLifeline.classList.remove('active');
        }
    } else {
        // Player 1's turn
        btnLifeline.disabled = true;
        btnLifeline.textContent = "Use Lifeline";
        btnLifeline.classList.remove('active');
    }

    // Update Status bar text
    const statusText = document.getElementById('status-text');
    const turnDot = document.getElementById('turn-dot');
    
    if (online) {
        turnDot.style.display = winner ? 'none' : 'inline-block';
        turnDot.className = 'turn-dot ' + (currentPlayer === 'X' ? 'x-turn' : 'o-turn');
        if (winner === 'Draw') statusText.textContent = drawStatusText();
        else if (winner) statusText.textContent = winner === onlineSide ? 'You win! 🎉' : 'Your friend wins.';
        else if (onlineHooks && onlineHooks.locked) statusText.textContent = 'Game ended.';
        else if (currentPlayer === onlineSide) statusText.textContent = statusAnnouncement + 'Your turn';
        else statusText.textContent = statusAnnouncement + 'Waiting for your friend…';
    } else if (winner) {
        turnDot.style.display = 'none';
        if (winner === 'Draw') {
            statusText.textContent = drawStatusText();
        } else if (gameMode === 'pve') {
            statusText.textContent = winner === humanColor ? 'You win! 🎉' : 'The computer wins.';
        } else {
            statusText.textContent = `Player ${winner} Wins!`;
        }
    } else {
        turnDot.style.display = 'inline-block';
        turnDot.className = 'turn-dot ' + (currentPlayer === 'X' ? 'x-turn' : 'o-turn');
        
        if (gameMode === 'pve' && currentPlayer === aiColor) {
            statusText.textContent = statusAnnouncement + "AI is thinking…";
        } else if (gameMode === 'pve') {
            statusText.textContent = statusAnnouncement + `Your turn (${currentPlayer})`;
        } else {
            statusText.textContent = statusAnnouncement + `Player ${currentPlayer}'s Turn`;
        }
    }

    // Update Hint Panel visibility and content
    const hintPanel = document.getElementById('hint-panel');
    const hintText = document.getElementById('hint-text');
    
    const isHumanTurn = !(gameMode === 'pve' && currentPlayer === aiColor);
    if (hintActive && !winner && isHumanTurn && !online) {
        hintPanel.style.display = 'flex';
        const hints = getHintMoves();
        if (hints.length > 0) {
            hintText.textContent = `Best Moves: ${hints.join('  |  ')}`;
        } else {
            hintText.textContent = `No legal moves available.`;
        }
    } else {
        hintPanel.style.display = 'none';
    }
}

// Triggers the AI solver (using worker or main-thread fallback)
let aiStartedAt = 0;
let overlayTimer = null;

function triggerAiMove() {
    isAiThinking = true;
    aiStartedAt = performance.now();
    const id = aiRequestId;
    overlayTimer = setTimeout(showThinking, AI_OVERLAY_DELAY_MS);
    updateUI();
    
    if (useFallbackSolver) {
        setTimeout(() => {
            const result = solveMinimaxSync();
            applyAiMove({ ...result, id });
        }, 80);
    } else {
        worker.postMessage({
            id,
            board,
            lastMove,
            turn: currentPlayer,
            aiColor,
            lifelineSpent,
            level: difficulty
        });
    }
}

// AI reply from the worker or the main-thread fallback. Ignored if the game was reset meanwhile.
function applyAiMove(data) {
    if (data.id !== aiRequestId || gameMode !== 'pve') return;
    const wait = Math.max(0, AI_MIN_THINK_MS - (performance.now() - aiStartedAt));
    setTimeout(() => {
        if (data.id !== aiRequestId) return;
        hideThinking();
        executeMove(data.move); // spends the lifeline and announces it if the move needed one
    }, wait);
}

function showThinking() {
    if (isAiThinking) document.getElementById('thinking-overlay').classList.add('active');
}

function hideThinking() {
    isAiThinking = false;
    clearTimeout(overlayTimer);
    document.getElementById('thinking-overlay').classList.remove('active');
}

/* =========================================================================
   GAME-OVER DIALOG
   ========================================================================= */

// A draw is either a full board (true end) or a stalemate (squares left, none legal for the player to move).
function isBoardFull() {
    return board.every(cell => cell !== null);
}

function drawStatusText() {
    return isBoardFull() ? "Board full! It's a Draw." : "Stalemate! It's a Draw.";
}

function scheduleResult() {
    clearTimeout(resultTimer);
    resultTimer = setTimeout(showResult, winner === 'Draw' ? 500 : 900); // let the winning line show first
}

function showResult() {
    if (!winner) return;
    let emoji, title, text;
    const level = LEVEL_NAMES[difficulty];
    if (winner === 'Draw' && isBoardFull()) {
        emoji = '🤝';
        title = "It's a draw!";
        text = 'The board is full and nobody got four in a row.';
    } else if (winner === 'Draw') {
        const stuck = currentPlayer;
        emoji = '🤝';
        title = "Stalemate!";
        text = gameMode === 'pve'
            ? (stuck === humanColor ? "You have no legal square left, so it's a draw." : "The computer has no legal square left, so it's a draw.")
            : `Player ${stuck} has no legal square left, so it's a draw.`;
    } else if (gameMode === 'pve' && winner === humanColor) {
        emoji = '🏆';
        title = 'You win!';
        text = `You beat the computer on ${level}.` + (difficulty !== 'hard' ? ' Ready for a harder level?' : '');
    } else if (gameMode === 'pve') {
        emoji = '🤖';
        title = 'The computer wins';
        text = `It got four in a row on ${level}. Try again?`;
    } else {
        emoji = '🏆';
        title = `Player ${winner} wins!`;
        text = 'Four in a row. Play again?';
    }
    document.getElementById('result-emoji').textContent = emoji;
    document.getElementById('result-title').textContent = title;
    document.getElementById('result-text').textContent = text;
    document.getElementById('result').hidden = false;
    document.getElementById('result-new').focus();
}

function hideResult() {
    clearTimeout(resultTimer);
    document.getElementById('result').hidden = true;
}

/* =========================================================================
   THEMES
   ========================================================================= */

function nextTheme() {
    const current = document.documentElement.getAttribute('data-theme') || THEMES[0].id;
    const i = THEMES.findIndex(t => t.id === current);
    const next = THEMES[(i + 1) % THEMES.length];
    document.documentElement.setAttribute('data-theme', next.id);
    try { localStorage.setItem('tt-theme', next.id); } catch (e) { /* private mode: not remembered */ }
    track('theme_change', { theme: next.id });
}

/* =========================================================================
   SYNCHRONOUS SOLVER (main thread, used under file://)
   ========================================================================= */

function solveMinimaxSync() {
    if (difficulty !== 'hard') {
        return TicTacTwistLevels.chooseMove(board, lastMove, currentPlayer, lifelineSpent, difficulty);
    }
    // Empty board: weighted random opening (60% corner), see solver-core.js openingMove
    if (board.every(cell => cell === null)) {
        return { move: TicTacTwistSolver.openingMove(), lifelineUsed: false };
    }
    const result = mainSolver.bestMove(board, lastMove, currentPlayer, lifelineSpent);
    return { move: result.move, lifelineUsed: result.lifelineUsed };
}

/* =========================================================================
   ANALYTICS (Google Analytics 4, own "Tic Tac Twist" property: G-48VQECMGVK)
   index.html only loads gtag.js on nascentsoftware.com. Elsewhere events just
   go to window.dataLayer; add ?analytics=debug to also log them to the console.
   Event and parameter list: docs/ANALYTICS.md. Keep the two in sync.
   ========================================================================= */

const GAME_NAME = 'Tic Tac Twist';
const ANALYTICS_DEBUG = /[?&]analytics=debug/.test(location.search);
let stats = null;

function resetGameStats() {
    stats = { moves: 0, playerMoves: 0, startedAt: 0, lifeline: 'none', firstMove: 0, reported: false };
}
resetGameStats();

function track(name, params) {
    const p = Object.assign({ game_name: GAME_NAME }, params);
    try { if (typeof gtag === 'function') gtag('event', name, p); } catch (e) { /* analytics must never break the game */ }
    if (ANALYTICS_DEBUG) console.log('[analytics]', name, p);
}

// Settings shared by every game event.
function gameContext() {
    const pve = gameMode === 'pve';
    return {
        mode: pve ? 'vs_computer' : 'vs_human',
        difficulty: pve ? difficulty : 'none',
        player_side: pve ? humanColor : 'both',
        theme: document.documentElement.getAttribute('data-theme') || 'paper',
    };
}

function gameSeconds() {
    return stats.startedAt ? Math.round((Date.now() - stats.startedAt) / 1000) : 0;
}

// Lifetime games started in this browser (stays on the device; not personal data).
function bumpGamesPlayed() {
    let n = 1;
    try { n = (parseInt(localStorage.getItem('tt-games') || '0', 10) || 0) + 1; localStorage.setItem('tt-games', String(n)); } catch (e) {}
    return n;
}

// Sent on the first move, so page loads and setting changes don't count as games.
function trackGameStart(firstCell) {
    if (gameMode === 'online') return;
    stats.startedAt = Date.now();
    stats.firstMove = firstCell + 1;
    stats.gamesPlayed = bumpGamesPlayed();
    stats.ctx = gameContext(); // frozen: a settings change resets the game, so it can't drift
    track('game_start', Object.assign({}, stats.ctx, { first_move: stats.firstMove, games_played: stats.gamesPlayed }));
}

function trackGameEnd() {
    if (gameMode === 'online' || stats.reported || stats.moves === 0) return;
    stats.reported = true;
    let result;
    if (winner === 'Draw') result = 'draw';
    else if (gameMode === 'pve') result = winner === humanColor ? 'win' : 'loss';
    else result = winner === 'X' ? 'x_win' : 'o_win';
    track('game_end', Object.assign({}, stats.ctx, {
        result,
        end_reason: winner === 'Draw' ? 'stalemate' : 'four_in_row',
        moves: stats.moves,
        player_moves: stats.ctx.mode === 'vs_computer' ? stats.playerMoves : stats.moves,
        duration_sec: gameSeconds(),
        lifeline: stats.lifeline,
        first_move: stats.firstMove,
        games_played: stats.gamesPlayed,
    }));
}

// A game left unfinished: New Game or a settings change ('new_game'), or leaving the page ('page_closed').
function trackAbandoned(how) {
    if (!stats || gameMode === 'online' || stats.reported || stats.moves === 0 || winner) return;
    stats.reported = true;
    const p = Object.assign({}, stats.ctx, {
        how,
        moves: stats.moves,
        player_moves: stats.ctx.mode === 'vs_computer' ? stats.playerMoves : stats.moves,
        duration_sec: gameSeconds(),
        lifeline: stats.lifeline,
        games_played: stats.gamesPlayed,
    });
    if (how === 'page_closed') p.transport_type = 'beacon'; // still delivered while the page unloads
    track('game_abandoned', p);
}
window.addEventListener('pagehide', () => trackAbandoned('page_closed'));
