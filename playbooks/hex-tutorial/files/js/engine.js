// Hex Core Engine: Board, Union-Find, 2-Bridges, Edge Templates, Two-Distance Evaluation
export const EMPTY = 0;
export const RED = 1;  // Top (r=0) <-> Bottom (r=size-1)
export const BLUE = 2; // Left (c=0) <-> Right (c=size-1)

export const DIRS = [
  [-1, 0], [-1, 1],
  [0, -1], [0, 1],
  [1, -1], [1, 0],
];

// Exact 2-bridge offsets: from (r, c) to (r+dr, c+dc), with exact 2 common neighbors c1, c2
export const BRIDGE_DEFS = [
  { dr: -2, dc: 1,  c1: [-1, 0], c2: [-1, 1] },
  { dr: -1, dc: 2,  c1: [-1, 1], c2: [0, 1]  },
  { dr: 1,  dc: 1,  c1: [0, 1],  c2: [1, 0]  },
  { dr: 2,  dc: -1, c1: [1, -1], c2: [1, 0]  },
  { dr: 1,  dc: -2, c1: [0, -1], c2: [1, -1] },
  { dr: -1, dc: -1, c1: [-1, 0], c2: [0, -1] },
];

export function opponent(player) {
  return player === RED ? BLUE : RED;
}

export function inBounds(size, r, c) {
  return r >= 0 && r < size && c >= 0 && c < size;
}

export function coordLabel(r, c) {
  return String.fromCharCode(65 + c) + (r + 1);
}

export function parseLabel(label) {
  const m = /^([A-Za-z])(\d+)$/.exec(label.trim());
  if (!m) return null;
  const c = m[1].toUpperCase().charCodeAt(0) - 65;
  const r = parseInt(m[2], 10) - 1;
  return [r, c];
}

export function neighbors(size, r, c) {
  const res = [];
  for (let i = 0; i < 6; i++) {
    const nr = r + DIRS[i][0];
    const nc = c + DIRS[i][1];
    if (nr >= 0 && nr < size && nc >= 0 && nc < size) {
      res.push([nr, nc]);
    }
  }
  return res;
}

export class HexBoard {
  constructor(size = 7) {
    this.size = size;
    this.grid = new Uint8Array(size * size);
    this.turn = RED;
    this.history = [];
    this.swapped = false;
    this.winner = EMPTY;
  }

  clone() {
    const b = new HexBoard(this.size);
    b.grid.set(this.grid);
    b.turn = this.turn;
    b.history = this.history.map(h => ({ ...h }));
    b.swapped = this.swapped;
    b.winner = this.winner;
    return b;
  }

  idx(r, c) {
    return r * this.size + c;
  }

  get(r, c) {
    return this.grid[r * this.size + c];
  }

  set(r, c, player) {
    this.grid[r * this.size + c] = player;
  }

  isEmpty(r, c) {
    return this.grid[r * this.size + c] === EMPTY;
  }

