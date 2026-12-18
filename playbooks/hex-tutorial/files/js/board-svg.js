// Interactive SVG Hex Board Renderer (Pointy-Top Rhombus, exact topology match with engine.js)
import { EMPTY, RED, BLUE, coordLabel } from './engine.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SQRT3 = Math.sqrt(3);

function el(tag, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  if (parent) parent.appendChild(node);
  return node;
}

function hexVertices(cx, cy, r) {
  const w2 = (SQRT3 * r) / 2;
  const r2 = r / 2;
  return [
    [cx, cy - r],       // 0: top
    [cx + w2, cy - r2], // 1: top-right
    [cx + w2, cy + r2], // 2: bottom-right
    [cx, cy + r],       // 3: bottom
    [cx - w2, cy + r2], // 4: bottom-left
    [cx - w2, cy - r2], // 5: top-left
  ];
}

function pts(arr) {
  return arr.map(([x, y]) => x.toFixed(2) + ',' + y.toFixed(2)).join(' ');
}

export function renderHexBoard(container, board, opts = {}) {
  const n = board.size;
  const R = opts.hexRadius || (n <= 5 ? 30 : n <= 7 ? 26 : n <= 9 ? 22 : 19);
  const W = SQRT3 * R;
  const dy = 1.5 * R;
  const padX = opts.showCoords === false ? R * 1.4 : R * 2.0;
  const padY = opts.showCoords === false ? R * 1.4 : R * 2.0;

  const center = (r, c) => [
    padX + (c + r * 0.5) * W,
    padY + r * dy,
  ];

  const totalW = padX * 2 + (n - 1 + (n - 1) * 0.5) * W + W * 0.2;
  const totalH = padY * 2 + (n - 1) * dy + R * 0.4;

  const svg = el('svg', {
    viewBox: '0 0 ' + totalW.toFixed(1) + ' ' + totalH.toFixed(1),
    class: 'hex-svg' + (opts.interactive === false ? ' non-interactive' : ''),
    role: 'img',
    'aria-label': n + 'x' + n + ' Hex 盤面',
  });

  // Defs for stone gradients and glow
  const defs = el('defs', {}, svg);
  const redGrad = el('radialGradient', { id: 'stone-red', cx: '35%', cy: '30%', r: '70%' }, defs);
  el('stop', { offset: '0%', 'stop-color': '#ff7b7b' }, redGrad);
  el('stop', { offset: '55%', 'stop-color': '#e03131' }, redGrad);
  el('stop', { offset: '100%', 'stop-color': '#9b1c1c' }, redGrad);

  const blueGrad = el('radialGradient', { id: 'stone-blue', cx: '35%', cy: '30%', r: '70%' }, defs);
  el('stop', { offset: '0%', 'stop-color': '#74c0fc' }, blueGrad);
  el('stop', { offset: '55%', 'stop-color': '#1971c2' }, blueGrad);
  el('stop', { offset: '100%', 'stop-color': '#0b3d6e' }, blueGrad);

  // Edge borders (Red = Top & Bottom, Blue = Left & Right)
  const borderG = el('g', { class: 'hex-borders' }, svg);
  const topPts = [];
  for (let c = 0; c < n; c++) {
    const [cx, cy] = center(0, c);
    const v = hexVertices(cx, cy, R);
    if (c === 0) topPts.push(v[5]);
    topPts.push(v[0], v[1]);
  }
  el('polyline', { points: pts(topPts), fill: 'none', stroke: '#e03131', 'stroke-width': R * 0.28, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, borderG);

  const botPts = [];
  for (let c = 0; c < n; c++) {
    const [cx, cy] = center(n - 1, c);
    const v = hexVertices(cx, cy, R);
    if (c === 0) botPts.push(v[4]);
    botPts.push(v[3], v[2]);
  }
  el('polyline', { points: pts(botPts), fill: 'none', stroke: '#e03131', 'stroke-width': R * 0.28, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, borderG);

  const leftPts = [];
  for (let r = 0; r < n; r++) {
    const [cx, cy] = center(r, 0);
    const v = hexVertices(cx, cy, R);
    if (r === 0) leftPts.push(v[5]);
    leftPts.push(v[4]);
    if (r < n - 1) leftPts.push(v[3]);
  }
  el('polyline', { points: pts(leftPts), fill: 'none', stroke: '#1971c2', 'stroke-width': R * 0.28, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, borderG);

  const rightPts = [];
  for (let r = 0; r < n; r++) {
    const [cx, cy] = center(r, n - 1);
    const v = hexVertices(cx, cy, R);
    if (r === 0) rightPts.push(v[1]);
    else rightPts.push(v[0], v[1]);
    rightPts.push(v[2]);
  }
  el('polyline', { points: pts(rightPts), fill: 'none', stroke: '#1971c2', 'stroke-width': R * 0.28, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, borderG);

  // Coordinate labels
  if (opts.showCoords !== false) {
    const lblG = el('g', { class: 'hex-coords' }, svg);
    const fontSize = Math.max(10, R * 0.48);
    for (let c = 0; c < n; c++) {
      const [cx, cy] = center(0, c);
      const t = el('text', {
        x: cx, y: cy - R * 1.25,
        'text-anchor': 'middle', 'font-size': fontSize,
        fill: '#868e96', 'font-weight': '600'
      }, lblG);
      t.textContent = String.fromCharCode(65 + c);
    }
    for (let r = 0; r < n; r++) {
      const [cx, cy] = center(r, 0);
      const t = el('text', {
        x: cx - W * 0.78, y: cy + fontSize * 0.36,
        'text-anchor': 'middle', 'font-size': fontSize,
        fill: '#868e96', 'font-weight': '600'
      }, lblG);
      t.textContent = String(r + 1);
    }
  }

  // Lookup sets for fast rendering
  const winSet = new Set((opts.winningPath || []).map(([r, c]) => r + ',' + c));
  const carrierTint = new Set();
  if (opts.overlays && opts.overlays.edgeConnected) {
    for (const e of opts.overlays.edgeConnected) {
      for (const [cr, cc] of e.carriers) carrierTint.add(cr + ',' + cc);
    }
  }
  const threatenedMap = new Map();
  if (opts.overlays && opts.overlays.threatened) {
    for (const t of opts.overlays.threatened) {
      threatenedMap.set(t.defense[0] + ',' + t.defense[1], t);
    }
  }
  const markMap = new Map();
  if (opts.customMarks) {
    for (const m of opts.customMarks) markMap.set(m.r + ',' + m.c, m);
  }

  // Cells layer
  const cellsG = el('g', { class: 'hex-cells' }, svg);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const [cx, cy] = center(r, c);
      const val = board.get(r, c);
      const key = r + ',' + c;

      let fill = '#f8f9fa';
      if (opts.heatmap) {
        const hv = opts.heatmap[r * n + c];
        if (hv !== undefined && hv >= 0) {
          // Warm gold-to-crimson heatmap for opening strength
          const hue = Math.round(210 - hv * 195);
          const light = Math.round(92 - hv * 36);
          fill = 'hsl(' + hue + ', 78%, ' + light + '%)';
        }
      } else if (carrierTint.has(key) && val === EMPTY) {
        fill = '#fff3bf';
      }

      const cellG = el('g', {
        class: 'hex-cell' + (val === EMPTY && opts.onCellClick ? ' clickable' : ''),
        'data-r': r, 'data-c': c,
      }, cellsG);

      el('polygon', {
        points: pts(hexVertices(cx, cy, R - 0.8)),
        fill,
        stroke: '#adb5bd',
        'stroke-width': 1.2,
        class: 'hex-poly',
      }, cellG);

      // Hover ghost stone for empty interactive cells
      if (val === EMPTY && opts.onCellClick) {
        const hoverColor = (opts.hoverPlayer || board.turn) === RED ? 'rgba(224,49,49,0.28)' : 'rgba(25,113,194,0.28)';
        el('circle', {
          cx, cy, r: R * 0.56,
          fill: hoverColor,
          class: 'hex-ghost',
        }, cellG);
        cellG.addEventListener('click', () => opts.onCellClick(r, c));
      }

      // Placed stone
      if (val !== EMPTY) {
        const isWin = winSet.has(key);
        el('circle', {
          cx, cy, r: R * 0.62,
          fill: val === RED ? 'url(#stone-red)' : 'url(#stone-blue)',
          stroke: isWin ? '#ffd43b' : (val === RED ? '#7f1d1d' : '#082f49'),
          'stroke-width': isWin ? 3.2 : 1.3,
          class: 'hex-stone' + (isWin ? ' winning-stone' : '') + (opts.animateLast && opts.lastMove && opts.lastMove[0] === r && opts.lastMove[1] === c ? ' stone-drop' : ''),
        }, cellG);
      }

      // Last move indicator
      if (opts.lastMove && opts.lastMove[0] === r && opts.lastMove[1] === c) {
        el('circle', {
          cx, cy, r: R * 0.22,
          fill: 'none', stroke: '#ffffff', 'stroke-width': 2.2,
          'pointer-events': 'none',
          class: opts.animateLast ? 'latest-ring' : undefined,
        }, cellG);
      }

      // Custom marks (for Strategy Book diagrams)
      const mark = markMap.get(key);
      if (mark) {
        if (mark.kind === 'ring') {
          el('circle', {
            cx, cy, r: R * 0.58,
            fill: 'none', stroke: mark.color || '#2b8a3e',
            'stroke-width': 2.6, 'stroke-dasharray': '4 2',
            'pointer-events': 'none',
          }, cellG);
        }
        if (mark.label) {
          const t = el('text', {
            x: cx, y: cy + R * 0.2,
            'text-anchor': 'middle',
            'font-size': R * 0.56,
            'font-weight': '700',
            fill: mark.color || (val !== EMPTY ? '#ffffff' : '#212529'),
            'pointer-events': 'none',
          }, cellG);
          t.textContent = mark.label;
        }
      }

      // Threatened bridge urgent defense highlight
      if (threatenedMap.has(key) && val === EMPTY) {
        el('circle', {
          cx, cy, r: R * 0.56,
          fill: 'rgba(250, 176, 5, 0.22)',
          stroke: '#f08c00',
          'stroke-width': 2.8,
          class: 'pulse-ring',
          'pointer-events': 'none',
        }, cellG);
        const t = el('text', {
          x: cx, y: cy + R * 0.22,
          'text-anchor': 'middle', 'font-size': R * 0.62, 'font-weight': '800',
          fill: '#d9480f', 'pointer-events': 'none',
        }, cellG);
        t.textContent = '!';
      }

      // Hint highlight
      if (opts.hint && opts.hint[0] === r && opts.hint[1] === c && val === EMPTY) {
        el('circle', {
          cx, cy, r: R * 0.58,
          fill: 'rgba(43, 138, 62, 0.2)',
          stroke: '#2b8a3e',
          'stroke-width': 3,
          class: 'pulse-ring',
          'pointer-events': 'none',
        }, cellG);
        const t = el('text', {
          x: cx, y: cy + R * 0.2,
          'text-anchor': 'middle', 'font-size': R * 0.52, 'font-weight': '800',
          fill: '#2b8a3e', 'pointer-events': 'none',
        }, cellG);
        t.textContent = '★';
      }
    }
  }

  // Overlay lines (active 2-bridges & edge template badges)
  const overG = el('g', { class: 'hex-overlays', 'pointer-events': 'none' }, svg);
  if (opts.overlays && opts.overlays.bridges) {
    for (const br of opts.overlays.bridges) {
      const [x1, y1] = center(br.a[0], br.a[1]);
      const [x2, y2] = center(br.b[0], br.b[1]);
      const strokeColor = opts.overlays.player === BLUE ? '#1971c2' : '#e03131';
      el('line', {
        x1, y1, x2, y2,
        stroke: strokeColor,
        'stroke-width': 2.2,
        'stroke-dasharray': '5 4',
        opacity: '0.75',
      }, overG);
    }
  }
  if (opts.overlays && opts.overlays.edgeConnected) {
    for (const e of opts.overlays.edgeConnected) {
      const [cx, cy] = center(e.anchor[0], e.anchor[1]);
      el('circle', {
        cx, cy, r: R * 0.72,
        fill: 'none', stroke: '#f59f00', 'stroke-width': 2, 'stroke-dasharray': '3 3',
      }, overG);
    }
  }

  // Optional explicit link lines between cells (e.g. 2-bridge / edge template carriers)
  if (opts.links) {
    for (const lk of opts.links) {
      const [x1, y1] = center(lk.from[0], lk.from[1]);
      const [x2, y2] = center(lk.to[0], lk.to[1]);
      el('line', {
        x1, y1, x2, y2,
        stroke: lk.color || '#e03131',
        'stroke-width': lk.width || 2.6,
        'stroke-dasharray': lk.dashed === false ? undefined : '6 4',
        'stroke-linecap': 'round',
        opacity: '0.9',
        class: 'hex-link',
      }, overG);
    }
  }

  container.innerHTML = '';
  container.appendChild(svg);
  return svg;
}