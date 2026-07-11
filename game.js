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
let gameMode = 'pve'; // 'pve' (Player vs Computer) or 'pvp' (Player vs Player)
let humanColor = 'X'; // Human player's color in PvE
let aiColor = 'O'; // AI player's color in PvE
let lastMove = -1; // Index of the last placed mark
let winner = null; // 'X', 'O', 'Draw', or null
let winningCells = []; // Highlight winning cells
let isAiThinking = false;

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

// Transposition Cache for the Fallback Solver
const fallbackCache = new Map();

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
    
    // Check if cell is blocked (adjacent to the opponent's last move)
    const blocked = lastMove !== -1 && isAdjacent(index, lastMove);
    if (blocked && !lifelineActive) {
        triggerCellShake(index);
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

// Checks if a cell index is adjacent to another cell index
function isAdjacent(idx1, idx2) {
    if (idx1 === -1 || idx2 === -1) return false;
    const r1 = Math.floor(idx1 / 4);
    const c1 = idx1 % 4;
    const r2 = Math.floor(idx2 / 4);
    const c2 = idx2 % 4;
    return Math.abs(r1 - r2) <= 1 && Math.abs(c1 - c2) <= 1;
}

// Get valid moves, incorporating Player 2's lifeline
function getValidMoves(currentBoard, opponentLastMove, turn, lifelineUsed) {
    const moves = [];
    const isPlayer2 = (turn === 'O');
    
    for (let i = 0; i < 16; i++) {
        if (currentBoard[i] === null) {
            if (opponentLastMove === -1) {
                moves.push(i);
            } else {
                const adjacent = isAdjacent(i, opponentLastMove);
                if (!adjacent) {
                    moves.push(i);
                } else if (isPlayer2 && !lifelineUsed) {
                    moves.push(i); // Lifeline allows playing adjacent cells
                }
            }
        }
    }
    return moves;
}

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

// Calculates the best moves for the current player using Minimax AI logic
function getHintMoves() {
    fallbackCache.clear();
    const validMoves = getValidMoves(board, lastMove, currentPlayer, lifelineSpent);
    if (validMoves.length === 0) return [];
    
    const results = [];
    for (const move of validMoves) {
        // Place move
        board[move] = currentPlayer;
        
        const nextTurn = (currentPlayer === 'X' ? 'O' : 'X');
        const isPlayer2 = (currentPlayer === 'O');
        const wasAdjacent = lastMove !== -1 && isAdjacent(move, lastMove);
        const nextLifelineSpent = lifelineSpent || (isPlayer2 && wasAdjacent);
        
        // Solve starting from this configuration
        const res = runMinimax(board, move, nextTurn, 0, -Infinity, Infinity, nextLifelineSpent);
        
        // Undo move
        board[move] = null;
        
        // score is normalized relative to current player (higher = better for currentPlayer)
        const score = (currentPlayer === aiColor) ? res.score : -res.score;
        results.push({ move, score });
    }
    
    // Sort moves by score descending (best move first)
    const maxScore = Math.max(...results.map(r => r.score));
    const bestMoves = results.filter(r => r.score === maxScore).map(r => r.move);
    
    // Pick up to 3 random moves from the tied best moves
    const shuffled = bestMoves.sort(() => Math.random() - 0.5);
    const selected = shuffled.slice(0, 3);
    
    // Map outcome descriptions
    let outcomeLabel = "(Draw)";
    if (maxScore > 50) outcomeLabel = "(Win)";
    if (maxScore < -50) outcomeLabel = "(Loss)";
    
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
            } else {
                // Apply hover preview class
                cell.classList.add(currentPlayer === 'X' ? 'x-hover' : 'o-hover');
            }
        }
    });

    // Update Lifeline Button UI state
    const btnLifeline = document.getElementById('lifeline-btn');
    if (lifelineSpent) {
        btnLifeline.disabled = true;
        btnLifeline.textContent = "Lifeline (Spent)";
        btnLifeline.classList.remove('active');
    } else if (winner || isAiThinking) {
        btnLifeline.disabled = true;
        btnLifeline.classList.remove('active');
    } else if (currentPlayer === 'O') {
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
    
    if (winner) {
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
    if (hintActive && !winner && isHumanTurn) {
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
   SYNCHRONOUS MINIMAX SOLVER
   Used for calculations on the main thread and solving developer hints.
   ========================================================================= */

function solveMinimaxSync() {
    fallbackCache.clear();
    
    // Quick first move optimization
    const isBoardEmpty = board.every(cell => cell === null);
    if (isBoardEmpty) {
        const centers = [5, 6, 9, 10];
        return { move: centers[Math.floor(Math.random() * centers.length)], lifelineUsed: false };
    }
    
    const result = runMinimax(board, lastMove, currentPlayer, 0, -Infinity, Infinity, lifelineSpent);
    return { move: result.move, lifelineUsed: result.lifelineUsed };
}

function runMinimax(currentBoard, opponentLastMove, turn, depth, alpha, beta, lifelineUsed) {
    const stateKey = currentBoard.map(x => x === null ? '.' : x).join('') + '|' + 
                      opponentLastMove + '|' + turn + '|' + (lifelineUsed ? '1' : '0');
    
    if (fallbackCache.has(stateKey)) {
        return fallbackCache.get(stateKey);
    }
    
    // Check terminal
    const winnerCheck = checkWin(currentBoard);
    if (winnerCheck) {
        const score = (winnerCheck.winner === aiColor) ? (100 - depth) : (-100 + depth);
        return { score, move: -1, lifelineUsed: false };
    }
    
    const validMoves = getValidMoves(currentBoard, opponentLastMove, turn, lifelineUsed);
    if (validMoves.length === 0) {
        return { score: 0, move: -1, lifelineUsed: false }; // Draw
    }
    
    sortMovesForSync(currentBoard, validMoves, turn);
    
    const isMaximizing = (turn === aiColor);
    let bestScore = isMaximizing ? -Infinity : Infinity;
    let bestMove = -1;
    let bestLifelineUsed = false;
    
    for (let i = 0; i < validMoves.length; i++) {
        const move = validMoves[i];
        
        currentBoard[move] = turn;
        
        const nextTurn = (turn === 'X' ? 'O' : 'X');
        const isPlayer2 = (turn === 'O');
        const wasAdjacent = isAdjacent(move, opponentLastMove);
        const nextLifelineUsed = lifelineUsed || (isPlayer2 && wasAdjacent);
        
        const result = runMinimax(currentBoard, move, nextTurn, depth + 1, alpha, beta, nextLifelineUsed);
        
        currentBoard[move] = null;
        
        if (isMaximizing) {
            if (result.score > bestScore) {
                bestScore = result.score;
                bestMove = move;
                bestLifelineUsed = (isPlayer2 && wasAdjacent);
            }
            alpha = Math.max(alpha, bestScore);
        } else {
            if (result.score < bestScore) {
                bestScore = result.score;
                bestMove = move;
                bestLifelineUsed = (isPlayer2 && wasAdjacent);
            }
            beta = Math.min(beta, bestScore);
        }
        
        if (beta <= alpha) {
            break;
        }
    }
    
    const val = { score: bestScore, move: bestMove, lifelineUsed: bestLifelineUsed };
    fallbackCache.set(stateKey, val);
    return val;
}

function sortMovesForSync(currentBoard, moves, player) {
    const opponent = player === 'X' ? 'O' : 'X';
    const weights = moves.map(move => {
        currentBoard[move] = player;
        if (checkWin(currentBoard)) {
            currentBoard[move] = null;
            return 1000;
        }
        
        currentBoard[move] = opponent;
        if (checkWin(currentBoard)) {
            currentBoard[move] = null;
            return 500;
        }
        currentBoard[move] = null;
        
        const row = Math.floor(move / 4);
        const col = move % 4;
        if ((row === 1 || row === 2) && (col === 1 || col === 2)) return 10;
        if ((row === 0 || row === 3) && (col === 0 || col === 3)) return 5;
        return 1;
    });
    
    const zipped = moves.map((move, i) => ({ move, weight: weights[i] }));
    zipped.sort((a, b) => b.weight - a.weight);
    for (let i = 0; i < moves.length; i++) {
        moves[i] = zipped[i].move;
    }
}
