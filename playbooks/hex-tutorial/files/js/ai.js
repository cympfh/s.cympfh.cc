// Hex AI (3 levels: beginner, intermediate, strong MCTS+RAVE+Bridge-Saving) + Coach & Hint Engine
import {
  EMPTY, RED, BLUE, DIRS,
  opponent, coordLabel
} from './engine.js';

// --- Swap Rule Decision ---
export function openingStrength(size, r, c) {
  const mid = (size - 1) / 2;
  const distCenter = Math.hypot(r - mid, c - mid) / (size * 0.5);
  const acuteDist = Math.min(r + c, (size - 1 - r) + (size - 1 - c));
  let score = 1.0 - distCenter * 0.85;
  if (acuteDist === 0) score -= 0.7;
  else if (acuteDist === 1) score -= 0.3;
  if (r === 0 || r === size - 1) score -= 0.35;
  if (c === 0 || c === size - 1) score -= 0.15;
  return Math.max(0, Math.min(1, score));
}

export function shouldAISwap(board, level = 'intermediate') {
  if (!board.canSwap()) return false;
  const first = board.history[0];
  const s = openingStrength(board.size, first.r, first.c);
  if (level === 'beginner') return s >= 0.78;
  if (level === 'intermediate') return s >= 0.62;
  return s >= 0.55;
}

// --- Fast Immediate Win Check ---
function findImmediateWin(board, player) {
  const empties = board.emptyCells();
  for (let i = 0; i < empties.length; i++) {
    const [r, c] = empties[i];
    board.set(r, c, player);
    const won = board._hasWin(player);
    board.set(r, c, EMPTY);
    if (won) return [r, c];
  }
  return null;
}

// --- Beginner AI ---
function chooseBeginnerMove(board, player) {
  const win = findImmediateWin(board, player);
  if (win) return { r: win[0], c: win[1], swap: false };

  const threatened = board.findThreatenedBridges(player);
  if (threatened.length > 0 && Math.random() < 0.45) {
    const [r, c] = threatened[0].defense;
    return { r, c, swap: false };
  }

  const scores = board.cellImportanceMap();
  const empties = board.emptyCells();
  const scored = empties.map(([r, c]) => ({
    r, c,
    s: scores[r * board.size + c] + (Math.random() - 0.5) * 3.8
  }));
  scored.sort((a, b) => b.s - a.s);
  const pickIdx = Math.min(scored.length - 1, Math.floor(Math.random() * Math.min(4, scored.length)));
  return { r: scored[pickIdx].r, c: scored[pickIdx].c, swap: false };
}

// --- Intermediate AI ---
export function chooseIntermediateMove(board, player) {
  const win = findImmediateWin(board, player);
  if (win) return { r: win[0], c: win[1], swap: false };

  const opp = opponent(player);
  const oppWin = findImmediateWin(board, opp);
  if (oppWin) return { r: oppWin[0], c: oppWin[1], swap: false };

  const threatened = [
    ...board.findThreatenedBridges(player),
    ...board.findEdgeTemplates(player).threatened,
  ];
  if (threatened.length > 0) {
    let bestDef = threatened[0].defense;
    let bestVal = -Infinity;
    for (const t of threatened) {
      const [dr, dc] = t.defense;
      if (!board.isEmpty(dr, dc)) continue;
      board.set(dr, dc, player);
      const prob = board.evaluateRedWinProb();
      const val = player === RED ? prob : (1 - prob);
      board.set(dr, dc, EMPTY);
      if (val > bestVal) {
        bestVal = val;
        bestDef = [dr, dc];
      }
    }
    return { r: bestDef[0], c: bestDef[1], swap: false };
  }

  const n = board.size;
  const imp = board.cellImportanceMap();
  const empties = board.emptyCells();
  empties.sort((a, b) => imp[b[0] * n + b[1]] - imp[a[0] * n + a[1]]);
  const topK = empties.slice(0, Math.min(18, empties.length));

  const beforeBridges = board.findBridges(player).length;
  const beforeEdges = board.findEdgeTemplates(player).connected.length;

  let bestMove = topK[0];
  let bestScore = -Infinity;
  for (let i = 0; i < topK.length; i++) {
    const [r, c] = topK[i];
    board.set(r, c, player);
    const prob = board.evaluateRedWinProb();
    let score = player === RED ? prob : (1 - prob);

    const newBridges = board.findBridges(player).length - beforeBridges;
    const newEdges = board.findEdgeTemplates(player).connected.length - beforeEdges;
    score += newBridges * 0.035 + newEdges * 0.045;

    if (board.history.length < n && ((player === RED && (r === 0 || r === n - 1)) || (player === BLUE && (c === 0 || c === n - 1)))) {
      score -= 0.04;
    }

    board.set(r, c, EMPTY);
    if (score > bestScore) {
      bestScore = score;
      bestMove = [r, c];
    }
  }
  return { r: bestMove[0], c: bestMove[1], swap: false };
}

