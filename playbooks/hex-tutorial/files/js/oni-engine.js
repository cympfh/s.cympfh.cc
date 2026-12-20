// High-performance Hex MCTS engine for the 「鬼」(oni) level and the oni-grade coach.
// Flat typed-array buffers, precomputed neighbor tables, iterative Union-Find with path halving.
// MCTS + RAVE(AMAF), bridge-preserving playouts, dead-cell pruning, 1-move-loss safety check.

export const EMPTY = 0;
export const RED = 1;
export const BLUE = 2;

// Ring order (circular around the cell) for contiguous-pattern checks.
const RING = [[-1, 0], [-1, 1], [0, 1], [1, 0], [1, -1], [0, -1]];

const tableCache = new Map();

export function getTables(n) {
  if (tableCache.has(n)) return tableCache.get(n);
  const N = n * n;
  const nbr = new Int32Array(N * 6).fill(-1);  // board neighbors, -1 padded
  const ring = new Int32Array(N * 6);          // ring-ordered; off-board = -(edgeCode + 2)
  // edge codes: 0 top (RED), 1 bottom (RED), 2 left (BLUE), 3 right (BLUE), 4 outside corner
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const id = r * n + c;
      let k = 0;
      for (let d = 0; d < 6; d++) {
        const nr = r + RING[d][0], nc = c + RING[d][1];
        if (nr >= 0 && nr < n && nc >= 0 && nc < n) {
          ring[id * 6 + d] = nr * n + nc;
          nbr[id * 6 + k++] = nr * n + nc;
        } else {
          const outR = nr < 0 || nr >= n;
          const outC = nc < 0 || nc >= n;
          let code;
          if (outR && outC) code = 4;
          else if (nr < 0) code = 0;
          else if (nr >= n) code = 1;
          else if (nc < 0) code = 2;
          else code = 3;
          ring[id * 6 + d] = -(code + 2);
        }
      }
    }
  }
  const t = { n, N, nbr, ring };
  tableCache.set(n, t);
  return t;
}

export class FastUF {
  constructor(n) {
    this.n = n;
    this.N = n * n;
    this.parent = new Int32Array(this.N + 4);
    this.tables = getTables(n);
    this.reset();
  }
  reset() {
    const p = this.parent;
    for (let i = 0; i < p.length; i++) p[i] = i;
  }
  find(x) {
    const p = this.parent;
    while (p[x] !== x) {
      p[x] = p[p[x]];
      x = p[x];
    }
    return x;
  }
  union(a, b) {
    const ra = this.find(a), rb = this.find(b);
    if (ra !== rb) this.parent[ra] = rb;
  }
  place(grid, id, player) {
    const n = this.n, N = this.N;
    const r = (id / n) | 0, c = id - r * n;
    if (player === RED) {
      if (r === 0) this.union(id, N);
      if (r === n - 1) this.union(id, N + 1);
    } else {
      if (c === 0) this.union(id, N + 2);
      if (c === n - 1) this.union(id, N + 3);
    }
    const nbr = this.tables.nbr;
    const base = id * 6;
    for (let k = 0; k < 6; k++) {
      const nb = nbr[base + k];
      if (nb < 0) break;
      if (grid[nb] === player) this.union(id, nb);
    }
  }
  won(player) {
    const N = this.N;
    if (player === RED) return this.find(N) === this.find(N + 1);
    return this.find(N + 2) === this.find(N + 3);
  }
  buildFrom(grid) {
    this.reset();
    for (let i = 0; i < this.N; i++) {
      if (grid[i] !== EMPTY) this.place(grid, i, grid[i]);
    }
    if (this.won(RED)) return RED;
    if (this.won(BLUE)) return BLUE;
    return EMPTY;
  }
}

export function fastWinner(grid, n) {
  return new FastUF(n).buildFrom(grid);
}

