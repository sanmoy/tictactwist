// 4x4 Tic-Tac-Toe Twist - AI Web Worker
// Hard = perfect play via the shared exact solver (solver-core.js).
// Easy / Medium = depth-limited play (ai-levels.js).
// The page passes its asset version (?v=...) in the worker URL; reuse it so files never mix.

importScripts('solver-core.js' + self.location.search, 'ai-levels.js' + self.location.search);

const solver = TicTacTwistSolver.createSolver();
const TT_LIMIT = 8000000; // entries; clear beyond this to bound memory

self.onmessage = function (e) {
    const { id, board, lastMove, turn, lifelineSpent, level } = e.data;

    if (level && level !== 'hard') {
        const r = TicTacTwistLevels.chooseMove(board, lastMove, turn, lifelineSpent, level);
        self.postMessage({ id, move: r.move, lifelineUsed: r.lifelineUsed });
        return;
    }

    // Empty board: weighted random opening (60% corner), see solver-core.js openingMove.
    if (board.every(cell => cell === null)) {
        self.postMessage({ id, move: TicTacTwistSolver.openingMove(), score: 0, lifelineUsed: false });
        return;
    }

    if (solver.size() > TT_LIMIT) solver.clear();

    const startTime = performance.now();
    const result = solver.bestMove(board, lastMove, turn, lifelineSpent);
    const duration = performance.now() - startTime;
    console.log(`AI thinking took ${duration.toFixed(1)}ms. Value ${result.value}. TT size: ${solver.size()}`);

    self.postMessage({ id, move: result.move, score: result.value, lifelineUsed: result.lifelineUsed });
};