// --- Strong AI: MCTS with RAVE/AMAF + Bridge-Saving Playouts ---
const CYC = [[-1, 0], [-1, 1], [0, 1], [1, 0], [1, -1], [0, -1]];

function findBridgeSaveInGrid(grid, n, lastR, lastC, mover, defender) {
  for (let i = 0; i < 6; i++) {
    const aR = lastR + CYC[i][0], aC = lastC + CYC[i][1];
    const mR = lastR + CYC[(i + 1) % 6][0], mC = lastC + CYC[(i + 1) % 6][1];
    const bR = lastR + CYC[(i + 2) % 6][0], bC = lastC + CYC[(i + 2) % 6][1];
    if (
      aR >= 0 && aR < n && aC >= 0 && aC < n &&
      bR >= 0 && bR < n && bC >= 0 && bC < n &&
      mR >= 0 && mR < n && mC >= 0 && mC < n &&
      grid[aR * n + aC] === defender &&
      grid[bR * n + bC] === defender &&
      grid[mR * n + mC] === EMPTY
    ) {
      return mR * n + mC;
    }
  }
  if (defender === RED) {
    if (lastR === 0) {
      if (lastC > 0 && grid[n + (lastC - 1)] === RED && grid[lastC - 1] === EMPTY) return lastC - 1;
      if (lastC + 1 < n && grid[n + lastC] === RED && grid[lastC + 1] === EMPTY) return lastC + 1;
    } else if (lastR === n - 1) {
      if (lastC + 1 < n && grid[(n - 2) * n + (lastC + 1)] === RED && grid[(n - 1) * n + (lastC + 1)] === EMPTY) return (n - 1) * n + (lastC + 1);
      if (lastC > 0 && grid[(n - 2) * n + lastC] === RED && grid[(n - 1) * n + (lastC - 1)] === EMPTY) return (n - 1) * n + (lastC - 1);
    }
  } else {
    if (lastC === 0) {
      if (lastR > 0 && grid[(lastR - 1) * n + 1] === BLUE && grid[(lastR - 1) * n] === EMPTY) return (lastR - 1) * n;
      if (lastR + 1 < n && grid[lastR * n + 1] === BLUE && grid[(lastR + 1) * n] === EMPTY) return (lastR + 1) * n;
    } else if (lastC === n - 1) {
      if (lastR + 1 < n && grid[(lastR + 1) * n + (n - 2)] === BLUE && grid[(lastR + 1) * n + (n - 1)] === EMPTY) return (lastR + 1) * n + (n - 1);
      if (lastR > 0 && grid[lastR * n + (n - 2)] === BLUE && grid[(lastR - 1) * n + (n - 1)] === EMPTY) return (lastR - 1) * n + (n - 1);
    }
  }
  return -1;
}

