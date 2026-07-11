// Test script to run the Minimax solver logic in Node.js and verify correctness.
const WINNING_LINES = [
    [0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15], // Rows
    [0, 4, 8, 12], [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15], // Columns
    [0, 5, 10, 15], [3, 6, 9, 12]                                 // Diagonals
];

const transpositionTable = new Map();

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

function isAdjacent(idx1, idx2) {
    if (idx1 === -1 || idx2 === -1) return false;
    const r1 = Math.floor(idx1 / 4);
    const c1 = idx1 % 4;
    const r2 = Math.floor(idx2 / 4);
    const c2 = idx2 % 4;
    return Math.abs(r1 - r2) <= 1 && Math.abs(c1 - c2) <= 1;
}

function getValidMoves(board, opponentLastMove) {
    const moves = [];
    for (let i = 0; i < 16; i++) {
        if (board[i] === null) {
            if (opponentLastMove === -1 || !isAdjacent(i, opponentLastMove)) {
                moves.push(i);
            }
        }
    }
    return moves;
}

function getGameState(board, opponentLastMove) {
    const winner = checkWin(board);
    if (winner) return { terminal: true, winner };
    const nextMoves = getValidMoves(board, opponentLastMove);
    if (nextMoves.length === 0) return { terminal: true, winner: 'Draw' };
    return { terminal: false, winner: null };
}

function sortMoves(board, moves, player) {
    const opponent = player === 'X' ? 'O' : 'X';
    const weights = moves.map(move => {
        board[move] = player;
        if (checkWin(board) === player) {
            board[move] = null;
            return 1000;
        }
        board[move] = opponent;
        if (checkWin(board) === opponent) {
            board[move] = null;
            return 500;
        }
        board[move] = null;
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

let aiPlayer = 'O';
let opponentPlayer = 'X';

function minimax(board, opponentLastMove, turn, depth, alpha, beta) {
    const stateKey = board.map(x => x === null ? '.' : x).join('') + '|' + opponentLastMove + '|' + turn;
    if (transpositionTable.has(stateKey)) {
        return transpositionTable.get(stateKey);
    }

    const state = getGameState(board, opponentLastMove);
    if (state.terminal) {
        let score = 0;
        if (state.winner === aiPlayer) {
            score = 100 - depth;
        } else if (state.winner === opponentPlayer) {
            score = -100 + depth;
        } else {
            score = 0;
        }
        return { score, move: -1 };
    }

    const isMaximizing = (turn === aiPlayer);
    const validMoves = getValidMoves(board, opponentLastMove);
    sortMoves(board, validMoves, turn);

    let bestScore = isMaximizing ? -Infinity : Infinity;
    let bestMove = -1;

    for (let i = 0; i < validMoves.length; i++) {
        const move = validMoves[i];
        board[move] = turn;
        const nextTurn = (turn === 'X' ? 'O' : 'X');
        const result = minimax(board, move, nextTurn, depth + 1, alpha, beta);
        board[move] = null;

        if (isMaximizing) {
            if (result.score > bestScore) {
                bestScore = result.score;
                bestMove = move;
            }
            alpha = Math.max(alpha, bestScore);
        } else {
            if (result.score < bestScore) {
                bestScore = result.score;
                bestMove = move;
            }
            beta = Math.min(beta, bestScore);
        }
        if (beta <= alpha) break;
    }

    const result = { score: bestScore, move: bestMove };
    transpositionTable.set(stateKey, result);
    return result;
}

// SIMULATE A TEST SCENARIO
// Let's create a board where AI ('O') is about to win if it plays cell 3
// Row 0: ['X', 'O', 'O', null] (indices 0, 1, 2, 3)
// Opponent 'X' just played at 4 (not adjacent to 3)
const board = Array(16).fill(null);
board[0] = 'X';
board[1] = 'O';
board[2] = 'O';
board[4] = 'X'; // Opponent last move

console.log("Initial Board State:", board.map((x, i) => `${i}:${x || '.'}`).join(', '));
const valid = getValidMoves(board, 4);
console.log("Valid moves for O (last move opponent was 4, adjacent cells to 4 are 0,1,5,8,9 which are blocked):", valid);

const result = minimax(board, 4, 'O', 0, -Infinity, Infinity);
console.log("Minimax optimal move for O:", result);
console.log("Was move 3 selected? (Immediate win):", result.move === 3);
console.log("Transposition table size:", transpositionTable.size);
