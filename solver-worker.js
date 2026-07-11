// 4x4 Tic-Tac-Toe Twist - AI Solver Web Worker (With Adjacency Lifeline)
// Performs optimized Minimax search with Alpha-Beta pruning and transposition caching.

const WINNING_LINES = [
    [0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15], // Rows
    [0, 4, 8, 12], [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15], // Columns
    [0, 5, 10, 15], [3, 6, 9, 12]                                 // Diagonals
];

let aiPlayer = 'O';
let opponentPlayer = 'X';
const transpositionTable = new Map();

// Check if a specific player has won the game
function checkWin(board) {
    for (let i = 0; i < WINNING_LINES.length; i++) {
        const [a, b, c, d] = WINNING_LINES[i];
        const val = board[a];
        if (val !== null && val === board[b] && val === board[c] && val === board[d]) {
            return val;
        }
    }
    return null;
}

// Check if two cells are adjacent (horizontally, vertically, or diagonally)
function isAdjacent(idx1, idx2) {
    if (idx1 === -1 || idx2 === -1) return false;
    const r1 = Math.floor(idx1 / 4);
    const c1 = idx1 % 4;
    const r2 = Math.floor(idx2 / 4);
    const c2 = idx2 % 4;
    return Math.abs(r1 - r2) <= 1 && Math.abs(c1 - c2) <= 1;
}

// Get all legal moves for the current state, incorporating Player 2's lifeline
function getValidMoves(board, opponentLastMove, turn, lifelineSpent) {
    const moves = [];
    const isPlayer2 = (turn === 'O'); // 'O' is Player 2 (second to move)
    
    for (let i = 0; i < 16; i++) {
        if (board[i] === null) {
            if (opponentLastMove === -1) {
                moves.push(i);
            } else {
                const adjacent = isAdjacent(i, opponentLastMove);
                if (!adjacent) {
                    moves.push(i);
                } else if (isPlayer2 && !lifelineSpent) {
                    // Lifeline allows Player 2 to play adjacent to opponent's last move
                    moves.push(i);
                }
            }
        }
    }
    return moves;
}

// Check if the current state is terminal and returns the winner/status
function getGameState(board, opponentLastMove, turn, lifelineSpent) {
    const winner = checkWin(board);
    if (winner) {
        return { terminal: true, winner };
    }
    
    // Check if the player whose turn it is now has any moves
    const currentMoves = getValidMoves(board, opponentLastMove, turn, lifelineSpent);
    if (currentMoves.length === 0) {
        return { terminal: true, winner: 'Draw' };
    }
    
    return { terminal: false, winner: null };
}

// Sort moves for Alpha-Beta move ordering
function sortMoves(board, moves, player) {
    const opponent = player === 'X' ? 'O' : 'X';
    
    const weights = moves.map(move => {
        // 1. Immediate win check
        board[move] = player;
        if (checkWin(board) === player) {
            board[move] = null;
            return 1000; // Immediate win
        }
        
        // 2. Block opponent immediate win check
        board[move] = opponent;
        if (checkWin(board) === opponent) {
            board[move] = null;
            return 500; // Critical block
        }
        board[move] = null;

        // 3. Center preference (cells 5, 6, 9, 10)
        const row = Math.floor(move / 4);
        const col = move % 4;
        if ((row === 1 || row === 2) && (col === 1 || col === 2)) {
            return 10;
        }
        
        // 4. Corner preference (cells 0, 3, 12, 15)
        if ((row === 0 || row === 3) && (col === 0 || col === 3)) {
            return 5;
        }
        
        return 1; // Edges
    });

    const zipped = moves.map((move, i) => ({ move, weight: weights[i] }));
    zipped.sort((a, b) => b.weight - a.weight);
    for (let i = 0; i < moves.length; i++) {
        moves[i] = zipped[i].move;
    }
}

// Minimax with Alpha-Beta Pruning
function minimax(board, opponentLastMove, turn, depth, alpha, beta, lifelineSpent) {
    // Generate a transposition table key that includes lifelineSpent
    const stateKey = board.map(x => x === null ? '.' : x).join('') + '|' + 
                      opponentLastMove + '|' + turn + '|' + (lifelineSpent ? '1' : '0');
    
    if (transpositionTable.has(stateKey)) {
        return transpositionTable.get(stateKey);
    }

    // Check game state for the player whose turn it is
    const state = getGameState(board, opponentLastMove, turn, lifelineSpent);
    if (state.terminal) {
        let score = 0;
        if (state.winner === aiPlayer) {
            score = 100 - depth; // Win faster
        } else if (state.winner === opponentPlayer) {
            score = -100 + depth; // Lose slower
        } else {
            score = 0; // Draw
        }
        return { score, move: -1, lifelineUsed: false };
    }

    const isMaximizing = (turn === aiPlayer);
    const validMoves = getValidMoves(board, opponentLastMove, turn, lifelineSpent);
    
    // Sort moves to increase alpha-beta cutoffs
    sortMoves(board, validMoves, turn);

    let bestScore = isMaximizing ? -Infinity : Infinity;
    let bestMove = -1;
    let bestLifelineUsed = false;

    for (let i = 0; i < validMoves.length; i++) {
        const move = validMoves[i];
        
        // Make move
        board[move] = turn;
        
        const nextTurn = (turn === 'X' ? 'O' : 'X');
        
        // Transition lifelineSpent
        const isPlayer2 = (turn === 'O');
        const wasAdjacent = isAdjacent(move, opponentLastMove);
        const nextLifelineSpent = lifelineSpent || (isPlayer2 && wasAdjacent);
        
        const result = minimax(board, move, nextTurn, depth + 1, alpha, beta, nextLifelineSpent);
        
        // Undo move
        board[move] = null;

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

        // Alpha-Beta Cutoff
        if (beta <= alpha) {
            break;
        }
    }

    const result = { score: bestScore, move: bestMove, lifelineUsed: bestLifelineUsed };
    transpositionTable.set(stateKey, result);
    return result;
}

// Listen for messages from game.js
self.onmessage = function(e) {
    const { board, lastMove, turn, aiColor, lifelineSpent } = e.data;
    
    aiPlayer = aiColor;
    opponentPlayer = aiPlayer === 'X' ? 'O' : 'X';
    
    // Clear transposition table for a fresh move search
    transpositionTable.clear();
    
    // Optimization: If board is completely empty, AI chooses a center cell instantly.
    const isBoardEmpty = board.every(cell => cell === null);
    if (isBoardEmpty) {
        const centers = [5, 6, 9, 10];
        const randomCenter = centers[Math.floor(Math.random() * centers.length)];
        self.postMessage({ move: randomCenter, score: 0, lifelineUsed: false });
        return;
    }
    
    // Solve position using minimax
    const startTime = performance.now();
    const result = minimax(board, lastMove, turn, 0, -Infinity, Infinity, lifelineSpent);
    const duration = performance.now() - startTime;
    
    console.log(`AI thinking took ${duration.toFixed(1)}ms. States evaluated: ${transpositionTable.size}`);
    
    self.postMessage({
        move: result.move,
        score: result.score,
        lifelineUsed: result.lifelineUsed
    });
};