function fastRedWon(grid, n) {
  const N = n * n;
  const visited = new Uint8Array(N);
  const stack = [];
  for (let c = 0; c < n; c++) {
    if (grid[c] === RED) {
      visited[c] = 1;
      stack.push(c);
    }
  }
  while (stack.length > 0) {
    const cur = stack.pop();
    const r = (cur / n) | 0;
    if (r === n - 1) return true;
    const c = cur % n;
    for (let d = 0; d < 6; d++) {
      const nr = r + DIRS[d][0];
      const nc = c + DIRS[d][1];
      if (nr >= 0 && nr < n && nc >= 0 && nc < n) {
        const nid = nr * n + nc;
        if (!visited[nid] && grid[nid] === RED) {
          visited[nid] = 1;
          stack.push(nid);
        }
      }
    }
  }
  return false;
}

class MCTSNode {
  constructor(move, parent, playerJustMoved, untriedMoves) {
    this.move = move;
    this.parent = parent;
    this.playerJustMoved = playerJustMoved;
    this.children = [];
    this.untriedMoves = untriedMoves;
    this.visits = 0;
    this.wins = 0;
    this.amafVisits = 0;
    this.amafWins = 0;
  }
}

export async function chooseStrongMove(board, player, options = {}) {
  return runStrongSearch(board, player, options);
}