// ---------- Bridge carrier table ----------
// For each carrier cell x and defender color: entries (other carrier y, anchor a, anchor b).
// If the opponent plays into x and both anchors belong to the defender (virtual edges count), answer at y.
const bridgeCache = new Map();
export function getBridgeTable(n) {
  if (bridgeCache.has(n)) return bridgeCache.get(n);
  const N = n * n;
  const MAXR = 8;
  const resp = new Int32Array(N * 2 * MAXR).fill(-1);
  const anchorA = new Int32Array(N * 2 * MAXR).fill(-1);
  const anchorB = new Int32Array(N * 2 * MAXR).fill(-1);
  const cnt = new Uint8Array(N * 2);
  const TOP = N, BOTTOM = N + 1, LEFT = N + 2, RIGHT = N + 3;
  const add = (x, defender, y, a, b) => {
    if (x < 0 || y < 0 || a < 0) return;
    const key = x * 2 + (defender - 1);
    const slot = key * MAXR;
    for (let k = 0; k < cnt[key]; k++) {
      if (resp[slot + k] === y && anchorA[slot + k] === a && anchorB[slot + k] === b) return;
    }
    const k = cnt[key];
    if (k < MAXR) { resp[slot + k] = y; anchorA[slot + k] = a; anchorB[slot + k] = b; cnt[key]++; }
  };
  const idx = (r, c) => (r >= 0 && r < n && c >= 0 && c < n) ? r * n + c : -1;
  const ring = getTables(n).ring;
  // 2-bridges: around carrier x, ring neighbors i and i+2 are the two anchors (they are adjacent),
  // and the carrier between them on the other side is i+1.
  for (let x = 0; x < N; x++) {
    for (let i = 0; i < 6; i++) {
      const a = ring[x * 6 + i];
      const b = ring[x * 6 + ((i + 2) % 6)];
      const mid = ring[x * 6 + ((i + 1) % 6)];
      if (a >= 0 && b >= 0 && mid >= 0) {
        add(x, RED, mid, a, b);
        add(x, BLUE, mid, a, b);
      }
    }
  }
  if (n >= 3) {
    for (let c = 0; c < n; c++) {
      // red top: stone (1,c), carriers (0,c),(0,c+1)
      const s = idx(1, c);
      if (c + 1 < n) { add(idx(0, c), RED, idx(0, c + 1), s, TOP); add(idx(0, c + 1), RED, idx(0, c), s, TOP); }
      // red bottom: stone (n-2,c), carriers (n-1,c-1),(n-1,c)
      const sb = idx(n - 2, c);
      if (c - 1 >= 0) { add(idx(n - 1, c - 1), RED, idx(n - 1, c), sb, BOTTOM); add(idx(n - 1, c), RED, idx(n - 1, c - 1), sb, BOTTOM); }
    }
    for (let r = 0; r < n; r++) {
      // blue left: stone (r,1), carriers (r,0),(r+1,0)
      const sl = idx(r, 1);
      if (r + 1 < n) { add(idx(r, 0), BLUE, idx(r + 1, 0), sl, LEFT); add(idx(r + 1, 0), BLUE, idx(r, 0), sl, LEFT); }
      // blue right: stone (r,n-2), carriers (r-1,n-1),(r,n-1)
      const sr = idx(r, n - 2);
      if (r - 1 >= 0) { add(idx(r - 1, n - 1), BLUE, idx(r, n - 1), sr, RIGHT); add(idx(r, n - 1), BLUE, idx(r - 1, n - 1), sr, RIGHT); }
    }
  }
  const t = { resp, anchorA, anchorB, cnt, MAXR };
  bridgeCache.set(n, t);
  return t;
}

