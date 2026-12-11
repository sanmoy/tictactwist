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
let gameMode = 'pve'; // 'pve' (vs Computer), 'pvp' (Local 2-Player, hidden from UI), 'online' (see online.js)
let humanColor = 'X'; // Human player's color in PvE
let aiColor = 'O'; // AI player's color in PvE
let lastMove = -1; // Index of the last placed mark
let winner = null; // 'X', 'O', 'Draw', or null
let winningCells = []; // Highlight winning cells
let isAiThinking = false;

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
        
        worker = new Worker('solver-worker.js');
        worker.onmessage = function(e) {
            hideThinking();
            const { move, lifelineUsed } = e.data;
            if (lifelineUsed) {
                lifelineSpent = true;
                statusAnnouncement = "AI used its Lifeline! ";
                setTimeout(() => {
                    statusAnnouncement = "";
                    updateUI();
                }, 3000);
            }
            executeMove(move);
        };
        worker.onerror = function(err) {
            console.warn("Worker error, switching to main-thread solver fallback:", err);
            useFallbackSolver = true;
            hideThinking();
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
    const pveSettings = document.getElementById('pve-settings');
    
    btnPve.addEventListener('click', () => {
        btnPve.classList.add('active');
        btnPvp.classList.remove('active');
        pveSettings.style.display = 'flex';
        gameMode = 'pve';
        resetGame();
    });
    
    btnPvp.addEventListener('click', () => {
        btnPvp.classList.add('active');
        btnPve.classList.remove('active');
        pveSettings.style.display = 'none';
        gameMode = 'pvp';
        resetGame();
    });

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
    hideThinking();
    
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
        statusAnnouncement = "Player O used Lifeline! ";
        setTimeout(() => {
            statusAnnouncement = "";
            updateUI();
        }, 3000);
    }
    
    // Always reset active lifeline state after a move is made
    lifelineActive = false;
    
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
        !online ? 'P2 Lifeline' : onlineSide === 'O' ? 'Your Lifeline' : "Friend's Lifeline";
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
        if (winner === 'Draw') statusText.textContent = "Stalemate! It's a Draw.";
        else if (winner) statusText.textContent = winner === onlineSide ? 'You win! 🎉' : 'Your friend wins.';
        else if (onlineHooks && onlineHooks.locked) statusText.textContent = 'Game ended.';
        else if (currentPlayer === onlineSide) statusText.textContent = statusAnnouncement + 'Your turn';
        else statusText.textContent = statusAnnouncement + 'Waiting for your friend…';
    } else if (winner) {
        turnDot.style.display = 'none';
        if (winner === 'Draw') {
            statusText.textContent = "Stalemate! It's a Draw.";
        } else {
            statusText.textContent = `Player ${winner} Wins!`;
        }
    } else {
        turnDot.style.display = 'inline-block';
        turnDot.className = 'turn-dot ' + (currentPlayer === 'X' ? 'x-turn' : 'o-turn');
        
        if (gameMode === 'pve' && currentPlayer === aiColor) {
            statusText.textContent = "AI is thinking...";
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
function triggerAiMove() {
    isAiThinking = true;
    showThinking();
    
    if (useFallbackSolver) {
        setTimeout(() => {
            const result = solveMinimaxSync();
            hideThinking();
            if (result.lifelineUsed) {
                lifelineSpent = true;
                statusAnnouncement = "AI used its Lifeline! ";
                setTimeout(() => {
                    statusAnnouncement = "";
                    updateUI();
                }, 3000);
            }
            executeMove(result.move);
        }, 80);
    } else {
        worker.postMessage({
            board,
            lastMove,
            turn: currentPlayer,
            aiColor,
            lifelineSpent
        });
    }
}

function showThinking() {
    document.getElementById('thinking-overlay').classList.add('active');
}

function hideThinking() {
    isAiThinking = false;
    document.getElementById('thinking-overlay').classList.remove('active');
}

/* =========================================================================
   SYNCHRONOUS SOLVER (main thread, used under file://)
   ========================================================================= */

function solveMinimaxSync() {
    // Empty board: weighted random opening (60% corner), see solver-core.js openingMove
    if (board.every(cell => cell === null)) {
        return { move: TicTacTwistSolver.openingMove(), lifelineUsed: false };
    }
    const result = mainSolver.bestMove(board, lastMove, currentPlayer, lifelineSpent);
    return { move: result.move, lifelineUsed: result.lifelineUsed };
}