async function runStrongSearch(board, player, options = {}) {
  const win = findImmediateWin(board, player);
  if (win) return { r: win[0], c: win[1], swap: false };

  const opp = opponent(player);
  const oppWin = findImmediateWin(board, opp);
  if (oppWin) return { r: oppWin[0], c: oppWin[1], swap: false };

  const n = board.size;
  const N = n * n;
  const timeBudgetMs = options.timeBudgetMs ?? (n <= 7 ? 600 : n <= 9 ? 800 : 950);
  const maxIters = options.maxIters ?? (n <= 7 ? 2400 : n <= 9 ? 1600 : 1000);
  const yieldAsync = options.yieldAsync ?? (typeof window !== 'undefined');

  const imp = board.cellImportanceMap();
  const rootMoves = [];
  for (let i = 0; i < N; i++) {
    if (board.grid[i] === EMPTY) rootMoves.push(i);
  }
  if (rootMoves.length === 1) {
    const m = rootMoves[0];
    return { r: (m / n) | 0, c: m % n, swap: false };
  }
  rootMoves.sort((a, b) => imp[a] - imp[b]);

  const root = new MCTSNode(-1, null, opp, rootMoves);
  const startTime = Date.now();
  const simGrid = new Uint8Array(N);
  const emptyList = new Int16Array(N);
  const playedByRed = new Uint8Array(N);
  const playedByBlue = new Uint8Array(N);

  const RAVE_K = 250;
  let iters = 0;

  while (iters < maxIters && (Date.now() - startTime) < timeBudgetMs) {
    const batchEnd = Math.min(maxIters, iters + 40);
    for (; iters < batchEnd; iters++) {
      simGrid.set(board.grid);
      playedByRed.fill(0);
      playedByBlue.fill(0);

      let node = root;
      let curPlayer = player;
      let lastMove = -1;

      // 1. Selection (UCT + RAVE)
      while (node.untriedMoves.length === 0 && node.children.length > 0) {
        let bestChild = node.children[0];
        let bestScore = -Infinity;
        const logN = Math.log(node.visits + 1);
        for (let i = 0; i < node.children.length; i++) {
          const ch = node.children[i];
          const q = ch.visits > 0 ? ch.wins / ch.visits : 0.5;
          const amafQ = ch.amafVisits > 0 ? ch.amafWins / ch.amafVisits : 0.5;
          const beta = Math.sqrt(RAVE_K / (3 * node.visits + RAVE_K));
          const val = (1 - beta) * q + beta * amafQ + 0.45 * Math.sqrt(logN / (ch.visits + 1));
          if (val > bestScore) {
            bestScore = val;
            bestChild = ch;
          }
        }
        node = bestChild;
        simGrid[node.move] = curPlayer;
        if (curPlayer === RED) playedByRed[node.move] = 1;
        else playedByBlue[node.move] = 1;
        lastMove = node.move;
        curPlayer = opponent(curPlayer);
      }

      // 2. Expansion
      if (node.untriedMoves.length > 0) {
        const move = node.untriedMoves.pop();
        simGrid[move] = curPlayer;
        if (curPlayer === RED) playedByRed[move] = 1;
        else playedByBlue[move] = 1;
        lastMove = move;

        const nextUntried = [];
        for (let i = 0; i < N; i++) {
          if (simGrid[i] === EMPTY) nextUntried.push(i);
        }
        for (let i = nextUntried.length - 1; i > 0; i--) {
          const j = (Math.random() * (i + 1)) | 0;
          const tmp = nextUntried[i];
          nextUntried[i] = nextUntried[j];
          nextUntried[j] = tmp;
        }
        const child = new MCTSNode(move, node, curPlayer, nextUntried);
        node.children.push(child);
        node = child;
        curPlayer = opponent(curPlayer);
      }

      // 3. Playout with Bridge-Saving Policy
      let emptyCount = 0;
      for (let i = 0; i < N; i++) {
        if (simGrid[i] === EMPTY) emptyList[emptyCount++] = i;
      }

      while (emptyCount > 0) {
        let chosenIdx = -1;
        if (lastMove !== -1) {
          const saveCell = findBridgeSaveInGrid(
            simGrid, n, (lastMove / n) | 0, lastMove % n, opponent(curPlayer), curPlayer
          );
          if (saveCell !== -1) {
            for (let k = 0; k < emptyCount; k++) {
              if (emptyList[k] === saveCell) {
                chosenIdx = k;
                break;
              }
            }
          }
        }
        if (chosenIdx === -1) {
          chosenIdx = (Math.random() * emptyCount) | 0;
        }
        const mv = emptyList[chosenIdx];
        emptyList[chosenIdx] = emptyList[--emptyCount];
        simGrid[mv] = curPlayer;
        if (curPlayer === RED) playedByRed[mv] = 1;
        else playedByBlue[mv] = 1;
        lastMove = mv;
        curPlayer = opponent(curPlayer);
      }

      // 4. Evaluate full board
      const winner = fastRedWon(simGrid, n) ? RED : BLUE;

      // 5. Backpropagation + AMAF
      let cur = node;
      while (cur !== null) {
        cur.visits++;
        if (cur.playerJustMoved === winner) cur.wins++;
        if (cur.parent !== null) {
          const p = cur.parent;
          const childPlayer = cur.playerJustMoved;
          const childMoves = childPlayer === RED ? playedByRed : playedByBlue;
          for (let i = 0; i < p.children.length; i++) {
            const sib = p.children[i];
            if (childMoves[sib.move]) {
              sib.amafVisits++;
              if (childPlayer === winner) sib.amafWins++;
            }
          }
        }
        cur = cur.parent;
      }
    }
    if (yieldAsync) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }

  let bestChild = root.children[0];
  for (let i = 1; i < root.children.length; i++) {
    if (root.children[i].visits > bestChild.visits) {
      bestChild = root.children[i];
    }
  }
  const m = bestChild.move;
  const stats = root.children.map(ch => ({
    r: (ch.move / n) | 0,
    c: ch.move % n,
    visits: ch.visits,
    winRate: ch.visits > 0 ? ch.wins / ch.visits : 0.5,
  }));
  return { r: (m / n) | 0, c: m % n, swap: false, visits: bestChild.visits, totalIters: iters, stats };
}

export async function chooseAIMove(board, level = 'intermediate', allowSwap = true, options = {}) {
  if (allowSwap && board.canSwap() && shouldAISwap(board, level)) {
    return { swap: true };
  }
  const player = board.turn;
  if (level === 'beginner') return chooseBeginnerMove(board, player);
  if (level === 'intermediate') return chooseIntermediateMove(board, player);
  return chooseStrongMove(board, player, options);
}