// ---------- Dead cells ----------
export function findDeadCells(grid, n) {
  const { N, ring } = getTables(n);
  const dead = new Uint8Array(N);
  const nb = new Int8Array(6);
  for (let x = 0; x < N; x++) {
    if (grid[x] !== EMPTY) continue;
    for (let d = 0; d < 6; d++) {
      const v = ring[x * 6 + d];
      if (v >= 0) nb[d] = grid[v];
      else {
        const code = -v - 2;
        if (code === 0 || code === 1) nb[d] = RED;
        else if (code === 2 || code === 3) nb[d] = BLUE;
        else nb[d] = -1;
      }
    }
    let isDead = false;
    for (let i = 0; i < 6 && !isDead; i++) {
      const c0 = nb[i];
      if (c0 !== RED && c0 !== BLUE) continue;
      if (nb[(i + 1) % 6] === c0 && nb[(i + 2) % 6] === c0 && nb[(i + 3) % 6] === c0) isDead = true;
    }
    for (let i = 0; i < 6 && !isDead; i++) {
      const c0 = nb[i];
      if (c0 !== RED && c0 !== BLUE) continue;
      const other = c0 === RED ? BLUE : RED;
      if (nb[(i + 1) % 6] === c0 && nb[(i + 2) % 6] === c0 && nb[(i + 5) % 6] === other && nb[(i + 3) % 6] === other) isDead = true;
    }
    if (isDead) dead[x] = 1;
  }
  return dead;
}

// Immediate winning cells for player.
export function immediateWinCells(grid, n, player) {
  const uf = new FastUF(n);
  uf.buildFrom(grid);
  const saved = new Int32Array(uf.parent.length);
  const res = [];
  for (let i = 0; i < n * n; i++) {
    if (grid[i] !== EMPTY) continue;
    saved.set(uf.parent);
    grid[i] = player;
    uf.place(grid, i, player);
    const w = uf.won(player);
    grid[i] = EMPTY;
    uf.parent.set(saved);
    if (w) res.push(i);
  }
  return res;
}

class Node {
  constructor(move, player, parent) {
    this.move = move;
    this.player = player;
    this.parentRef = parent;
    this.children = [];
    this.untried = null;
    this.visits = 0;
    this.wins = 0;
    this.amafVisits = 0;
    this.amafWins = 0;
  }
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}

