// 6-Chapter Interactive Hex Strategy Book with Live Mini-Boards
import { EMPTY, RED, BLUE, DIRS, coordLabel, HexBoard } from './engine.js';
import { openingStrength } from './ai.js';
import { renderHexBoard } from './board-svg.js';

// Exact minimax defender for 3rd-row template (anchor [2,2], 8-cell carrier)
const ROW3_CARRIER = [[2,3],[1,2],[1,3],[1,4],[0,2],[0,3],[0,4],[0,5]];

function isConnectedToTop(board, startR, startC) {
  const n = board.size;
  const vis = new Uint8Array(n * n);
  const q = [[startR, startC]];
  vis[startR * n + startC] = 1;
  while (q.length) {
    const [r, c] = q.shift();
    if (r === 0) return true;
    for (const [dr, dc] of DIRS) {
      const nr = r + dr, nc = c + dc;
      if (nr >= 0 && nr < n && nc >= 0 && nc < n && !vis[nr * n + nc] && board.get(nr, nc) === RED) {
        vis[nr * n + nc] = 1;
        q.push([nr, nc]);
      }
    }
  }
  return false;
}

function bestRow3Defense(board) {
  const memo = new Map();
  const keys = ROW3_CARRIER;
  let rm0 = 0, bm0 = 0;
  for (let i = 0; i < keys.length; i++) {
    const v = board.get(keys[i][0], keys[i][1]);
    if (v === RED) rm0 |= (1 << i);
    else if (v === BLUE) bm0 |= (1 << i);
  }
  function canRedWin(rm, bm, redTurn) {
    const tmp = board.clone();
    for (let i = 0; i < keys.length; i++) {
      if (rm & (1 << i)) tmp.set(keys[i][0], keys[i][1], RED);
      else if (bm & (1 << i)) tmp.set(keys[i][0], keys[i][1], BLUE);
    }
    if (isConnectedToTop(tmp, 2, 2)) return true;
    if ((rm | bm) === (1 << keys.length) - 1) return false;
    const mk = rm + ':' + bm + ':' + (redTurn ? 1 : 0);
    if (memo.has(mk)) return memo.get(mk);
    let res = !redTurn;
    for (let i = 0; i < keys.length; i++) {
      if (!((rm | bm) & (1 << i))) {
        const v = canRedWin(redTurn ? rm | (1 << i) : rm, redTurn ? bm : bm | (1 << i), !redTurn);
        if (redTurn && v) { res = true; break; }
        if (!redTurn && !v) { res = false; break; }
      }
    }
    memo.set(mk, res);
    return res;
  }
  // Prefer E2=(1,4) or D2=(1,3) or row-0 direct win when multiple replies win
  const order = [4, 5, 6, 7, 3, 2, 1, 0];
  for (const idx of order) {
    if (!((rm0 | bm0) & (1 << idx))) {
      if (canRedWin(rm0 | (1 << idx), bm0, false)) return keys[idx];
    }
  }
  return null;
}