// --- Real-time Coach & Hint Engine (MCTS + RAVE) ---

// Search budget for the coach: stronger than the opponent AI.
export function coachBudget(level, size) {
  const scale = size <= 7 ? 1 : size <= 9 ? 1.1 : 1.2;
  if (level === 'strong') return { timeBudgetMs: Math.round(750 * scale), maxIters: 200000 };
  return { timeBudgetMs: Math.round(400 * scale), maxIters: 200000 };
}

function boardKey(board, player) {
  return board.size + '|' + player + '|' + board.turn + '|' + board.grid.join('');
}

// Latest coach recommendation, keyed by board state, so feedback never contradicts the hint.
let lastCoachHint = null;

function rememberHint(board, player, hint) {
  lastCoachHint = { key: boardKey(board, player), r: hint.r, c: hint.c };
}

function cachedHintFor(board, player) {
  if (lastCoachHint && lastCoachHint.key === boardKey(board, player)) return lastCoachHint;
  return null;
}

function statFor(stats, r, c) {
  return stats.find(s => s.r === r && s.c === c) || null;
}

function describeMove(board, player, r, c, stats, best, threats) {
  const label = coordLabel(r, c);
  const threat = threats.find(t => t.defense[0] === r && t.defense[1] === c);
  if (threat) {
    return { reason: 'ブリッジに割り込まれています！もう片方の ' + label + ' を埋めれば確実につながります。', tag: 'bridge-save' };
  }
  const beforeB = board.findBridges(player).length;
  const beforeE = board.findEdgeTemplates(player).connected.length;
  const test = board.clone();
  test.play(r, c, player);
  const newB = test.findBridges(player).length - beforeB;
  const newE = test.findEdgeTemplates(player).connected.length - beforeE;
  const opp = opponent(player);
  const oppThreat = test.findImmediateWin ? null : null;
  let reason;
  if (newE > 0) {
    reason = label + ' に打つと端との確定連絡（エッジテンプレート）が完成します。';
  } else if (newB > 0) {
    reason = label + ' で新しい2-bridge（仮想連絡）を組んで、相手の切断を防ぎつつ前進できます。';
  } else {
    reason = label + ' が、コーチの読み（モンテカルロ探索）で最も勝率の高い一手です。';
  }
  if (threats.length > 0) {
    reason += '（ブリッジの修復より、こちらを優先した方が勝ちやすくなります）';
  }
  void best; void oppThreat; void opp; void stats;
  return { reason, tag: 'positional' };
}

// Synchronous fallback kept for compatibility (uses the intermediate heuristic).
export function getHint(board, player = board.turn) {
  if (board.winner !== EMPTY) return null;
  const win = findImmediateWin(board, player);
  if (win) {
    return { r: win[0], c: win[1], reason: coordLabel(win[0], win[1]) + ' に打つと今すぐ両端がつながって勝利です！', tag: 'win' };
  }
  const opp = opponent(player);
  const oppWin = findImmediateWin(board, opp);
  if (oppWin) {
    return { r: oppWin[0], c: oppWin[1], reason: '相手が次に ' + coordLabel(oppWin[0], oppWin[1]) + ' で勝ちます。ここは絶対の受けです！', tag: 'urgent' };
  }
  const threats = board.findRelevantThreats(player);
  if (threats.length > 0) {
    const t = threats[0];
    return { r: t.defense[0], c: t.defense[1], reason: 'ブリッジに割り込まれています！もう片方の ' + coordLabel(t.defense[0], t.defense[1]) + ' を埋めれば確実につながります。', tag: 'bridge-save' };
  }
  const mv = chooseIntermediateMove(board, player);
  return { r: mv.r, c: mv.c, reason: coordLabel(mv.r, mv.c) + ' が有力な一手です。', tag: 'positional' };
}