// options: timeMs, maxPlayouts, onProgress, shouldStop
export function searchOni(gridIn, n, player, options = {}) {
  const timeMs = options.timeMs ?? 5000;
  const maxPlayouts = options.maxPlayouts ?? Infinity;
  const onProgress = options.onProgress || null;
  const shouldStop = options.shouldStop || null;
  const N = n * n;
  const grid = Uint8Array.from(gridIn);
  const opp = player === RED ? BLUE : RED;
  const start = Date.now();
  const rc = (i) => ({ r: (i / n) | 0, c: i % n });

  if (fastWinner(grid, n) !== EMPTY) return { r: -1, c: -1, playouts: 0, elapsedMs: 0, winRate: 0, reason: 'terminal' };
  const empties = [];
  for (let i = 0; i < N; i++) if (grid[i] === EMPTY) empties.push(i);
  if (empties.length === 0) return { r: -1, c: -1, playouts: 0, elapsedMs: 0, winRate: 0, reason: 'full' };

  const winsNow = immediateWinCells(grid, n, player);
  if (winsNow.length) return { ...rc(winsNow[0]), playouts: 0, elapsedMs: Date.now() - start, winRate: 1, reason: 'win' };
  const oppWins = immediateWinCells(grid, n, opp);
  if (oppWins.length >= 1) return { ...rc(oppWins[0]), playouts: 0, elapsedMs: Date.now() - start, winRate: oppWins.length > 1 ? 0 : 0.5, reason: oppWins.length > 1 ? 'lost' : 'block' };
  if (empties.length === 1) return { ...rc(empties[0]), playouts: 0, elapsedMs: 0, winRate: 0.5, reason: 'only' };

  const dead = findDeadCells(grid, n);
  let candidates = empties.filter(i => !dead[i]);
  if (candidates.length === 0) candidates = empties.slice();
  if (candidates.length === 1) return { ...rc(candidates[0]), playouts: 0, elapsedMs: Date.now() - start, winRate: 0.5, reason: 'only' };

  const bt = getBridgeTable(n);
  const tables = getTables(n);
  const nbr = tables.nbr;

  const sim = new Uint8Array(N);
  const parent = new Int32Array(N + 4);
  const emptyList = new Int32Array(N);
  const posInEmpty = new Int32Array(N);
  const playedRed = new Uint8Array(N);
  const playedBlue = new Uint8Array(N);

  const findUF = (x) => {
    while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
    return x;
  };
  const unionUF = (a, b) => {
    const ra = findUF(a), rb = findUF(b);
    if (ra !== rb) parent[ra] = rb;
  };
  const placeUF = (id, p) => {
    const r = (id / n) | 0, c = id - r * n;
    if (p === RED) {
      if (r === 0) unionUF(id, N);
      if (r === n - 1) unionUF(id, N + 1);
    } else {
      if (c === 0) unionUF(id, N + 2);
      if (c === n - 1) unionUF(id, N + 3);
    }
    const base = id * 6;
    for (let k = 0; k < 6; k++) {
      const nb = nbr[base + k];
      if (nb < 0) break;
      if (sim[nb] === p) unionUF(id, nb);
    }
  };
  const bridgeSave = (lm, p) => {
    const key = lm * 2 + (p - 1);
    const slot = key * bt.MAXR;
    const cnt = bt.cnt[key];
    for (let k = 0; k < cnt; k++) {
      const other = bt.resp[slot + k];
      if (sim[other] !== EMPTY) continue;
      const a = bt.anchorA[slot + k], b = bt.anchorB[slot + k];
      if ((a >= N || sim[a] === p) && (b >= N || sim[b] === p)) return other;
    }
    return -1;
  };

  const root = new Node(-1, opp, null);
  root.untried = shuffle(candidates.slice());

  const B_RAVE = 0.004;
  const C_EXP = 0.3;
  let playouts = 0;
  let lastProgress = start;

  const bestChildOf = (node) => {
    let best = null;
    for (let i = 0; i < node.children.length; i++) {
      const ch = node.children[i];
      if (!best || ch.visits > best.visits) best = ch;
    }
    return best;
  };

  while (playouts < maxPlayouts && Date.now() - start < timeMs) {
    if (shouldStop && shouldStop()) break;
    const batchEnd = Math.min(maxPlayouts, playouts + 32);
    for (; playouts < batchEnd; playouts++) {
      sim.set(grid);
      for (let i = 0; i < N + 4; i++) parent[i] = i;
      for (let i = 0; i < N; i++) if (sim[i] !== EMPTY) placeUF(i, sim[i]);
      playedRed.fill(0);
      playedBlue.fill(0);

      let node = root;
      let cur = player;
      let last = -1;

      // selection
      while (node.untried !== null && node.untried.length === 0 && node.children.length > 0) {
        let best = node.children[0];
        let bestScore = -Infinity;
        const logN = Math.log(node.visits + 1);
        for (let i = 0; i < node.children.length; i++) {
          const ch = node.children[i];
          const v = ch.visits;
          const q = v > 0 ? ch.wins / v : 0.5;
          const av = ch.amafVisits;
          const qa = av > 0 ? ch.amafWins / av : 0.5;
          const beta = av > 0 ? av / (av + v + B_RAVE * av * v) : 0;
          const score = (1 - beta) * q + beta * qa + C_EXP * Math.sqrt(logN / (v + 1)) * (1 - beta);
          if (score > bestScore) { bestScore = score; best = ch; }
        }
        node = best;
        sim[node.move] = cur;
        placeUF(node.move, cur);
        (cur === RED ? playedRed : playedBlue)[node.move] = 1;
        last = node.move;
        cur = cur === RED ? BLUE : RED;
      }

      // expansion
      if (node.untried !== null && node.untried.length > 0) {
        const mv = node.untried.pop();
        sim[mv] = cur;
        placeUF(mv, cur);
        (cur === RED ? playedRed : playedBlue)[mv] = 1;
        last = mv;
        const child = new Node(mv, cur, node);
        const un = [];
        for (let i = 0; i < N; i++) if (sim[i] === EMPTY) un.push(i);
        child.untried = shuffle(un);
        node.children.push(child);
        node = child;
        cur = cur === RED ? BLUE : RED;
      }

      // playout
      let emptyCount = 0;
      for (let i = 0; i < N; i++) {
        if (sim[i] === EMPTY) { posInEmpty[i] = emptyCount; emptyList[emptyCount++] = i; }
      }
      while (emptyCount > 0) {
        let mv = -1;
        if (last >= 0) {
          const save = bridgeSave(last, cur);
          if (save >= 0) mv = save;
        }
        if (mv < 0) {
          let tries = 0;
          do {
            mv = emptyList[(Math.random() * emptyCount) | 0];
            tries++;
          } while (dead[mv] && tries < 3 && emptyCount > 1);
        }
        const p = posInEmpty[mv];
        const lastCell = emptyList[--emptyCount];
        emptyList[p] = lastCell;
        posInEmpty[lastCell] = p;
        sim[mv] = cur;
        placeUF(mv, cur);
        (cur === RED ? playedRed : playedBlue)[mv] = 1;
        last = mv;
        cur = cur === RED ? BLUE : RED;
      }
      const winner = findUF(N) === findUF(N + 1) ? RED : BLUE;

      // backprop
      node.visits++;
      if (node.player === winner) node.wins++;
      let cnode = node;
      while (cnode !== root) {
        const par = cnode.parentRef;
        const cp = cnode.player;
        const moves = cp === RED ? playedRed : playedBlue;
        const kids = par.children;
        for (let i = 0; i < kids.length; i++) {
          const sib = kids[i];
          if (moves[sib.move]) {
            sib.amafVisits++;
            if (cp === winner) sib.amafWins++;
          }
        }
        par.visits++;
        if (par.player === winner) par.wins++;
        cnode = par;
      }
    }
    const now = Date.now();
    if (onProgress && now - lastProgress >= 150) {
      lastProgress = now;
      const bc = bestChildOf(root);
      if (bc) onProgress({ elapsedMs: now - start, playouts, bestR: (bc.move / n) | 0, bestC: bc.move % n, winRate: bc.visits ? bc.wins / bc.visits : 0.5 });
    }
  }

  let best = bestChildOf(root);
  if (!best) return { ...rc(candidates[0]), playouts, elapsedMs: Date.now() - start, winRate: 0.5, reason: 'fallback' };

  const allowsOppWin = (mv) => {
    const g2 = Uint8Array.from(grid);
    g2[mv] = player;
    if (fastWinner(g2, n) === player) return false;
    return immediateWinCells(g2, n, opp).length > 0;
  };
  let chosen = best;
  let reason = 'mcts';
  if (allowsOppWin(chosen.move)) {
    const sorted = root.children.slice().sort((a, b) => b.visits - a.visits);
    const safe = sorted.find(ch => !allowsOppWin(ch.move));
    if (safe) { chosen = safe; reason = 'safety'; }
  }
  const stats = root.children.map(ch => ({ ...rc(ch.move), visits: ch.visits, winRate: ch.visits ? ch.wins / ch.visits : 0.5 }));
  return {
    ...rc(chosen.move),
    playouts,
    elapsedMs: Date.now() - start,
    winRate: chosen.visits ? chosen.wins / chosen.visits : 0.5,
    reason,
    pruned: empties.length - candidates.length,
    stats,
  };
}

// Convenience: swap decision for oni (Blue). Deterministic across sizes.
export function oniShouldSwap(openingStrength) {
  return openingStrength >= 0.55;
}

