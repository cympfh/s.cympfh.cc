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
  return { r: (m / n) | 0, c: m % n, swap: false, visits: bestChild.visits, totalIters: iters };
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

// --- Real-time Coach & Hint Engine ---
export function getHint(board, player = board.turn) {
  if (board.winner !== EMPTY) return null;

  const win = findImmediateWin(board, player);
  if (win) {
    return {
      r: win[0], c: win[1],
      reason: coordLabel(win[0], win[1]) + ' に打つと今すぐ両端がつながって勝利です！',
      tag: 'win'
    };
  }

  const opp = opponent(player);
  const oppWin = findImmediateWin(board, opp);
  if (oppWin) {
    return {
      r: oppWin[0], c: oppWin[1],
      reason: '相手が次に ' + coordLabel(oppWin[0], oppWin[1]) + ' で勝ちます。ここは絶対の受けです！',
      tag: 'urgent'
    };
  }

  const threatened = [
    ...board.findThreatenedBridges(player),
    ...board.findEdgeTemplates(player).threatened,
  ];
  if (threatened.length > 0) {
    const t = threatened[0];
    return {
      r: t.defense[0], c: t.defense[1],
      reason: 'ブリッジに割り込まれています！もう片方の ' + coordLabel(t.defense[0], t.defense[1]) + ' を埋めれば100%つながります。',
      tag: 'bridge-save'
    };
  }

  const mv = chooseIntermediateMove(board, player);
  const beforeB = board.findBridges(player).length;
  const beforeE = board.findEdgeTemplates(player).connected.length;
  const test = board.clone();
  test.play(mv.r, mv.c, player);
  const newB = test.findBridges(player).length - beforeB;
  const newE = test.findEdgeTemplates(player).connected.length - beforeE;

  let reason;
  if (newE > 0) {
    reason = coordLabel(mv.r, mv.c) + ' に打つと端との確定連絡（エッジテンプレート）が完成します。';
  } else if (newB > 0) {
    reason = coordLabel(mv.r, mv.c) + ' で新しい2-bridge（仮想連絡）を組んで、相手の切断を防ぎつつ前進できます。';
  } else {
    reason = coordLabel(mv.r, mv.c) + ' が双方の最短経路が交差する急所（要点）です。';
  }
  return { r: mv.r, c: mv.c, reason, tag: 'positional' };
}

export function analyzePlayerMove(boardBefore, r, c, player) {
  const n = boardBefore.size;
  const probBefore = boardBefore.evaluateRedWinProb();
  const myBefore = player === RED ? probBefore : 1 - probBefore;

  const threatenedBefore = [
    ...boardBefore.findThreatenedBridges(player),
    ...boardBefore.findEdgeTemplates(player).threatened,
  ];
  const bridgesBefore = boardBefore.findBridges(player).length;
  const edgesBefore = boardBefore.findEdgeTemplates(player).connected.length;

  const boardAfter = boardBefore.clone();
  boardAfter.play(r, c, player);

  const probAfter = boardAfter.evaluateRedWinProb();
  const myAfter = player === RED ? probAfter : 1 - probAfter;

  const best = chooseIntermediateMove(boardBefore, player);
  const boardBest = boardBefore.clone();
  boardBest.play(best.r, best.c, player);
  const probBest = boardBest.evaluateRedWinProb();
  const myBest = player === RED ? probBest : 1 - probBest;

  const loss = Math.max(0, myBest - myAfter);
  const bridgesAfter = boardAfter.findBridges(player).length;
  const edgesAfter = boardAfter.findEdgeTemplates(player).connected.length;

  const defended = threatenedBefore.some(t => t.defense[0] === r && t.defense[1] === c);
  const missedDefense = threatenedBefore.length > 0 && !defended && boardAfter.winner !== player;

  let grade = 'good';
  let message = '';

  if (boardAfter.winner === player) {
    grade = 'brilliant';
    message = '🎉 ' + coordLabel(r, c) + ' で見事につながりました！勝利です！';
  } else if (missedDefense) {
    const def = threatenedBefore[0].defense;
    grade = 'blunder';
    message = '⚠️ ブリッジ防衛を見落としました！' + coordLabel(def[0], def[1]) + ' を埋めないと切断されてしまいます。';
  } else if (defended) {
    grade = 'brilliant';
    message = '✨ ナイス防衛！' + coordLabel(r, c) + ' でブリッジをしっかりつなぎ止めました。';
  } else if (loss >= 0.14) {
    grade = 'blunder';
    message = '💦 少しもったいない手です。' + coordLabel(best.r, best.c) + ' の方が中央・連絡の急所でした。';
  } else if (edgesAfter > edgesBefore) {
    grade = 'brilliant';
    message = '🏁 ' + coordLabel(r, c) + ' で端との確定連絡（エッジテンプレート）が完成しました！';
  } else if (bridgesAfter > bridgesBefore) {
    grade = 'good';
    message = '🔗 ' + coordLabel(r, c) + ' でブリッジを形成！直接つなぐより広く効率的です。';
  } else if (
    boardBefore.history.length < n &&
    ((player === RED && (r === 0 || r === n - 1)) || (player === BLUE && (c === 0 || c === n - 1)))
  ) {
    grade = 'inaccuracy';
    message = '💡 序盤に1段目（' + coordLabel(r, c) + '）へ打つと相手に押し込まれがちです。2段目からブリッジでつなぐのが定石です。';
  } else if (loss >= 0.07) {
    grade = 'inaccuracy';
    message = '🤔 悪くはありませんが、' + coordLabel(best.r, best.c) + ' の方がさらに有力でした。';
  } else {
    grade = 'good';
    message = '👍 ' + coordLabel(r, c) + ' は堅実な一手です。';
  }

  return {
    grade,
    message,
    myBefore,
    myAfter,
    redProbAfter: probAfter,
    loss,
    bestMove: best,
  };
}