function findImmediateWins(board, player) {
  const res = [];
  for (const [r, c] of board.emptyCells()) {
    board.set(r, c, player);
    const won = board._hasWin(player);
    board.set(r, c, EMPTY);
    if (won) res.push([r, c]);
  }
  return res;
}

// Opponent winning cells after 'player' plays (r, c). Empty => safe for now.
function oppWinsAfter(board, player, r, c) {
  const opp = opponent(player);
  board.set(r, c, player);
  const wins = board._hasWin(player) ? [] : findImmediateWins(board, opp);
  board.set(r, c, EMPTY);
  return wins;
}

// Swap advice for the coach. Returns null when swap is not available.
export function coachSwapAdvice(board, player, allowSwap) {
  if (!allowSwap || !board.canSwap() || player !== BLUE) return null;
  const first = board.history[0];
  const s = openingStrength(board.size, first.r, first.c);
  const label = coordLabel(first.r, first.c);
  if (s >= 0.55) {
    return { swap: true, recommended: true, strength: s, reason: '相手の初手 ' + label + ' は強い位置です。スワップして、この石を自分（青）のものにするのがおすすめです。' };
  }
  return { swap: true, recommended: false, strength: s, reason: '相手の初手 ' + label + ' はあまり強くありません。スワップせずに、中央付近へ打つのがおすすめです。' };
}

// Strong coach hint: immediate win / block checks first, then MCTS+RAVE.
export async function getHintAsync(board, player = board.turn, options = {}) {
  if (board.winner !== EMPTY) return null;
  const cached = cachedHintFor(board, player);
  const level = options.opponentLevel || 'intermediate';

  const win = findImmediateWin(board, player);
  if (win) {
    const h = { r: win[0], c: win[1], reason: coordLabel(win[0], win[1]) + ' に打つと今すぐ両端がつながって勝利です！', tag: 'win' };
    rememberHint(board, player, h);
    return h;
  }
  const opp = opponent(player);
  const oppWin = findImmediateWin(board, opp);
  if (oppWin) {
    const h = { r: oppWin[0], c: oppWin[1], reason: '相手が次に ' + coordLabel(oppWin[0], oppWin[1]) + ' で勝ちます。ここは絶対の受けです！', tag: 'urgent' };
    rememberHint(board, player, h);
    return h;
  }

  // Swap rule: when the coach's side (Blue) may swap, advise on it first.
  const swapAdvice = coachSwapAdvice(board, player, !!options.allowSwap);
  if (swapAdvice && swapAdvice.recommended) {
    return { swap: true, recommended: true, r: null, c: null, reason: swapAdvice.reason, tag: 'swap' };
  }

  const budget = { ...coachBudget(level, board.size), ...(options.budget || {}) };
  if (options.yieldAsync !== undefined) budget.yieldAsync = options.yieldAsync;
  const search = await runStrongSearch(board, player, budget);
  const stats = search.stats || [];
  const best = statFor(stats, search.r, search.c);
  const threats = board.findRelevantThreats(player);

  let pick = { r: search.r, c: search.c };
  // If a relevant bridge defense is within a tiny margin of the best move, prefer it (teaching value, no real loss).
  if (best && threats.length > 0 && !threats.some(t => t.defense[0] === pick.r && t.defense[1] === pick.c)) {
    let cand = null;
    for (const t of threats) {
      const s = statFor(stats, t.defense[0], t.defense[1]);
      if (s && best.winRate - s.winRate <= 0.02 && (!cand || s.winRate > cand.winRate)) cand = s;
    }
    if (cand) pick = { r: cand.r, c: cand.c };
  }
  void cached;
  // Safety filter: if the chosen move lets the opponent win on the next move,
  // switch to the best-evaluated move that does not (when one exists).
  let safetyNote = '';
  const oppWinsNow = oppWinsAfter(board, player, pick.r, pick.c);
  if (oppWinsNow.length > 0) {
    const ranked = [...stats].sort((a, b) => b.visits - a.visits);
    const safe = ranked.find(s => oppWinsAfter(board, player, s.r, s.c).length === 0);
    if (safe) {
      safetyNote = 'この手を逃すと、相手に次の手で勝ち筋を作られてしまいます。';
      pick = { r: safe.r, c: safe.c };
    }
  }
  const desc = describeMove(board, player, pick.r, pick.c, stats, best, threats);
  if (safetyNote) desc.reason = safetyNote + desc.reason;
  if (swapAdvice && !swapAdvice.recommended) desc.reason = swapAdvice.reason + ' ' + desc.reason;
  const h = { r: pick.r, c: pick.c, reason: desc.reason, tag: desc.tag, stats };
  rememberHint(board, player, h);
  return h;
}