export const CHAPTERS = [
  {
    id: 'ch1',
    num: '第1章',
    title: 'ルールとブリッジ（2-bridge）',
    subtitle: 'なぜ石を隣に直接つなぐと負けるのか？Hex 最重要の基本形',
    render(container) {
      container.innerHTML = [
        '<div class="chapter-prose">',
        '  <h3>Hex の基本ルール（30秒でおさらい）</h3>',
        '  <ul>',
        '    <li><strong>赤（先手）</strong>は<strong>上辺と下辺</strong>を、<strong>青（後手）</strong>は<strong>左辺と右辺</strong>を自分の石でつなげば勝ちです。</li>',
        '    <li><strong>引き分けは数学的に存在しません</strong>。どちらかが必ずつながります。</li>',
        '    <li>四隅のマスは赤辺・青辺の両方に属します。特に<strong>鋭角の隅（A1 と右下隅）</strong>は隣接マスが2つしかなく弱い場所です。</li>',
        '  </ul>',
        '  <h3>絶対に覚えるべき最強の武器：ブリッジ（2-bridge）</h3>',
        '  <p>初心者が勝てない最大の理由は、<strong>自分の石をすぐ隣にべたべた並べてしまう</strong>ことです。1マスずつ進んでいる間に、相手は1マス飛ばして2倍のスピードで盤面を制圧してしまいます。</p>',
        '  <p>そこで使うのが <strong>ブリッジ（2-bridge）</strong> です。斜めに1マス飛ばした2つの石は、間に<strong>2つの共通の空きマス</strong>を持ちます。相手が片方に割り込んでも、自分がもう片方を埋めれば <strong>100% つながります</strong>。</p>',
        '</div>',
        '<div class="demo-box">',
        '  <div class="demo-header">',
        '    <span class="demo-badge">体験デモ</span>',
        '    <strong>赤のブリッジを切ってみよう（あなたは青番）</strong>',
        '    <button class="btn btn-sm" id="ch1-reset">リセット</button>',
        '  </div>',
        '  <p class="demo-desc" id="ch1-msg">赤の D2 と B3 はブリッジでつながっています。間の <strong>C2</strong> または <strong>C3</strong> をクリックして割り込んでみてください。</p>',
        '  <div class="mini-board-wrap" id="ch1-board"></div>',
        '</div>',
        '<div class="chapter-tip">',
        '  <strong>💡 鉄則：</strong>ブリッジは相手が割り込んでくるまで<strong>自分から埋める必要はありません</strong>！空いたままでも「すでにつながっている」とみなして、どんどん先の急所へ打ちましょう。',
        '</div>',
      ].join('\n');

      const boardEl = container.querySelector('#ch1-board');
      const msgEl = container.querySelector('#ch1-msg');
      let b;
      function init() {
        b = new HexBoard(5);
        b.set(1, 3, RED); // D2
        b.set(2, 1, RED); // B3
        b.turn = BLUE;
        msgEl.textContent = '赤の D2 と B3 はブリッジでつながっています。間の C2 または C3 をクリックして割り込んでみてください。';
        draw();
      }
      function draw() {
        const marks = [];
        if (b.isEmpty(1, 2)) marks.push({ r: 1, c: 2, label: 'A', color: '#1971c2', kind: 'ring' });
        if (b.isEmpty(2, 2)) marks.push({ r: 2, c: 2, label: 'B', color: '#1971c2', kind: 'ring' });
        renderHexBoard(boardEl, b, {
          hoverPlayer: BLUE,
          customMarks: marks,
          overlays: { player: RED, bridges: b.findBridges(RED) },
          onCellClick: (r, c) => {
            if ((r === 1 && c === 2) || (r === 2 && c === 2)) {
              b.set(r, c, BLUE);
              const defR = r === 1 ? 2 : 1;
              b.set(defR, 2, RED);
              msgEl.textContent = '青が ' + coordLabel(r, c) + ' に割り込みましたが、赤がすかさず ' + coordLabel(defR, 2) + ' を埋めて完全につながりました！どちらから切っても絶対に切れません。';
              draw();
            } else {
              msgEl.textContent = '間の C2（A）か C3（B）をクリックして割り込んでみてください！';
            }
          },
        });
      }
      container.querySelector('#ch1-reset').addEventListener('click', init);
      init();
    }
  },
  {
    id: 'ch2',
    num: '第2章',
    title: 'エッジテンプレート（端へのつなぎ方）',
    subtitle: '2段目・3段目・4段目から端へ100%つながる形を覚える',
    render(container) {
      container.innerHTML = [
        '<div class="chapter-prose">',
        '  <h3>端（1段目）に打つな、2段目に打て！</h3>',
        '  <p>端（赤なら1段目・最終段）は「巨大な自分の石」と同じです。だから<strong>2段目の石</strong>は、端の2マスが空いていればそれだけで<strong>端との2-bridge</strong>が完成しています。</p>',
        '  <h3>3段目テンプレート（中級者への扉）</h3>',
        '  <p>さらに強力なのが<strong>3段目の石</strong>です。黄色く塗られた8マスが空いていれば、相手がどこに邪魔をしてきても赤は必ず2段目テンプレートへ変換して上端とつながります。</p>',
        '</div>',
        '<div class="demo-grid-2">',
        '  <div class="demo-box">',
        '    <div class="demo-header">',
        '      <span class="demo-badge">2段目デモ</span>',
        '      <strong>C2 を上端から切ってみよう</strong>',
        '      <button class="btn btn-sm" id="ch2-r2-reset">リセット</button>',
        '    </div>',
        '    <p class="demo-desc" id="ch2-r2-msg">青番で C1 か D1 をクリックして邪魔してみてください。</p>',
        '    <div class="mini-board-wrap" id="ch2-r2-board"></div>',
        '  </div>',
        '  <div class="demo-box">',
        '    <div class="demo-header">',
        '      <span class="demo-badge">3段目デモ（完全AI防衛）</span>',
        '      <strong>C3 を上端から切ってみよう</strong>',
        '      <button class="btn btn-sm" id="ch2-r3-reset">リセット</button>',
        '    </div>',
        '    <p class="demo-desc" id="ch2-r3-msg">黄色マス内のどこに青を打っても、赤が最善で受け切って上端につなぎます！</p>',
        '    <div class="mini-board-wrap" id="ch2-r3-board"></div>',
        '  </div>',
        '</div>',
        '<div class="chapter-prose">',
        '  <h3>4段目の考え方</h3>',
        '  <p>4段目（中央付近）の石は、いきなり1段目を目指すのではなく、<strong>相手が邪魔してきた逆サイドの2〜3段目へブリッジで降りる</strong>ことで端とつなぎます。左右どちらにも降りられるスペースを広く保つのがコツです。</p>',
        '</div>',
      ].join('\n');

      // Demo 2a: 2nd-row template
      const r2El = container.querySelector('#ch2-r2-board');
      const r2Msg = container.querySelector('#ch2-r2-msg');
      let b2;
      function init2() {
        b2 = new HexBoard(5);
        b2.set(1, 2, RED);
        b2.turn = BLUE;
        r2Msg.textContent = '青番で C1 か D1 をクリックして邪魔してみてください。';
        draw2();
      }
      function draw2() {
        renderHexBoard(r2El, b2, {
          hoverPlayer: BLUE,
          overlays: { player: RED, edgeConnected: b2.findEdgeTemplates(RED).connected },
          onCellClick: (r, c) => {
            if (r === 0 && (c === 2 || c === 3)) {
              b2.set(r, c, BLUE);
              const defC = c === 2 ? 3 : 2;
              b2.set(0, defC, RED);
              r2Msg.textContent = '青の ' + coordLabel(r, c) + ' に対し、赤が ' + coordLabel(0, defC) + ' で上端と即座に連絡！';
              draw2();
            }
          }
        });
      }
      container.querySelector('#ch2-r2-reset').addEventListener('click', init2);
      init2();

      // Demo 2b: 3rd-row exact minimax template
      const r3El = container.querySelector('#ch2-r3-board');
      const r3Msg = container.querySelector('#ch2-r3-msg');
      let b3;
      let done3 = false;
      function init3() {
        b3 = new HexBoard(7);
        b3.set(2, 2, RED);
        b3.turn = BLUE;
        done3 = false;
        r3Msg.textContent = '黄色マス内のどこに青を打っても、赤が最善で受け切って上端につなぎます！（一番厳しいのは D1）';
        draw3();
      }
      function draw3() {
        const carrierMarks = ROW3_CARRIER.filter(([r, c]) => b3.isEmpty(r, c)).map(([r, c]) => ({ r, c, label: '', kind: 'none' }));
        renderHexBoard(r3El, b3, {
          hoverPlayer: BLUE,
          overlays: {
            player: RED,
            bridges: b3.findBridges(RED),
            edgeConnected: [{ anchor: [2, 2], edge: 'top', type: 'row3', carriers: ROW3_CARRIER }],
          },
          onCellClick: done3 ? null : (r, c) => {
            const inCarrier = ROW3_CARRIER.some(([cr, cc]) => cr === r && cc === c);
            if (!inCarrier) {
              r3Msg.textContent = '黄色いエリア（8マス）の中をクリックして割り込んでみてください！';
              return;
            }
            b3.set(r, c, BLUE);
            const reply = bestRow3Defense(b3);
            if (reply) {
              b3.set(reply[0], reply[1], RED);
              if (isConnectedToTop(b3, 2, 2)) {
                done3 = true;
                r3Msg.textContent = '赤が ' + coordLabel(reply[0], reply[1]) + ' で上端と完全につながりました！何度試しても青は止められません。';
              } else {
                r3Msg.textContent = '青 ' + coordLabel(r, c) + ' → 赤は ' + coordLabel(reply[0], reply[1]) + ' で応戦！さらに邪魔してみてください。';
              }
            }
            draw3();
          }
        });
      }
      container.querySelector('#ch2-r3-reset').addEventListener('click', init3);
      init3();
    }
  },
  {
    id: 'ch3',
    num: '第3章',
    title: 'ラダー（梯子）とラダーエスケープ',
    subtitle: '端沿いの追いかけっこで詰まないための先回り技術',
    render(container) {
      container.innerHTML = [
        '<div class="chapter-prose">',
        '  <h3>ラダー（梯子）とは？</h3>',
        '  <p>端のすぐ手前（2段目）で相手にブロックされたとき、すぐ隣へ1マスずつ横に逃げていくと、相手も1マスずつ先回りして端の隅まで追い詰められてしまいます。この追いかけっこを<strong>ラダー（梯子）</strong>と呼びます。</p>',
        '  <h3>脱出法：ラダーエスケープ ＆ ラダーブレイカー</h3>',
        '  <p>追いかけっこをそのまま続けると確実に負けます。解決策は<strong>「すぐ隣に這わず、1〜2マス先に飛び越えて受け止める石（ラダーエスケープ）を打つ」</strong>ことです。逆に相手がラダーから逃げようとしたら、その飛び先に先回りする<strong>ラダーブレイカー</strong>が必殺技になります。</p>',
        '</div>',
        '<div class="demo-box ch3-demo">',
        '  <div class="demo-header">',
        '    <span class="demo-badge">アニメーションデモ</span>',
        '    <strong>ラダーで詰む流れ と C6 への脱出</strong>',
        '  </div>',
        '  <div class="ch3-modes btn-group" role="tablist" aria-label="デモの種類">',
        '    <button class="btn btn-sm ch3-mode" data-mode="fail" id="ch3-mode-fail">失敗（ラダー）</button>',
        '    <button class="btn btn-sm ch3-mode" data-mode="escape" id="ch3-mode-escape">正解（脱出）</button>',
        '    <button class="btn btn-sm ch3-mode" data-mode="try" id="ch3-mode-try">自分で試す</button>',
        '  </div>',
        '  <div class="ch3-transport" id="ch3-transport">',
        '    <button class="btn btn-sm" id="ch3-play">⏸ 一時停止</button>',
        '    <button class="btn btn-sm" id="ch3-prev">◀ 1手戻る</button>',
        '    <button class="btn btn-sm" id="ch3-next">1手進む ▶</button>',
        '    <button class="btn btn-sm" id="ch3-restart">↺ 最初から</button>',
        '    <span class="ch3-step" id="ch3-step">Step 0 / 6</span>',
        '  </div>',
        '  <div class="ch3-transport hidden" id="ch3-try-controls">',
        '    <button class="btn btn-sm" id="ch3-try-reset">↺ 最初から</button>',
        '    <span class="ch3-step">あなたは青番です</span>',
        '  </div>',
        '  <p class="demo-desc ch3-msg" id="ch3-msg" aria-live="polite"></p>',
        '  <div class="mini-board-wrap" id="ch3-board"></div>',
        '  <div class="ch3-legend" id="ch3-legend"></div>',
        '</div>',
      ].join('\n');

      const boardEl = container.querySelector('#ch3-board');
      const msgEl = container.querySelector('#ch3-msg');
      const stepEl = container.querySelector('#ch3-step');
      const playBtn = container.querySelector('#ch3-play');
      const prevBtn = container.querySelector('#ch3-prev');
      const nextBtn = container.querySelector('#ch3-next');
      const transport = container.querySelector('#ch3-transport');
      const tryControls = container.querySelector('#ch3-try-controls');
      const legendEl = container.querySelector('#ch3-legend');

      // Coordinates (7x7): E1..E6 = (0..5, 4), D7=(6,3), E7=(6,4), F6=(5,5)
      // D6=(5,3) C7=(6,2) C6=(5,2) B7=(6,1) B6=(5,1) A7=(6,0) D5=(4,3) E5=(4,4)
      const BRIDGE = [[4, 3], [5, 3]]; // D5, D6 : carriers of C6 <-> E5
      const EDGE = [[6, 1], [6, 2]];   // B7, C7 : carriers of C6 <-> bottom edge
      const same = (a, b) => a[0] === b[0] && a[1] === b[1];
      const inList = (list, r, c) => list.some(p => p[0] === r && p[1] === c);

      const FAIL = [
        { moves: [], text: '初期局面：赤は E1–E6 と下へ伸びましたが、真下の D7・E7 を青にふさがれ、右の F6 にも青がいます。赤の番です。' },
        { moves: [[5, 3, RED]], text: '1手目 赤 D6：赤はすぐ左へ1マス逃げました。' },
        { moves: [[5, 3, RED], [6, 2, BLUE]], text: '2手目 青 C7：青が先回りして、赤の進む先の下をふさぎます。' },
        { moves: [[5, 3, RED], [6, 2, BLUE], [5, 2, RED]], text: '3手目 赤 C6：赤はさらに左へ1マス逃げます。' },
        { moves: [[5, 3, RED], [6, 2, BLUE], [5, 2, RED], [6, 1, BLUE]], text: '4手目 青 B7：青がまた先回りして下をふさぎます。' },
        { moves: [[5, 3, RED], [6, 2, BLUE], [5, 2, RED], [6, 1, BLUE], [5, 1, RED]], text: '5手目 赤 B6：赤は左へ逃げ続けますが、追いかけっこは青が先に動けています。' },
        { moves: [[5, 3, RED], [6, 2, BLUE], [5, 2, RED], [6, 1, BLUE], [5, 1, RED], [6, 0, BLUE]], text: '6手目 青 A7：左端の隅まで追い詰められました。赤が A6 に出ても下は A7 の青でふさがれていて、ラダーの負けです。' },
      ];

      const ESC = [
        { moves: [], show: '', text: '初期局面：失敗モードと同じ形です。赤はすぐ左の D6 ではなく、1マス飛ばした C6 に注目してください。' },
        { moves: [[5, 2, RED]], show: 'both', text: '1手目 赤 C6（ラダーエスケープ）！E5 とは D5・D6 の2-bridge（赤い点線）、下端とは B7・C7 の2段目連絡（緑の点線）が同時にできました。' },
        { moves: [[5, 2, RED], [5, 3, BLUE]], show: 'both', text: '変化A・2手目 青 D6：青が E5 とのブリッジの片方を切りにきました。' },
        { moves: [[5, 2, RED], [5, 3, BLUE], [4, 3, RED]], show: 'edge', text: '変化A・3手目 赤 D5：もう片方を埋めて E5 とつながりました。下端へは B7・C7 のどちらからでも出られます。' },
        { moves: [[5, 2, RED], [6, 2, BLUE]], show: 'both', text: '変化B：C6 を打った直後に戻します。今度は青が下端側の C7 をふさぎました。' },
        { moves: [[5, 2, RED], [6, 2, BLUE], [6, 1, RED]], show: 'bridge', chain: true, text: '変化B・5手目 赤 B7：もう片方から下端に届きました。E5 とのブリッジ（D5・D6）も残っているので、上端から下端までの道（黄色）が確定しています。' },
      ];

      let mode = 'fail';
      let step = 0;
      let playing = false;
      let timer = null;
      let replyTimer = null;
      let disposed = false;

      // try-out state
      let tryBoard = null;
      let tryLast = null;
      let tryDone = false;
      let tryWaiting = false;
      let pendingReply = null;

      function clearTimers() {
        pendingReply = null;
        if (timer !== null) { clearTimeout(timer); timer = null; }
        if (replyTimer !== null) { clearTimeout(replyTimer); replyTimer = null; }
      }

      function frames() { return mode === 'fail' ? FAIL : ESC; }
      function delay() { return mode === 'fail' ? 800 : 900; }

      function makeBase() {
        const b = new HexBoard(7);
        for (let r = 0; r <= 5; r++) b.set(r, 4, RED);
        b.set(6, 4, BLUE); b.set(6, 3, BLUE); b.set(5, 5, BLUE);
        return b;
      }

      // Virtual winning chain for variation B: top -> E5 =(bridge via D5/D6)= C6 -> B7 -> bottom.
      // Uses an empty carrier as a stand-in only for drawing the guaranteed path.
      function guaranteedChain(b) {
        const t = b.clone();
        const carrier = BRIDGE.find(([r, c]) => t.isEmpty(r, c));
        if (carrier) t.set(carrier[0], carrier[1], RED);
        return t.getWinningPath(RED).filter(([r, c]) => !(carrier && r === carrier[0] && c === carrier[1]));
      }

      function connectionLinks(b, show) {
        const links = [];
        const marks = [];
        if (show === 'both' || show === 'bridge') {
          if (BRIDGE.every(([r, c]) => b.isEmpty(r, c))) {
            links.push({ from: [5, 2], to: [4, 4], color: '#e03131' });
            BRIDGE.forEach(([r, c]) => marks.push({ r, c, kind: 'ring', color: '#e03131' }));
          }
        }
        if (show === 'both' || show === 'edge') {
          if (EDGE.every(([r, c]) => b.isEmpty(r, c))) {
            EDGE.forEach(([r, c]) => {
              links.push({ from: [5, 2], to: [r, c], color: '#2b8a3e' });
              marks.push({ r, c, kind: 'ring', color: '#2b8a3e' });
            });
          }
        }
        return { links, marks };
      }

      function setLegend(show) {
        if (!show) { legendEl.innerHTML = ''; return; }
        const items = [];
        if (show === 'both' || show === 'bridge') items.push('<span><i class="lg-line red"></i>E5 との2-bridge（D5・D6）</span>');
        if (show === 'both' || show === 'edge') items.push('<span><i class="lg-line green"></i>下端との2段目連絡（B7・C7）</span>');
        legendEl.innerHTML = items.join('');
      }

      function drawFrames(animate) {
        const list = frames();
        const fr = list[step];
        const b = makeBase();
        const marks = [];
        fr.moves.forEach(([r, c, p], i) => { b.set(r, c, p); marks.push({ r, c, label: String(i + 1) }); });
        const last = fr.moves.length ? [fr.moves[fr.moves.length - 1][0], fr.moves[fr.moves.length - 1][1]] : null;
        const conn = connectionLinks(b, fr.show || '');
        renderHexBoard(boardEl, b, {
          interactive: false,
          customMarks: marks.concat(conn.marks),
          links: conn.links,
          lastMove: last,
          animateLast: !!animate && !!last,
          winningPath: b.checkWinner() === RED ? b.getWinningPath(RED) : (fr.chain ? guaranteedChain(b) : []),
        });
        msgEl.textContent = fr.text;
        stepEl.textContent = 'Step ' + step + ' / ' + (list.length - 1);
        prevBtn.disabled = step === 0;
        nextBtn.disabled = step >= list.length - 1;
        setLegend(fr.show || '');
        updatePlayBtn();
      }

      function updatePlayBtn() {
        const list = frames();
        if (playing) playBtn.textContent = '⏸ 一時停止';
        else if (step >= list.length - 1) playBtn.textContent = '▶ もう一度再生';
        else playBtn.textContent = '▶ 再生';
      }

      function scheduleNext() {
        if (timer !== null) { clearTimeout(timer); timer = null; }
        if (!playing || disposed) return;
        timer = setTimeout(() => {
          timer = null;
          if (disposed || !container.isConnected) { playing = false; return; }
          const list = frames();
          if (step < list.length - 1) {
            step++;
            drawFrames(true);
          }
          if (step >= list.length - 1) {
            playing = false;
            updatePlayBtn();
            return;
          }
          scheduleNext();
        }, delay());
      }

      function startPlayback() {
        step = 0;
        playing = true;
        drawFrames(false);
        scheduleNext();
      }

      // ---- try-out (user plays Blue) ----
      function resetTry() {
        clearTimers();
        tryBoard = makeBase();
        tryBoard.set(5, 2, RED);
        tryLast = [5, 2];
        tryDone = false;
        tryWaiting = false;
        msgEl.textContent = '赤が C6 に跳んだ直後です。あなたは青。どこに打っても構いません。赤がどう受けて上下をつなぐか見てみましょう。';
        drawTry(false);
      }

      function drawTry(animate) {
        const conn = connectionLinks(tryBoard, tryDone ? '' : 'both');
        renderHexBoard(boardEl, tryBoard, {
          interactive: false,
          hoverPlayer: BLUE,
          customMarks: conn.marks,
          links: conn.links,
          lastMove: tryLast,
          animateLast: !!animate && !!tryLast,
          winningPath: tryDone ? tryBoard.getWinningPath(RED) : [],
          onCellClick: (tryDone || tryWaiting) ? null : onTryClick,
        });
        setLegend(tryDone ? '' : 'both');
      }

      function winsIfRed(r, c) {
        tryBoard.set(r, c, RED);
        const w = tryBoard._hasWin(RED);
        tryBoard.set(r, c, EMPTY);
        return w;
      }

      function redReply(blueR, blueC) {
        const b = tryBoard;
        // 1) Immediate win if available
        for (const [r, c] of b.emptyCells()) {
          if (winsIfRed(r, c)) return { cell: [r, c], why: 'win' };
        }
        // 2) Defend the bridge to E5 if Blue intruded
        if (inList(BRIDGE, blueR, blueC)) {
          const other = BRIDGE.find(p => !same(p, [blueR, blueC]));
          if (b.isEmpty(other[0], other[1])) return { cell: other, why: 'bridge' };
        }
        // 3) Defend the edge connection if Blue intruded
        if (inList(EDGE, blueR, blueC)) {
          const other = EDGE.find(p => !same(p, [blueR, blueC]));
          if (b.isEmpty(other[0], other[1])) return { cell: other, why: 'edge' };
        }
        // 4) Blue played elsewhere: secure a connection, preferring a move that completes the win
        const order = [...EDGE, ...BRIDGE].filter(([r, c]) => b.isEmpty(r, c));
        const winning = order.find(([r, c]) => winsIfRed(r, c));
        if (winning) return { cell: winning, why: 'win' };
        if (order.length) return { cell: order[0], why: inList(EDGE, order[0][0], order[0][1]) ? 'edge' : 'bridge' };
        return null;
      }

      function onTryClick(r, c) {
        if (tryDone || tryWaiting || !tryBoard.isEmpty(r, c)) return;
        tryBoard.set(r, c, BLUE);
        tryLast = [r, c];
        const reply = redReply(r, c);
        if (!reply) {
          msgEl.textContent = '青 ' + coordLabel(r, c) + '。';
          drawTry(true);
          return;
        }
        tryWaiting = true;
        pendingReply = { blue: [r, c], reply };
        msgEl.textContent = '青 ' + coordLabel(r, c) + '。赤の返しを見てみましょう…';
        drawTry(true);
        replyTimer = setTimeout(() => {
          replyTimer = null;
          if (disposed || !container.isConnected) return;
          pendingReply = null;
          const [rr, rc] = reply.cell;
          tryBoard.set(rr, rc, RED);
          tryLast = [rr, rc];
          tryWaiting = false;
          if (tryBoard.checkWinner() === RED) {
            tryDone = true;
            msgEl.textContent = '青 ' + coordLabel(r, c) + ' → 赤 ' + coordLabel(rr, rc) + '！赤が上から下までつながりました（黄色の石）。青がどこで邪魔しても、赤は C6 から必ずつながります。';
          } else if (reply.why === 'bridge') {
            msgEl.textContent = '青 ' + coordLabel(r, c) + ' → 赤 ' + coordLabel(rr, rc) + '：ブリッジのもう片方を埋めて E5 とつなぎました。続けて青を打ってみてください。';
          } else {
            msgEl.textContent = '青 ' + coordLabel(r, c) + ' → 赤 ' + coordLabel(rr, rc) + '：下端側の連絡を確保しました。続けて青を打ってみてください。';
          }
          drawTry(true);
        }, 550);
      }

      function setMode(next, autoplay) {
        clearTimers();
        playing = false;
        mode = next;
        container.querySelectorAll('.ch3-mode').forEach(btn => {
          const on = btn.dataset.mode === mode;
          btn.classList.toggle('btn-primary', on);
          btn.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        const isTry = mode === 'try';
        transport.classList.toggle('hidden', isTry);
        tryControls.classList.toggle('hidden', !isTry);
        if (isTry) {
          resetTry();
        } else if (autoplay) {
          startPlayback();
        } else {
          step = 0;
          drawFrames(false);
        }
      }

      container.querySelectorAll('.ch3-mode').forEach(btn => {
        btn.addEventListener('click', () => setMode(btn.dataset.mode, true));
      });
      playBtn.addEventListener('click', () => {
        if (mode === 'try') return;
        if (playing) {
          playing = false;
          if (timer !== null) { clearTimeout(timer); timer = null; }
          updatePlayBtn();
          return;
        }
        if (step >= frames().length - 1) step = 0;
        playing = true;
        drawFrames(false);
        scheduleNext();
      });
      prevBtn.addEventListener('click', () => {
        if (mode === 'try') return;
        playing = false;
        if (timer !== null) { clearTimeout(timer); timer = null; }
        step = Math.max(0, step - 1);
        drawFrames(false);
      });
      nextBtn.addEventListener('click', () => {
        if (mode === 'try') return;
        playing = false;
        if (timer !== null) { clearTimeout(timer); timer = null; }
        step = Math.min(frames().length - 1, step + 1);
        drawFrames(false);
      });
      container.querySelector('#ch3-restart').addEventListener('click', () => {
        if (mode === 'try') return;
        startPlayback();
      });
      container.querySelector('#ch3-try-reset').addEventListener('click', resetTry);

      // Auto-start the failure animation when Chapter 3 opens
      setMode('fail', true);

      return function dispose() {
        disposed = true;
        playing = false;
        const waiting = pendingReply;
        clearTimers();
        pendingReply = waiting;
        // If Red's reply was still pending, apply it now so the board is not left mid-move.
        if (pendingReply && tryBoard) {
          const { blue, reply } = pendingReply;
          pendingReply = null;
          tryBoard.set(reply.cell[0], reply.cell[1], RED);
          tryLast = reply.cell;
          tryWaiting = false;
          tryDone = tryBoard.checkWinner() === RED;
          msgEl.textContent = tryDone
            ? '青 ' + coordLabel(blue[0], blue[1]) + ' → 赤 ' + coordLabel(reply.cell[0], reply.cell[1]) + '！赤が上から下までつながりました（黄色の石）。'
            : '青 ' + coordLabel(blue[0], blue[1]) + ' → 赤 ' + coordLabel(reply.cell[0], reply.cell[1]) + '。続けて青を打ってみてください。';
          drawTry(false);
        }
      };
    }
  },
  {
    id: 'ch4',
    num: '第4章',
    title: '侵入・切断とダブルスレット',
    subtitle: '1手で2つの狙いを作る技術と、打ってはいけない「死んだセル」',
    render(container) {
      container.innerHTML = [
        '<div class="chapter-prose">',
        '  <h3>ダブルスレット（二重の狙い）</h3>',
        '  <p>1つの狙いだけだと相手に簡単に止められます。強い人は常に<strong>「A を止められたら B でつながる」</strong>という2つの脅威を同時に作る一手（ダブルスレット）を探します。</p>',
        '  <h3>死んだセル（Dead Cell）を見極める</h3>',
        '  <p>盤面には、赤が打っても青が打っても勝敗に一切影響しない<strong>死んだセル（Dead Cell）</strong>が存在します。代表例が<strong>相手の石に3〜4方向を囲まれた隅のマス</strong>です。死んだセルに打つと丸々1手損（パスと同じ）になるので絶対に打たないようにしましょう。</p>',
        '</div>',
        '<div class="demo-box">',
        '  <div class="demo-header">',
        '    <span class="demo-badge">体験デモ</span>',
        '    <strong>赤のダブルスレット D3 を止められる？（あなたは青番）</strong>',
        '    <button class="btn btn-sm" id="ch4-reset">リセット</button>',
        '  </div>',
        '  <p class="demo-desc" id="ch4-msg">赤が D3 に打ち、C4（C5へ連絡）と D4（E4へ連絡）のダブルスレットを仕掛けました。青番でどちらか止めてみてください。</p>',
        '  <div class="mini-board-wrap" id="ch4-board"></div>',
        '</div>',
      ].join('\n');

      const boardEl = container.querySelector('#ch4-board');
      const msgEl = container.querySelector('#ch4-msg');
      let b;
      function init() {
        b = new HexBoard(6);
        [[0,3,RED],[1,3,RED],[2,3,RED],[4,2,RED],[5,2,RED],[3,4,RED],[4,4,RED],[5,4,RED],[2,1,BLUE],[3,1,BLUE],[2,4,BLUE]].forEach(([r,c,p]) => b.set(r,c,p));
        b.turn = BLUE;
        msgEl.textContent = '赤が D3 に打ち、C4 と D4 のダブルスレットを仕掛けました。青番でどちらか止めてみてください。';
        draw();
      }
      function draw() {
        const marks = [{ r: 2, c: 3, label: '★', color: '#ffd43b' }];
        if (b.isEmpty(3, 2)) marks.push({ r: 3, c: 2, label: '1', color: '#1971c2', kind: 'ring' });
        if (b.isEmpty(3, 3)) marks.push({ r: 3, c: 3, label: '2', color: '#1971c2', kind: 'ring' });
        renderHexBoard(boardEl, b, {
          hoverPlayer: BLUE,
          customMarks: marks,
          winningPath: b.checkWinner() === RED ? b.getWinningPath(RED) : [],
          onCellClick: b.checkWinner() ? null : (r, c) => {
            if (r === 3 && (c === 2 || c === 3)) {
              b.set(r, c, BLUE);
              const winC = c === 2 ? 3 : 2;
              b.set(3, winC, RED);
              msgEl.textContent = '青が ' + coordLabel(r, c) + ' を止めても、赤がすかさず ' + coordLabel(3, winC) + ' で上下をつないで即勝利！これがダブルスレットの破壊力です。';
              draw();
            }
          }
        });
      }
      container.querySelector('#ch4-reset').addEventListener('click', init);
      init();
    }
  },
  {
    id: 'ch5',
    num: '第5章',
    title: '序盤の定跡とスワップルール（パイ・ルール）',
    subtitle: '強い初手・弱い初手をヒートマップで直感理解する',
    render(container) {
      container.innerHTML = [
        '<div class="chapter-prose">',
        '  <h3>なぜスワップルールがあるの？</h3>',
        '  <p>Hex は先手必勝のゲームです。そこで公平にするため<strong>「先手が1手目を打ったあと、後手はその1手目を自分の石として奪う（スワップ）ことができる」</strong>というパイ・ルールが使われます。</p>',
        '  <h3>スワップすべき手・すべきでない手</h3>',
        '  <ul>',
        '    <li><strong>赤いエリア（中央付近）：</strong>非常に強い初手。後手は迷わず<strong>スワップすべき</strong>です。</li>',
        '    <li><strong>青いエリア（鋭角の隅 A1・G7 や上辺・下辺の1段目）：</strong>弱い初手。後手は<strong>スワップせず</strong>中央を奪いましょう。</li>',
        '    <li><strong>中間のエリア（B2・C2・F6 など）：</strong>先手も後手も互角になりやすい、実戦的な「ちょうど良い初手」です。</li>',
        '  </ul>',
        '</div>',
        '<div class="demo-box">',
        '  <div class="demo-header">',
        '    <span class="demo-badge">ヒートマップ</span>',
        '    <strong>7×7 初手の強さマップ（マスをクリックして診断）</strong>',
        '  </div>',
        '  <p class="demo-desc" id="ch5-msg">盤面の好きなマスをクリックすると、その初手を打たれたときの「スワップ判断」を表示します。</p>',
        '  <div class="mini-board-wrap" id="ch5-board"></div>',
        '</div>',
      ].join('\n');

      const boardEl = container.querySelector('#ch5-board');
      const msgEl = container.querySelector('#ch5-msg');
      const b = new HexBoard(7);
      const heatmap = new Float32Array(49);
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 7; c++) {
          heatmap[r * 7 + c] = openingStrength(7, r, c);
        }
      }
      function draw(selected = null) {
        const marks = selected ? [{ r: selected[0], c: selected[1], label: '★', color: '#212529', kind: 'ring' }] : [];
        renderHexBoard(boardEl, b, {
          heatmap,
          customMarks: marks,
          onCellClick: (r, c) => {
            const s = heatmap[r * 7 + c];
            const pct = Math.round(s * 100);
            let verdict;
            if (s >= 0.65) verdict = '🔥 強い初手 → 後手は【スワップ推奨】！中央の主導権を奪いましょう。';
            else if (s >= 0.42) verdict = '⚖️ バランスの良い初手 → スワップしても・そのまま中央を打っても互角の勝負です。';
            else verdict = '❄️ 弱い初手 → 【スワップ不要】！そのまま中央（D4 付近）を堂々と打ちましょう。';
            msgEl.textContent = coordLabel(r, c) + '（初手強度 ' + pct + '/100）: ' + verdict;
            draw([r, c]);
          }
        });
      }
      draw();
    }
  },
  {
    id: 'ch6',
    num: '第6章',
    title: '初心者がやりがちな負けパターン集',
    subtitle: 'これだけやめれば勝率が劇的に上がる4つのNG行動',
    render(container) {
      container.innerHTML = [
        '<div class="chapter-prose">',
        '  <p>Hex で「先手でも後手でも負けてしまう」人に共通する4つのクセを、Before / After で整理しました。対局中にこれだけは避けるように意識してみてください。</p>',
        '</div>',
        '<div class="mistake-list">',
        '  <div class="mistake-card">',
        '    <h4>NG ①：自分の石のすぐ隣にべたべた並べる</h4>',
        '    <p><strong>なぜ負ける？：</strong>1手ずつしか伸びないため、2-bridge で2マスずつ跳ぶ相手に必ず先回りされて蓋をされます。</p>',
        '    <p><strong>改善策：</strong>常に「1マス飛ばした斜めの位置（2-bridge）」に打てないか最初にチェックする。</p>',
        '  </div>',
        '  <div class="mistake-card">',
        '    <h4>NG ②：序盤から1段目（端のすぐ横）に打つ</h4>',
        '    <p><strong>なぜ負ける？：</strong>1段目はすでに端に接しているので広がりがなく、相手に2段目から蓋をされて簡単に押し込まれます。</p>',
        '    <p><strong>改善策：</strong>端へつなぐときは必ず<strong>2段目</strong>に構える（両側の1段目が空いていれば100%つながる）。</p>',
        '  </div>',
        '  <div class="mistake-card">',
        '    <h4>NG ③：相手の完成したブリッジに無意味に割り込む</h4>',
        '    <p><strong>なぜ負ける？：</strong>相手がもう片方を埋めてつながるだけ。しかも相手の連絡が強化される上、自分の石が孤立しやすいです。</p>',
        '    <p><strong>改善策：</strong>完成したブリッジを切ろうとせず、<strong>ブリッジの先にある空きスペース（大局の急所）</strong>へ先回りして蓋をする。</p>',
        '  </div>',
        '  <div class="mistake-card">',
        '    <h4>NG ④：局所の戦いに夢中で中央（大局）を切られる</h4>',
        '    <p><strong>なぜ負ける？：</strong>端の1〜2マスにこだわっている間に、相手が盤面中央を貫通してゲームが終わってしまいます。</p>',
        '    <p><strong>改善策：</strong>1手打つ前に毎回<strong>「今、相手の石はあと何手で両端がつながるか？」</strong>を盤面全体で見渡す。</p>',
        '  </div>',
        '</div>',
        '<div class="demo-box">',
        '  <div class="demo-header">',
        '    <span class="demo-badge">Before / After</span>',
        '    <strong>同じ3手でもここまで違う！這う赤 vs ブリッジの赤</strong>',
        '    <div class="btn-group">',
        '      <button class="btn btn-sm" id="ch6-before">Before（直接つなぐ）</button>',
        '      <button class="btn btn-sm btn-primary" id="ch6-after">After（2-bridge 3手）</button>',
        '    </div>',
        '  </div>',
        '  <p class="demo-desc" id="ch6-msg">ボタンを押して、同じ3手で到達できる距離の圧倒的な差を見てみましょう。</p>',
        '  <div class="mini-board-wrap" id="ch6-board"></div>',
        '</div>',
      ].join('\n');

      const boardEl = container.querySelector('#ch6-board');
      const msgEl = container.querySelector('#ch6-msg');
      function showBefore() {
        const b = new HexBoard(7);
        b.set(0, 3, RED); b.set(1, 3, RED); b.set(2, 3, RED);
        msgEl.textContent = '❌ Before：3手使ってもまだ3段目（D3）までしか届いていません。下端まではまだ4マスもあります。';
        renderHexBoard(boardEl, b, { interactive: false, customMarks: [{r:0,c:3,label:'1'},{r:1,c:3,label:'2'},{r:2,c:3,label:'3'}] });
      }
      function showAfter() {
        const b = new HexBoard(7);
        b.set(1, 4, RED); b.set(3, 3, RED); b.set(5, 2, RED);
        msgEl.textContent = '✅ After：同じ3手（E2 → D4 → C6）で、上端から下端まで 100% 確定連絡（必勝）が完成しました！';
        renderHexBoard(boardEl, b, {
          interactive: false,
          customMarks: [{r:1,c:4,label:'1'},{r:3,c:3,label:'2'},{r:5,c:2,label:'3'}],
          overlays: { player: RED, bridges: b.findBridges(RED), edgeConnected: b.findEdgeTemplates(RED).connected }
        });
      }
      container.querySelector('#ch6-before').addEventListener('click', showBefore);
      container.querySelector('#ch6-after').addEventListener('click', showAfter);
      showAfter();
    }
  },
];