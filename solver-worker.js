// 4x4 Tic-Tac-Toe Twist - AI Solver Web Worker
// Perfect play via the shared exact solver in solver-core.js.

importScripts('solver-core.js');

const solver = TicTacTwistSolver.createSolver();
const TT_LIMIT = 8000000; // entries; clear beyond this to bound memory

self.onmessage = function (e) {
    const { board, lastMove, turn, lifelineSpent } = e.data;

    // Empty board: weighted random opening (60% corner), see solver-core.js openingMove.
    if (board.every(cell => cell === null)) {
        self.postMessage({ move: TicTacTwistSolver.openingMove(), score: 0, lifelineUsed: false });
        return;
    }

    if (solver.size() > TT_LIMIT) solver.clear();

    const startTime = performance.now();
    const result = solver.bestMove(board, lastMove, turn, lifelineSpent);
    const duration = performance.now() - startTime;
    console.log(`AI thinking took ${duration.toFixed(1)}ms. Value ${result.value}. TT size: ${solver.size()}`);

    self.postMessage({ move: result.move, score: result.value, lifelineUsed: result.lifelineUsed });
};