export async function analyzePlayerMoveAsync(boardBefore, r, c, player, options = {}) {
  const n = boardBefore.size;
  const level = options.opponentLevel || 'intermediate';
  const hint = cachedHintFor(boardBefore, player);
  const playedHint = !!hint && hint.r === r && hint.c === c;

  const threats = boardBefore.findRelevantThreats(player);
  const bridgesBefore = boardBefore.findBridges(player).length;
  const edgesBefore = boardBefore.findEdgeTemplates(player).connected.length;

  const boardAfter = boardBefore.clone();
  boardAfter.play(r, c, player);
  const probAfter = boardAfter.evaluateRedWinProb();
  const myAfter = player === RED ? probAfter : 1 - probAfter;
  const probBefore = boardBefore.evaluateRedWinProb();
  const myBefore = player === RED ? probBefore : 1 - probBefore;

  const bridgesAfter = boardAfter.findBridges(player).length;
  const edgesAfter = boardAfter.findEdgeTemplates(player).connected.length;
  const defended = threats.some(t => t.defense[0] === r && t.defense[1] === c);

  let best = { r, c };
  let loss = 0;
  let stats = [];
  if (boardAfter.winner !== player) {
    const budget = { ...coachBudget(level, n), ...(options.budget || {}) };
    if (options.yieldAsync !== undefined) budget.yieldAsync = options.yieldAsync;
    // Analysis budget can be a bit smaller than the hint budget to keep the UI snappy.
    if (!options.budget) budget.timeBudgetMs = Math.round(budget.timeBudgetMs * 0.8);
    const search = await runStrongSearch(boardBefore, player, budget);
    stats = search.stats || [];
    best = { r: search.r, c: search.c };
    if (hint && boardBefore.isEmpty(hint.r, hint.c)) {
      // Use the coach's own recommendation as the reference when it exists.
      best = { r: hint.r, c: hint.c };
    }
    const sBest = statFor(stats, best.r, best.c);
    const sPlayed = statFor(stats, r, c);
    if (sBest && sPlayed) loss = Math.max(0, sBest.winRate - sPlayed.winRate);
    else if (sBest && !sPlayed) loss = 0;
  }

  const defenseBest = threats.some(t => t.defense[0] === best.r && t.defense[1] === best.c);
  const missedDefense = threats.length > 0 && !defended && defenseBest && loss >= 0.05 && boardAfter.winner !== player;

  let grade = 'good';
  let message = '';

  if (boardAfter.winner === player) {
    grade = 'brilliant';
    message = '🎉 ' + coordLabel(r, c) + ' で見事につながりました！勝利です！';
  } else if (playedHint) {
    grade = defended ? 'brilliant' : 'good';
    message = '💡 ' + coordLabel(r, c) + ' はコーチのおすすめどおりの一手です！';
  } else if (loss < 0.03) {
    if (defended) {
      grade = 'brilliant';
      message = '✨ ナイス防衛！' + coordLabel(r, c) + ' でブリッジをしっかりつなぎ止めました。';
    } else if (edgesAfter > edgesBefore) {
      grade = 'brilliant';
      message = '🏁 ' + coordLabel(r, c) + ' で端との確定連絡（エッジテンプレート）が完成しました！';
    } else if (bridgesAfter > bridgesBefore) {
      grade = 'good';
      message = '🔗 ' + coordLabel(r, c) + ' でブリッジを形成！直接つなぐより広く効率的です。';
    } else {
      grade = 'good';
      message = '👍 ' + coordLabel(r, c) + ' は良い一手です（コーチの最善手とほぼ同じ評価）。';
    }
  } else if (missedDefense) {
    const def = threats.find(t => t.defense[0] === best.r && t.defense[1] === best.c).defense;
    grade = loss >= 0.12 ? 'blunder' : 'inaccuracy';
    message = '⚠️ ブリッジ防衛を見落としました！' + coordLabel(def[0], def[1]) + ' を埋めないと切断されてしまいます。';
  } else if (loss >= 0.12) {
    grade = 'blunder';
    message = '💦 少しもったいない手です。' + coordLabel(best.r, best.c) + ' の方が勝ちやすくなる手でした。';
  } else if (
    boardBefore.history.length < n &&
    ((player === RED && (r === 0 || r === n - 1)) || (player === BLUE && (c === 0 || c === n - 1)))
  ) {
    grade = 'inaccuracy';
    message = '💡 序盤に1段目（' + coordLabel(r, c) + '）へ打つと相手に押し込まれがちです。2段目からブリッジでつなぐのが定石です。';
  } else {
    grade = 'inaccuracy';
    message = '🤔 悪くはありませんが、' + coordLabel(best.r, best.c) + ' の方がさらに有力でした。';
  }

  return {
    grade,
    message,
    myBefore,
    myAfter,
    redProbAfter: probAfter,
    loss,
    bestMove: best,
    playedHint,
  };
}

