// Enumerate every reachable position (with lifeline) and classify endings: win / full-board draw / stalemate.
// Usage (from repo root): node --max-old-space-size=8000 tools/count-endings.js   (~45 s)
const S = require(require('path').resolve(process.argv[2] || 'solver-core.js'));
const { WINNING_LINES, getValidMoves } = S;
const win = b => WINNING_LINES.some(l => b[l[0]] && l.every(i => b[i] === b[l[0]]));
const seen = new Uint8Array(Math.ceil(43046721*34/8)); let nSeen = 0;
const P3 = Array.from({length:16},(_,i)=>3**i); let code = 0;
const counts = { win: 0, fullDraw: 0, stalemate: 0 };
const examples = {};
const board = Array(16).fill(null), path = [];
function dfs(last, turn, spent) {
  const key = (code * 17 + (last + 1)) * 2 + (spent ? 1 : 0);
  const byte = Math.floor(key / 8), bit = 1 << (key % 8);
  if (seen[byte] & bit) return; seen[byte] |= bit; nSeen++;
  const moves = getValidMoves(board, last, turn, spent);
  if (moves.length === 0) {
    const kind = board.every(c => c) ? 'fullDraw' : 'stalemate';
    counts[kind]++; if (!examples[kind]) examples[kind] = path.slice();
    return;
  }
  for (const m of moves) {
    const useLL = turn === 'O' && last !== -1 && Math.abs((m>>2)-(last>>2))<=1 && Math.abs((m&3)-(last&3))<=1;
    board[m] = turn; path.push(m); code += P3[m] * (turn === 'X' ? 1 : 2);
    if (win(board)) { counts.win++; }
    else dfs(m, turn === 'X' ? 'O' : 'X', spent || useLL);
    board[m] = null; path.pop(); code -= P3[m] * (turn === 'X' ? 1 : 2);
  }
}
dfs(-1, 'X', false);
console.log('positions', nSeen, counts);
console.log('examples (cell indexes 0-15):', JSON.stringify(examples));