  emptyCells() {
    const res = [];
    const n = this.size;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (this.grid[r * n + c] === EMPTY) res.push([r, c]);
      }
    }
    return res;
  }

  play(r, c, player = this.turn) {
    if (!inBounds(this.size, r, c) || this.get(r, c) !== EMPTY || this.winner !== EMPTY) {
      return false;
    }
    this.set(r, c, player);
    this.history.push({ r, c, player, swapped: false });
    this.turn = opponent(player);
    this.winner = this.checkWinner();
    return true;
  }

  canSwap() {
    return this.history.length === 1 && !this.swapped && this.winner === EMPTY;
  }

  // Symmetric pie rule: Blue takes Red's first stone reflected (r,c) -> (c,r) as Blue,
  // keeping Red=Top-Bottom and Blue=Left-Right fixed for intuitive UI.
  applySwap() {
    if (!this.canSwap()) return false;
    const first = this.history[0];
    this.set(first.r, first.c, EMPTY);
    const nr = first.c;
    const nc = first.r;
    this.set(nr, nc, BLUE);
    this.swapped = true;
    this.history.push({ r: nr, c: nc, player: BLUE, swapped: true, origR: first.r, origC: first.c });
    this.turn = RED;
    this.winner = this.checkWinner();
    return true;
  }

  undo() {
    if (this.history.length === 0) return null;
    const last = this.history.pop();
    if (last.swapped) {
      this.set(last.r, last.c, EMPTY);
      this.set(last.origR, last.origC, RED);
      this.swapped = false;
      this.turn = BLUE;
    } else {
      this.set(last.r, last.c, EMPTY);
      this.turn = last.player;
    }
    this.winner = EMPTY;
    return last;
  }

  // Union-Find win detection
  checkWinner() {
    if (this._hasWin(RED)) return RED;
    if (this._hasWin(BLUE)) return BLUE;
    return EMPTY;
  }

  _hasWin(player) {
    const n = this.size;
    const N = n * n;
    const SRC = N;
    const DST = N + 1;
    const parent = new Int32Array(N + 2);
    for (let i = 0; i < N + 2; i++) parent[i] = i;

    const find = (x) => {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    };
    const unite = (a, b) => {
      const ra = find(a), rb = find(b);
      if (ra !== rb) parent[ra] = rb;
    };

    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const id = r * n + c;
        if (this.grid[id] !== player) continue;
        if (player === RED) {
          if (r === 0) unite(id, SRC);
          if (r === n - 1) unite(id, DST);
        } else {
          if (c === 0) unite(id, SRC);
          if (c === n - 1) unite(id, DST);
        }
        // Only need 3 forward directions to cover all undirected edges
        if (c + 1 < n && this.grid[id + 1] === player) unite(id, id + 1);
        if (r + 1 < n) {
          if (this.grid[id + n] === player) unite(id, id + n);
          if (c - 1 >= 0 && this.grid[id + n - 1] === player) unite(id, id + n - 1);
        }
      }
    }
    return find(SRC) === find(DST);
  }

  getWinningPath(player = this.winner) {
    if (!player) return [];
    const n = this.size;
    const prev = new Int32Array(n * n).fill(-2);
    const q = [];
    for (let i = 0; i < n; i++) {
      const r = player === RED ? 0 : i;
      const c = player === RED ? i : 0;
      const id = r * n + c;
      if (this.grid[id] === player) {
        prev[id] = -1;
        q.push(id);
      }
    }
    let head = 0;
    let endId = -1;
    while (head < q.length) {
      const cur = q[head++];
      const r = (cur / n) | 0;
      const c = cur % n;
      if ((player === RED && r === n - 1) || (player === BLUE && c === n - 1)) {
        endId = cur;
        break;
      }
      for (let i = 0; i < 6; i++) {
        const nr = r + DIRS[i][0];
        const nc = c + DIRS[i][1];
        if (nr >= 0 && nr < n && nc >= 0 && nc < n) {
          const nid = nr * n + nc;
          if (this.grid[nid] === player && prev[nid] === -2) {
            prev[nid] = cur;
            q.push(nid);
          }
        }
      }
    }
    if (endId === -1) return [];
    const path = [];
    let cur = endId;
    while (cur !== -1) {
      path.push([(cur / n) | 0, cur % n]);
      cur = prev[cur];
    }
    return path.reverse();
  }

  // Active 2-bridges (both carriers empty)
  findBridges(player) {
    const n = this.size;
    const res = [];
    // Only use first 3 directions to avoid duplicate unordered pairs (a, b)
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (this.grid[r * n + c] !== player) continue;
        for (let d = 0; d < 3; d++) {
          const def = BRIDGE_DEFS[d];
          const br = r + def.dr;
          const bc = c + def.dc;
          if (!inBounds(n, br, bc) || this.grid[br * n + bc] !== player) continue;
          const c1r = r + def.c1[0], c1c = c + def.c1[1];
          const c2r = r + def.c2[0], c2c = c + def.c2[1];
          if (
            inBounds(n, c1r, c1c) && inBounds(n, c2r, c2c) &&
            this.grid[c1r * n + c1c] === EMPTY &&
            this.grid[c2r * n + c2c] === EMPTY
          ) {
            res.push({ a: [r, c], b: [br, bc], c1: [c1r, c1c], c2: [c2r, c2c] });
          }
        }
      }
    }
    return res;
  }

  // Threatened 2-bridges (opponent intruded in one carrier, the other is still empty)
  findThreatenedBridges(player) {
    const n = this.size;
    const opp = opponent(player);
    const res = [];
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (this.grid[r * n + c] !== player) continue;
        for (let d = 0; d < 3; d++) {
          const def = BRIDGE_DEFS[d];
          const br = r + def.dr;
          const bc = c + def.dc;
          if (!inBounds(n, br, bc) || this.grid[br * n + bc] !== player) continue;
          const c1r = r + def.c1[0], c1c = c + def.c1[1];
          const c2r = r + def.c2[0], c2c = c + def.c2[1];
          if (!inBounds(n, c1r, c1c) || !inBounds(n, c2r, c2c)) continue;
          const v1 = this.grid[c1r * n + c1c];
          const v2 = this.grid[c2r * n + c2c];
          if (v1 === opp && v2 === EMPTY) {
            res.push({ a: [r, c], b: [br, bc], intruder: [c1r, c1c], defense: [c2r, c2c] });
          } else if (v2 === opp && v1 === EMPTY) {
            res.push({ a: [r, c], b: [br, bc], intruder: [c2r, c2c], defense: [c1r, c1c] });
          }
        }
      }
    }
    return res;
  }

  // Friendly stones connected to (r, c) through stones of the same color (includes (r, c)).
  _component(player, r, c) {
    const n = this.size;
    const seen = new Uint8Array(n * n);
    const start = r * n + c;
    seen[start] = 1;
    const stack = [start];
    while (stack.length) {
      const cur = stack.pop();
      const cr = (cur / n) | 0, cc = cur % n;
      for (let d = 0; d < 6; d++) {
        const nr = cr + DIRS[d][0], nc = cc + DIRS[d][1];
        if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
        const nid = nr * n + nc;
        if (!seen[nid] && this.grid[nid] === player) { seen[nid] = 1; stack.push(nid); }
      }
    }
    return seen;
  }

  _componentTouchesOwnEdge(player, comp) {
    const n = this.size;
    for (let i = 0; i < n; i++) {
      if (player === RED) {
        if (comp[i] || comp[(n - 1) * n + i]) return true;
      } else {
        if (comp[i * n] || comp[i * n + (n - 1)]) return true;
      }
    }
    return false;
  }

  // Threatened bridges whose two anchors are NOT already connected by another path.
  // A bridge between stones that are already joined elsewhere is redundant, so
  // defending it is not urgent.
  findRelevantThreatenedBridges(player) {
    return this.findThreatenedBridges(player).filter(t => {
      const comp = this._component(player, t.a[0], t.a[1]);
      return !comp[t.b[0] * this.size + t.b[1]];
    });
  }

  // Threatened 2nd-row edge bridges whose anchor is NOT already connected to one of the player's edges.
  findRelevantThreatenedEdges(player) {
    const n = this.size;
    return this.findEdgeTemplates(player).threatened.filter(t => {
      const comp = this._component(player, t.anchor[0], t.anchor[1]);
      return !this._componentTouchesOwnEdge(player, comp);
    });
  }

  findRelevantThreats(player) {
    return [...this.findRelevantThreatenedBridges(player), ...this.findRelevantThreatenedEdges(player)];
  }

  // Edge templates: 2nd-row virtual connections, threatened 2nd-row bridges, and 3rd-row templates
  findEdgeTemplates(player) {
    const n = this.size;
    const opp = opponent(player);
    const connected = [];
    const threatened = [];

    if (player === RED) {
      // Top edge (r=0): 2nd-row stone at (1, c) with (0, c) and (0, c+1)
      for (let c = 0; c < n - 1; c++) {
        if (this.get(1, c) !== RED) continue;
        const v1 = this.get(0, c), v2 = this.get(0, c + 1);
        if (v1 === EMPTY && v2 === EMPTY) {
          connected.push({ anchor: [1, c], edge: 'top', type: 'row2', carriers: [[0, c], [0, c + 1]] });
        } else if (v1 === opp && v2 === EMPTY) {
          threatened.push({ anchor: [1, c], edge: 'top', intruder: [0, c], defense: [0, c + 1] });
        } else if (v2 === opp && v1 === EMPTY) {
          threatened.push({ anchor: [1, c], edge: 'top', intruder: [0, c + 1], defense: [0, c] });
        }
      }
      // Bottom edge (r=n-1): 2nd-row stone at (n-2, c) with (n-1, c-1) and (n-1, c)
      for (let c = 1; c < n; c++) {
        if (this.get(n - 2, c) !== RED) continue;
        const v1 = this.get(n - 1, c - 1), v2 = this.get(n - 1, c);
        if (v1 === EMPTY && v2 === EMPTY) {
          connected.push({ anchor: [n - 2, c], edge: 'bottom', type: 'row2', carriers: [[n - 1, c - 1], [n - 1, c]] });
        } else if (v1 === opp && v2 === EMPTY) {
          threatened.push({ anchor: [n - 2, c], edge: 'bottom', intruder: [n - 1, c - 1], defense: [n - 1, c] });
        } else if (v2 === opp && v1 === EMPTY) {
          threatened.push({ anchor: [n - 2, c], edge: 'bottom', intruder: [n - 1, c], defense: [n - 1, c - 1] });
        }
      }
      // 3rd-row verified 8-cell templates to Top (r=0)
      for (let c = 0; c < n; c++) {
        if (this.get(2, c) !== RED) continue;
        // Right-leaning: [[2,c+1],[1,c],[1,c+1],[1,c+2],[0,c],[0,c+1],[0,c+2],[0,c+3]]
        const rightCells = [[2,c+1],[1,c],[1,c+1],[1,c+2],[0,c],[0,c+1],[0,c+2],[0,c+3]];
        if (rightCells.every(([rr, cc]) => inBounds(n, rr, cc) && this.get(rr, cc) === EMPTY)) {
          connected.push({ anchor: [2, c], edge: 'top', type: 'row3', carriers: rightCells });
          continue;
        }
        // Left-leaning: [[2,c-1],[1,c-1],[1,c],[1,c+1],[0,c-1],[0,c],[0,c+1],[0,c+2]]
        const leftCells = [[2,c-1],[1,c-1],[1,c],[1,c+1],[0,c-1],[0,c],[0,c+1],[0,c+2]];
        if (leftCells.every(([rr, cc]) => inBounds(n, rr, cc) && this.get(rr, cc) === EMPTY)) {
          connected.push({ anchor: [2, c], edge: 'top', type: 'row3', carriers: leftCells });
        }
      }
      // 3rd-row verified 8-cell templates to Bottom (r=n-1)
      for (let c = 0; c < n; c++) {
        if (this.get(n - 3, c) !== RED) continue;
        const leftCells = [[n-3,c-1],[n-2,c],[n-2,c-1],[n-2,c-2],[n-1,c],[n-1,c-1],[n-1,c-2],[n-1,c-3]];
        if (leftCells.every(([rr, cc]) => inBounds(n, rr, cc) && this.get(rr, cc) === EMPTY)) {
          connected.push({ anchor: [n - 3, c], edge: 'bottom', type: 'row3', carriers: leftCells });
          continue;
        }
        const rightCells = [[n-3,c+1],[n-2,c+1],[n-2,c],[n-2,c-1],[n-1,c+1],[n-1,c],[n-1,c-1],[n-1,c-2]];
        if (rightCells.every(([rr, cc]) => inBounds(n, rr, cc) && this.get(rr, cc) === EMPTY)) {
          connected.push({ anchor: [n - 3, c], edge: 'bottom', type: 'row3', carriers: rightCells });
        }
      }
    } else {
      // Blue: Left edge (c=0): 2nd-col stone at (r, 1) with (r, 0) and (r+1, 0)
      for (let r = 0; r < n - 1; r++) {
        if (this.get(r, 1) !== BLUE) continue;
        const v1 = this.get(r, 0), v2 = this.get(r + 1, 0);
        if (v1 === EMPTY && v2 === EMPTY) {
          connected.push({ anchor: [r, 1], edge: 'left', type: 'row2', carriers: [[r, 0], [r + 1, 0]] });
        } else if (v1 === opp && v2 === EMPTY) {
          threatened.push({ anchor: [r, 1], edge: 'left', intruder: [r, 0], defense: [r + 1, 0] });
        } else if (v2 === opp && v1 === EMPTY) {
          threatened.push({ anchor: [r, 1], edge: 'left', intruder: [r + 1, 0], defense: [r, 0] });
        }
      }
      // Blue: Right edge (c=n-1): 2nd-col stone at (r, n-2) with (r-1, n-1) and (r, n-1)
      for (let r = 1; r < n; r++) {
        if (this.get(r, n - 2) !== BLUE) continue;
        const v1 = this.get(r - 1, n - 1), v2 = this.get(r, n - 1);
        if (v1 === EMPTY && v2 === EMPTY) {
          connected.push({ anchor: [r, n - 2], edge: 'right', type: 'row2', carriers: [[r - 1, n - 1], [r, n - 1]] });
        } else if (v1 === opp && v2 === EMPTY) {
          threatened.push({ anchor: [r, n - 2], edge: 'right', intruder: [r - 1, n - 1], defense: [r, n - 1] });
        } else if (v2 === opp && v1 === EMPTY) {
          threatened.push({ anchor: [r, n - 2], edge: 'right', intruder: [r, n - 1], defense: [r - 1, n - 1] });
        }
      }
      // Blue 3rd-col verified 8-cell templates to Left (c=0)
      for (let r = 0; r < n; r++) {
        if (this.get(r, 2) !== BLUE) continue;
        const downCells = [[r+1,2],[r,1],[r+1,1],[r+2,1],[r,0],[r+1,0],[r+2,0],[r+3,0]];
        if (downCells.every(([rr, cc]) => inBounds(n, rr, cc) && this.get(rr, cc) === EMPTY)) {
          connected.push({ anchor: [r, 2], edge: 'left', type: 'row3', carriers: downCells });
          continue;
        }
        const upCells = [[r-1,2],[r-1,1],[r,1],[r+1,1],[r-1,0],[r,0],[r+1,0],[r+2,0]];
        if (upCells.every(([rr, cc]) => inBounds(n, rr, cc) && this.get(rr, cc) === EMPTY)) {
          connected.push({ anchor: [r, 2], edge: 'left', type: 'row3', carriers: upCells });
        }
      }
      // Blue 3rd-col verified 8-cell templates to Right (c=n-1)
      for (let r = 0; r < n; r++) {
        if (this.get(r, n - 3) !== BLUE) continue;
        const upCells = [[r-1,n-3],[r,n-2],[r-1,n-2],[r-2,n-2],[r,n-1],[r-1,n-1],[r-2,n-1],[r-3,n-1]];
        if (upCells.every(([rr, cc]) => inBounds(n, rr, cc) && this.get(rr, cc) === EMPTY)) {
          connected.push({ anchor: [r, n - 3], edge: 'right', type: 'row3', carriers: upCells });
          continue;
        }
        const downCells = [[r+1,n-3],[r+1,n-2],[r,n-2],[r-1,n-2],[r+1,n-1],[r,n-1],[r-1,n-1],[r-2,n-1]];
        if (downCells.every(([rr, cc]) => inBounds(n, rr, cc) && this.get(rr, cc) === EMPTY)) {
          connected.push({ anchor: [r, n - 3], edge: 'right', type: 'row3', carriers: downCells });
        }
      }
    }

    return { connected, threatened };
  }

  // Two-distance heuristic from one edge (0 = source, 1 = target)
  // Computes the 2nd-best neighbor distance for empty cells so virtual bridges score strongly!
  computeTwoDistance(player, fromTarget = false) {
    const n = this.size;
    const INF = 999;
    const dist = new Float32Array(n * n).fill(INF);
    const opp = opponent(player);

    // Initialize edge cells
    for (let i = 0; i < n; i++) {
      const r = player === RED ? (fromTarget ? n - 1 : 0) : i;
      const c = player === RED ? i : (fromTarget ? n - 1 : 0);
      const id = r * n + c;
      if (this.grid[id] === player) dist[id] = 0;
      else if (this.grid[id] === EMPTY) dist[id] = 1;
    }

    // Iterative relaxation (Bellman-Ford style, fast on <= 11x11)
    let changed = true;
    let iter = 0;
    const maxIter = n * 3 + 4;
    while (changed && iter++ < maxIter) {
      changed = false;
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          const id = r * n + c;
          const cell = this.grid[id];
          if (cell === opp) continue;

          // Collect neighbor distances (treat friendly connected component via 0-cost)
          let min1 = INF, min2 = INF;
          // Edge adjacency counts as a 0-cost neighbor
          const onEdge = player === RED
            ? (fromTarget ? r === n - 1 : r === 0)
            : (fromTarget ? c === n - 1 : c === 0);
          if (onEdge) {
            min1 = 0;
          }

          for (let d = 0; d < 6; d++) {
            const nr = r + DIRS[d][0];
            const nc = c + DIRS[d][1];
            if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
            const nd = dist[nr * n + nc];
            if (nd < min1) {
              min2 = min1;
              min1 = nd;
            } else if (nd < min2) {
              min2 = nd;
            }
          }

          let newDist;
          if (cell === player) {
            newDist = min1;
          } else {
            // Empty cell: two-distance is second-best neighbor + 1 (or min1 + 1.5 if only one path)
            newDist = Math.min(min2 + 1, min1 + 1.6);
          }

          if (newDist < dist[id] - 1e-4) {
            dist[id] = newDist;
            changed = true;
          }
        }
      }
    }
    return dist;
  }

  // Shortest path (0-1 BFS) for a player
  shortestPathCost(player) {
    const n = this.size;
    const INF = 999;
    const dist = new Int16Array(n * n).fill(INF);
    const deque = [];
    for (let i = 0; i < n; i++) {
      const r = player === RED ? 0 : i;
      const c = player === RED ? i : 0;
      const id = r * n + c;
      if (this.grid[id] === player) {
        dist[id] = 0;
        deque.unshift(id);
      } else if (this.grid[id] === EMPTY) {
        dist[id] = 1;
        deque.push(id);
      }
    }
    while (deque.length > 0) {
      const cur = deque.shift();
      const d = dist[cur];
      const r = (cur / n) | 0;
      const c = cur % n;
      if ((player === RED && r === n - 1) || (player === BLUE && c === n - 1)) {
        return d;
      }
      for (let i = 0; i < 6; i++) {
        const nr = r + DIRS[i][0];
        const nc = c + DIRS[i][1];
        if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
        const nid = nr * n + nc;
        const val = this.grid[nid];
        if (val === opponent(player)) continue;
        const cost = val === player ? 0 : 1;
        if (d + cost < dist[nid]) {
          dist[nid] = d + cost;
          if (cost === 0) deque.unshift(nid);
          else deque.push(nid);
        }
      }
    }
    return INF;
  }

  // Player connection score (lower is better; 0 = already won)
  playerPotential(player) {
    const dSrc = this.computeTwoDistance(player, false);
    const dDst = this.computeTwoDistance(player, true);
    const n = this.size;
    let best = 999;
    for (let i = 0; i < n * n; i++) {
      if (this.grid[i] === opponent(player)) continue;
      const s = dSrc[i] + dDst[i] - (this.grid[i] === EMPTY ? 1 : 0);
      if (s < best) best = s;
    }
    return best;
  }

  // Returns Red win probability estimate in [0, 1]
  evaluateRedWinProb() {
    if (this.winner === RED) return 1.0;
    if (this.winner === BLUE) return 0.0;
    const redPot = this.playerPotential(RED);
    const bluePot = this.playerPotential(BLUE);
    const redSp = this.shortestPathCost(RED);
    const blueSp = this.shortestPathCost(BLUE);
    // Combine two-distance potential and shortest path
    const diff = (bluePot - redPot) * 0.75 + (blueSp - redSp) * 0.45;
    // Slight tempo bonus for side to move
    const tempo = this.turn === RED ? 0.35 : -0.35;
    const z = (diff + tempo) * 0.65;
    return 1 / (1 + Math.exp(-z));
  }

  // Returns per-cell importance heatmap (higher = more critical move)
  cellImportanceMap() {
    const n = this.size;
    const rSrc = this.computeTwoDistance(RED, false);
    const rDst = this.computeTwoDistance(RED, true);
    const bSrc = this.computeTwoDistance(BLUE, false);
    const bDst = this.computeTwoDistance(BLUE, true);
    const scores = new Float32Array(n * n);
    let bestR = 999, bestB = 999;
    for (let i = 0; i < n * n; i++) {
      if (this.grid[i] !== EMPTY) continue;
      const rv = rSrc[i] + rDst[i];
      const bv = bSrc[i] + bDst[i];
      if (rv < bestR) bestR = rv;
      if (bv < bestB) bestB = bv;
    }
    for (let i = 0; i < n * n; i++) {
      if (this.grid[i] !== EMPTY) {
        scores[i] = -999;
        continue;
      }
      const rv = rSrc[i] + rDst[i];
      const bv = bSrc[i] + bDst[i];
      // Good moves reduce own distance AND increase opponent's distance
      const rScore = Math.max(0, 6 - (rv - bestR));
      const bScore = Math.max(0, 6 - (bv - bestB));
      const r = (i / n) | 0, c = i % n;
      const centerBonus = 1 - (Math.abs(r - (n - 1) / 2) + Math.abs(c - (n - 1) / 2)) / n;
      scores[i] = rScore + bScore + centerBonus * 0.6;
    }
    return scores;
  }
}