// Legacy synchronous analysis (kept so existing callers keep working).
export function analyzePlayerMove(boardBefore, r, c, player) {
  const probBefore = boardBefore.evaluateRedWinProb();
  const myBefore = player === RED ? probBefore : 1 - probBefore;
  const boardAfter = boardBefore.clone();
  boardAfter.play(r, c, player);
  const probAfter = boardAfter.evaluateRedWinProb();
  const myAfter = player === RED ? probAfter : 1 - probAfter;
  const threats = boardBefore.findRelevantThreats(player);
  const defended = threats.some(t => t.defense[0] === r && t.defense[1] === c);
  const hint = cachedHintFor(boardBefore, player);
  let grade = 'good';
  let message = '👍 ' + coordLabel(r, c) + ' は堅実な一手です。';
  let best = { r, c };
  if (boardAfter.winner === player) {
    grade = 'brilliant';
    message = '🎉 ' + coordLabel(r, c) + ' で見事につながりました！勝利です！';
  } else if (hint && hint.r === r && hint.c === c) {
    message = '💡 ' + coordLabel(r, c) + ' はコーチのおすすめどおりの一手です！';
  } else if (threats.length > 0 && !defended) {
    best = { r: threats[0].defense[0], c: threats[0].defense[1] };
    grade = 'blunder';
    message = '⚠️ ブリッジ防衛を見落としました！' + coordLabel(best.r, best.c) + ' を埋めないと切断されてしまいます。';
  } else if (defended) {
    grade = 'brilliant';
    message = '✨ ナイス防衛！' + coordLabel(r, c) + ' でブリッジをしっかりつなぎ止めました。';
  }
  return { grade, message, myBefore, myAfter, redProbAfter: probAfter, loss: 0, bestMove: best };
}

// --- Helpers exported for the oni-grade coach (worker-based search lives in app.js) ---
export function coachCachedHint(board, player) {
  return cachedHintFor(board, player);
}
export function coachRememberHint(board, player, hint) {
  rememberHint(board, player, hint);
}
export function coachDescribeMove(board, player, r, c) {
  return describeMove(board, player, r, c, [], null, board.findRelevantThreats(player));
}
export function coachImmediateWin(board, player) {
  return findImmediateWin(board, player);
}
