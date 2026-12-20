// Main UI Controller for Hex 道場
import { EMPTY, RED, BLUE, opponent, coordLabel, HexBoard } from './engine.js';
import { chooseAIMove, getHintAsync, analyzePlayerMoveAsync, openingStrength, coachSwapAdvice, coachCachedHint, coachRememberHint, coachDescribeMove, coachImmediateWin } from './ai.js';
import { oniSearchAsync, cancelOniSearch } from './oni-client.js';
import { renderHexBoard } from './board-svg.js';
import { CHAPTERS } from './chapters.js';
import { PUZZLES } from './puzzles.js';

const STORAGE_KEY = 'hex_tutorial_solved_v1';

function loadSolved() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

function saveSolved(set) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...set]));
  } catch {}
}

const solvedSet = loadSolved();

// ===== TAB NAVIGATION =====
function switchTab(tabId) {
  if (tabId !== 'book' && chapterDispose) { chapterDispose(); chapterDispose = null; }
  if (tabId !== 'dojo' && cancelDojoThinking()) renderDojo();
  if (tabId === 'dojo') resumeAITurnIfNeeded();
  document.querySelectorAll('.nav-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabId);
  });
  document.querySelectorAll('.tab-panel').forEach(sec => {
    sec.classList.toggle('active', sec.id === 'tab-' + tabId);
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

document.querySelectorAll('.nav-tab').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});
document.getElementById('brand-home').addEventListener('click', () => switchTab('home'));
document.querySelectorAll('[data-goto]').forEach(el => {
  el.addEventListener('click', () => switchTab(el.dataset.goto));
});

// ===== HOME DEMO BOARD =====
function renderHomeDemo() {
  const el = document.getElementById('home-demo-board');
  const b = new HexBoard(7);
  b.set(1, 4, RED);
  b.set(3, 3, RED);
  b.set(5, 2, RED);
  renderHexBoard(el, b, {
    interactive: false,
    hexRadius: 21,
    customMarks: [{ r: 1, c: 4, label: '1' }, { r: 3, c: 3, label: '2' }, { r: 5, c: 2, label: '3' }],
    overlays: { player: RED, bridges: b.findBridges(RED), edgeConnected: b.findEdgeTemplates(RED).connected },
  });
}

// ===== STRATEGY BOOK =====
let currentChapterIdx = 0;
let chapterDispose = null;

function renderBookNav() {
  const nav = document.getElementById('chapter-nav');
  nav.innerHTML = '';
  CHAPTERS.forEach((ch, idx) => {
    const btn = document.createElement('button');
    btn.className = 'chapter-btn' + (idx === currentChapterIdx ? ' active' : '');
    btn.innerHTML = '<span class="ch-num">' + ch.num + '</span>' + ch.title;
    btn.addEventListener('click', () => openChapter(idx));
    nav.appendChild(btn);
  });
}

function openChapter(idx) {
  currentChapterIdx = Math.max(0, Math.min(CHAPTERS.length - 1, idx));
  const ch = CHAPTERS[currentChapterIdx];
  document.getElementById('chapter-num').textContent = ch.num;
  document.getElementById('chapter-title').textContent = ch.title;
  document.getElementById('chapter-subtitle').textContent = ch.subtitle;
  const body = document.getElementById('chapter-body');
  if (chapterDispose) { chapterDispose(); chapterDispose = null; }
  body.innerHTML = '';
  const cleanup = ch.render(body);
  if (typeof cleanup === 'function') chapterDispose = cleanup;
  renderBookNav();
  document.getElementById('chapter-prev').disabled = currentChapterIdx === 0;
  document.getElementById('chapter-next').disabled = currentChapterIdx === CHAPTERS.length - 1;
}

document.getElementById('chapter-prev').addEventListener('click', () => openChapter(currentChapterIdx - 1));
document.getElementById('chapter-next').addEventListener('click', () => openChapter(currentChapterIdx + 1));

// ===== PUZZLES (詰Hex) =====
let pzFilter = 'all';
let currentPzId = PUZZLES[0].id;
let pzBoard = null;
let pzStep = 0;
let pzSolvedNow = false;
let pzHintCell = null;
let pzLocked = false;

function updateProgressUI() {
  const count = solvedSet.size;
  const total = PUZZLES.length;
  document.getElementById('nav-puzzle-badge').textContent = count + '/' + total;
  document.getElementById('home-puzzle-status').textContent = '進捗: ' + count + ' / ' + total + ' 問クリア →';
  document.getElementById('puzzle-progress-text').textContent = 'クリア: ' + count + ' / ' + total;
  document.getElementById('puzzle-progress-fill').style.width = Math.round((count / total) * 100) + '%';
}

function getFilteredPuzzles() {
  return pzFilter === 'all' ? PUZZLES : PUZZLES.filter(p => p.level === pzFilter);
}

function renderPuzzleList() {
  const listEl = document.getElementById('puzzle-list');
  listEl.innerHTML = '';
  const items = getFilteredPuzzles();
  items.forEach((p, idx) => {
    const btn = document.createElement('button');
    btn.className = 'pz-item' + (p.id === currentPzId ? ' active' : '');
    const done = solvedSet.has(p.id);
    btn.innerHTML = '<span>' + (idx + 1) + '. ' + p.title + '</span><span class="pz-check">' + (done ? '✅' : '○') + '</span>';
    btn.addEventListener('click', () => loadPuzzle(p.id));
    listEl.appendChild(btn);
  });
}

function setPzFeedback(kind, text) {
  const el = document.getElementById('pz-feedback');
  if (!text) {
    el.className = 'puzzle-feedback';
    el.textContent = '';
    return;
  }
  el.className = 'puzzle-feedback show ' + kind;
  el.textContent = text;
}

function loadPuzzle(id) {
  const pz = PUZZLES.find(p => p.id === id) || PUZZLES[0];
  currentPzId = pz.id;
  pzBoard = new HexBoard(pz.size);
  for (const [r, c, pl] of pz.stones) pzBoard.set(r, c, pl);
  pzBoard.turn = pz.player;
  pzStep = 0;
  pzSolvedNow = false;
  pzHintCell = null;
  pzLocked = false;

  const lvlEl = document.getElementById('pz-level');
  lvlEl.textContent = pz.levelLabel;
  lvlEl.className = 'level-pill ' + pz.level;
  document.getElementById('pz-title').textContent = pz.title;
  const turnEl = document.getElementById('pz-turn');
  turnEl.textContent = pz.player === RED ? '赤番（上下接続）' : '青番（左右接続）';
  turnEl.className = 'turn-pill ' + (pz.player === RED ? 'red' : 'blue');
  document.getElementById('pz-prompt').textContent = pz.prompt;
  setPzFeedback('', '');
  const expEl = document.getElementById('pz-explanation');
  expEl.classList.add('hidden');
  expEl.textContent = '';
  renderPuzzleList();
  drawPuzzleBoard();
}

function drawPuzzleBoard() {
  const pz = PUZZLES.find(p => p.id === currentPzId);
  const wrap = document.getElementById('pz-board');
  const win = pzBoard.checkWinner();
  renderHexBoard(wrap, pzBoard, {
    hoverPlayer: pz.player,
    hint: pzHintCell,
    winningPath: win ? pzBoard.getWinningPath(win) : [],
    overlays: pzSolvedNow ? {
      player: pz.player,
      bridges: pzBoard.findBridges(pz.player),
      edgeConnected: pzBoard.findEdgeTemplates(pz.player).connected,
    } : null,
    onCellClick: (pzSolvedNow || pzLocked) ? null : handlePuzzleClick,
  });
}

function handlePuzzleClick(r, c) {
  const pz = PUZZLES.find(p => p.id === currentPzId);
  const step = pz.steps[pzStep];
  const isCorrect = step.solutions.some(([sr, sc]) => sr === r && sc === c);
  if (!isCorrect) {
    setPzFeedback('err', '❌ ' + coordLabel(r, c) + '：' + step.wrongFeedback);
    return;
  }
  pzHintCell = null;
  pzBoard.set(r, c, pz.player);
  if (pzStep + 1 < pz.steps.length && step.reply) {
    pzLocked = true;
    setPzFeedback('ok', '⭕ 良い手です！相手の抵抗を待ちます…');
    drawPuzzleBoard();
    setTimeout(() => {
      pzBoard.set(step.reply[0], step.reply[1], opponent(pz.player));
      pzStep++;
      pzLocked = false;
      setPzFeedback('info', '相手が ' + coordLabel(step.reply[0], step.reply[1]) + ' に抵抗してきました。続けて正解を打ちましょう！');
      drawPuzzleBoard();
    }, 280);
  } else {
    pzSolvedNow = true;
    solvedSet.add(pz.id);
    saveSolved(solvedSet);
    updateProgressUI();
    renderPuzzleList();
    setPzFeedback('ok', '🎉 正解！' + coordLabel(r, c) + ' が完璧な一手です。');
    const expEl = document.getElementById('pz-explanation');
    expEl.textContent = '【解説】' + pz.explanation;
    expEl.classList.remove('hidden');
    drawPuzzleBoard();
  }
}

document.getElementById('puzzle-filters').addEventListener('click', (e) => {
  const btn = e.target.closest('.filter-btn');
  if (!btn) return;
  pzFilter = btn.dataset.level;
  document.querySelectorAll('.filter-btn').forEach(b => b.classList.toggle('active', b === btn));
  const list = getFilteredPuzzles();
  if (list.length > 0 && !list.some(p => p.id === currentPzId)) {
    loadPuzzle(list[0].id);
  } else {
    renderPuzzleList();
  }
});

document.getElementById('pz-hint').addEventListener('click', () => {
  if (pzSolvedNow) return;
  const pz = PUZZLES.find(p => p.id === currentPzId);
  const step = pz.steps[pzStep];
  pzHintCell = step.solutions[0];
  setPzFeedback('info', '💡 ヒント：' + step.hint);
  drawPuzzleBoard();
});

document.getElementById('pz-answer').addEventListener('click', () => {
  const pz = PUZZLES.find(p => p.id === currentPzId);
  pzBoard = new HexBoard(pz.size);
  for (const [r, c, pl] of pz.stones) pzBoard.set(r, c, pl);
  for (const st of pz.steps) {
    pzBoard.set(st.solutions[0][0], st.solutions[0][1], pz.player);
    if (st.reply) pzBoard.set(st.reply[0], st.reply[1], opponent(pz.player));
  }
  pzSolvedNow = true;
  pzHintCell = null;
  const ansStr = pz.steps.map(s => coordLabel(s.solutions[0][0], s.solutions[0][1])).join(' → ');
  setPzFeedback('info', '👁 解答：' + ansStr);
  const expEl = document.getElementById('pz-explanation');
  expEl.textContent = '【解説】' + pz.explanation;
  expEl.classList.remove('hidden');
  drawPuzzleBoard();
});

document.getElementById('pz-reset').addEventListener('click', () => loadPuzzle(currentPzId));
document.getElementById('pz-next').addEventListener('click', () => {
  const list = getFilteredPuzzles();
  const idx = list.findIndex(p => p.id === currentPzId);
  const next = list[(idx + 1) % list.length];
  loadPuzzle(next.id);
});

// ===== AI DOJO & REALTIME COACH =====
let dojoBoard = new HexBoard(7);
let humanPlayer = RED;
let aiLevel = 'intermediate';
let allowSwap = true;
let coachEnabled = true;
let aiThinking = false;
let dojoHintCell = null;
let coachThinking = false;
let coachToken = 0; // bumped whenever the position changes, so stale coach results are dropped
let aiToken = 0; // bumped whenever a pending AI move must be discarded
const ONI_MOVE_MS = 5000;
const ONI_HINT_MS = 4500;
const ONI_ANALYSIS_MS = 500;

function fmtNum(x) { return Math.round(x).toLocaleString('en-US'); }

// Stop any oni/coach search immediately and invalidate pending AI/coach results.
function cancelDojoThinking() {
  const wasBusy = aiThinking || coachThinking;
  cancelOniSearch();
  aiToken++;
  coachToken++;
  aiThinking = false;
  coachThinking = false;
  return wasBusy;
}

// If it is the AI's turn but the AI is not thinking (e.g. its search was cancelled by leaving the tab),
// restart the AI's turn so the game never gets stuck.
function resumeAITurnIfNeeded() {
  if (aiThinking || coachThinking) return;
  if (dojoBoard.winner !== EMPTY || dojoBoard.turn === humanPlayer) return;
  triggerAIMove();
}

function isValidAIMove(mv) {
  if (!mv || mv.error) return false;
  if (mv.swap) return dojoBoard.canSwap();
  return Number.isInteger(mv.r) && Number.isInteger(mv.c) && mv.r >= 0 && mv.c >= 0 &&
    mv.r < dojoBoard.size && mv.c < dojoBoard.size && dojoBoard.isEmpty(mv.r, mv.c);
}

// Oni decision: returns { swap } or { r, c, ... }. Swap rule is deterministic for all sizes.
async function oniDecide(timeMs, onProgress) {
  if (allowSwap && dojoBoard.canSwap()) {
    const first = dojoBoard.history[0];
    if (openingStrength(dojoBoard.size, first.r, first.c) >= 0.55) return { swap: true };
  }
  return oniSearchAsync(dojoBoard.grid, dojoBoard.size, dojoBoard.turn, { timeMs, onProgress });
}
let evalLog = []; // { ply, redProb, player, r, c, loss, bestMove, grade, swapped }
let oniStatusText = '';

function startNewDojoGame() {
  const size = parseInt(document.getElementById('dojo-size').value, 10);
  humanPlayer = parseInt(document.getElementById('dojo-color').value, 10);
  aiLevel = document.getElementById('dojo-level').value;
  allowSwap = document.getElementById('dojo-swap').checked;
  coachEnabled = document.getElementById('dojo-coach').checked;
  dojoBoard = new HexBoard(size);
  cancelOniSearch();
  aiToken++;
  aiThinking = false;
  coachThinking = false;
  coachToken++;
  dojoHintCell = null;
  evalLog = [{ ply: 0, redProb: dojoBoard.evaluateRedWinProb() }];

  document.getElementById('review-panel').classList.add('hidden');
  setCoachMessage('', '新しい対局を開始しました。まずは中央付近か2段目を意識してブリッジを組んでみましょう！');
  renderDojo();

  if (dojoBoard.turn !== humanPlayer) {
    triggerAIMove();
  }
}

function setCoachMessage(grade, text) {
  const el = document.getElementById('coach-message');
  el.className = 'coach-message' + (grade ? ' ' + grade : '');
  el.textContent = text;
}

function renderDojo() {
  const statusEl = document.getElementById('dojo-status');
  const swapBanner = document.getElementById('dojo-swap-banner');
  const coachPanel = document.getElementById('coach-panel');
  const alertEl = document.getElementById('coach-alert');

  coachPanel.classList.toggle('hidden', !coachEnabled);

  // Status text
  if (dojoBoard.winner !== EMPTY) {
    const humanWon = dojoBoard.winner === humanPlayer;
    statusEl.textContent = humanWon ? '🎉 あなたの勝ちです！' : 'AI の勝ちです（振り返りで敗着を確認しよう）';
    statusEl.className = 'status-pill ' + (humanWon ? 'win' : (dojoBoard.winner === RED ? 'red' : 'blue'));
  } else if (aiThinking && aiLevel === 'oni' && oniStatusText) {
    statusEl.textContent = oniStatusText;
    statusEl.className = 'status-pill';
  } else if (aiThinking) {
    statusEl.textContent = '🤖 AI 思考中…';
    statusEl.className = 'status-pill';
  } else if (dojoBoard.turn === humanPlayer) {
    statusEl.textContent = humanPlayer === RED ? 'あなた（赤・上下）の番です' : 'あなた（青・左右）の番です';
    statusEl.className = 'status-pill ' + (humanPlayer === RED ? 'red' : 'blue');
  } else {
    statusEl.textContent = 'AI の番です';
    statusEl.className = 'status-pill';
  }

  // Swap banner
  const showSwap = allowSwap && !aiThinking && dojoBoard.turn === humanPlayer && dojoBoard.canSwap();
  swapBanner.classList.toggle('hidden', !showSwap);

  // Coach overlays
  let overlays = null;
  if (coachEnabled) {
    const bridges = dojoBoard.findBridges(humanPlayer);
    const edgeInfo = dojoBoard.findEdgeTemplates(humanPlayer);
    const threatened = dojoBoard.findRelevantThreats(humanPlayer);
    overlays = { player: humanPlayer, bridges, threatened, edgeConnected: edgeInfo.connected };
    if (threatened.length > 0 && dojoBoard.winner === EMPTY) {
      const def = threatened[0].defense;
      alertEl.textContent = '⚠️ 切断の危機！' + coordLabel(def[0], def[1]) + ' を埋めてブリッジを守りましょう！';
      alertEl.classList.remove('hidden');
    } else {
      alertEl.classList.add('hidden');
    }
  }

  const last = dojoBoard.history.length > 0 ? dojoBoard.history[dojoBoard.history.length - 1] : null;
  const canClick = !aiThinking && !coachThinking && dojoBoard.winner === EMPTY && dojoBoard.turn === humanPlayer;

  renderHexBoard(document.getElementById('dojo-board'), dojoBoard, {
    hoverPlayer: humanPlayer,
    lastMove: last ? [last.r, last.c] : null,
    hint: dojoHintCell,
    winningPath: dojoBoard.winner ? dojoBoard.getWinningPath(dojoBoard.winner) : [],
    overlays,
    onCellClick: canClick ? handleHumanMove : null,
  });

  renderMoveHistory();
}

function renderMoveHistory() {
  const el = document.getElementById('dojo-history');
  if (dojoBoard.history.length === 0) {
    el.innerHTML = '<span class="muted">まだ手がありません</span>';
    return;
  }
  el.innerHTML = '';
  dojoBoard.history.forEach((h, idx) => {
    const chip = document.createElement('button');
    chip.className = 'move-chip ' + (h.player === RED ? 'red' : 'blue');
    chip.textContent = (idx + 1) + '. ' + (h.swapped ? 'Swap→' : '') + coordLabel(h.r, h.c);
    chip.title = 'この手まで戻る';
    chip.addEventListener('click', () => rewindToPly(idx + 1));
    el.appendChild(chip);
  });
}

function rewindToPly(targetPly) {
  if (aiThinking) cancelDojoThinking();
  coachToken++;
  coachThinking = false;
  while (dojoBoard.history.length > targetPly) {
    dojoBoard.undo();
  }
  evalLog = evalLog.slice(0, targetPly + 1);
  dojoHintCell = null;
  document.getElementById('review-panel').classList.add('hidden');
  setCoachMessage('', targetPly + '手目の局面に戻しました。ここから打ち直せます！');
  renderDojo();
  if (dojoBoard.winner === EMPTY && dojoBoard.turn !== humanPlayer) {
    triggerAIMove();
  }
}

async function handleHumanMove(r, c) {
  if (aiThinking || coachThinking || dojoBoard.winner !== EMPTY || dojoBoard.turn !== humanPlayer) return;
  const before = dojoBoard.clone();
  const token = ++coachToken;
  dojoBoard.play(r, c, humanPlayer);
  dojoHintCell = null;
  const ply = dojoBoard.history.length;
  coachThinking = true;
  const oniCoach = aiLevel === 'oni';
  setCoachMessage('', oniCoach ? '🎓 コーチが深く読んでいます…' : '🎓 コーチが読んでいます…');
  renderDojo();
  await new Promise(res => setTimeout(res, 20));
  let analysis;
  if (oniCoach) {
    analysis = await analyzeWithOni(before, r, c, humanPlayer, token);
  } else {
    analysis = await analyzePlayerMoveAsync(before, r, c, humanPlayer, { opponentLevel: aiLevel });
  }
  if (token !== coachToken || !analysis) return; // position changed meanwhile (undo / new game)
  coachThinking = false;

  evalLog.push({
    ply,
    redProb: analysis.redProbAfter,
    player: humanPlayer,
    r, c,
    loss: analysis.loss,
    bestMove: analysis.bestMove,
    grade: analysis.grade,
  });
  setCoachMessage(analysis.grade, analysis.message);
  renderDojo();

  if (dojoBoard.winner !== EMPTY) {
    showReview();
  } else {
    triggerAIMove();
  }
}


// Oni-grade coach hint (same engine as 鬼, via the Worker).
async function hintWithOni(token) {
  const player = humanPlayer;
  const swapAdvice = coachSwapAdvice(dojoBoard, player, allowSwap);
  const quickWin = coachImmediateWin(dojoBoard, player);
  if (!quickWin && swapAdvice && swapAdvice.recommended) {
    return { swap: true, recommended: true, r: null, c: null, reason: swapAdvice.reason, tag: 'swap' };
  }
  const res = await oniSearchAsync(dojoBoard.grid, dojoBoard.size, player, {
    timeMs: ONI_HINT_MS,
    onProgress: (p) => {
      if (token !== coachToken) return;
      setCoachMessage('', '🎓 コーチが深く読んでいます… ' + (p.elapsedMs / 1000).toFixed(1) + 's / 4.5s（' + fmtNum(p.playouts) + '手読み）');
    },
  });
  if (res.cancelled || token !== coachToken) return { cancelled: true };
  if (res.error || res.r < 0) return getHintAsync(dojoBoard, player, { opponentLevel: 'strong', allowSwap });
  let h;
  if (res.reason === 'win') {
    h = { r: res.r, c: res.c, reason: coordLabel(res.r, res.c) + ' に打つと今すぐ両端がつながって勝利です！', tag: 'win' };
  } else if (res.reason === 'block' || res.reason === 'lost') {
    h = { r: res.r, c: res.c, reason: '相手が次の手で勝とうとしています。' + coordLabel(res.r, res.c) + ' は絶対の受けです！', tag: 'urgent' };
  } else {
    const d = coachDescribeMove(dojoBoard, player, res.r, res.c);
    h = { r: res.r, c: res.c, reason: d.reason + '（深く読んだ結果、勝率 約' + Math.round(res.winRate * 100) + '%）', tag: d.tag };
  }
  if (swapAdvice && !swapAdvice.recommended) h.reason = swapAdvice.reason + ' ' + h.reason;
  coachRememberHint(dojoBoard, player, h);
  return h;
}

// Oni-grade move analysis: cached hint if followed, otherwise a short oni search in the Worker.
async function analyzeWithOni(before, r, c, player, token) {
  const hint = coachCachedHint(before, player);
  if (hint && hint.r === r && hint.c === c) {
    return analyzePlayerMoveAsync(before, r, c, player, { opponentLevel: aiLevel, budget: { timeBudgetMs: 1, maxIters: 1 } });
  }
  const after = before.clone();
  after.play(r, c, player);
  if (after.winner === player || before.winner !== EMPTY) {
    return analyzePlayerMoveAsync(before, r, c, player, { opponentLevel: aiLevel, budget: { timeBudgetMs: 1, maxIters: 1 } });
  }
  const res = await oniSearchAsync(before.grid, before.size, player, { timeMs: ONI_ANALYSIS_MS });
  if (res.cancelled || token !== coachToken) return null;
  let best = (res.error || res.r < 0) ? { r, c } : { r: res.r, c: res.c };
  if (hint && before.isEmpty(hint.r, hint.c)) best = { r: hint.r, c: hint.c };
  const stats = res.stats || [];
  const base = await analyzePlayerMoveAsync(before, r, c, player, { opponentLevel: aiLevel, budget: { timeBudgetMs: 1, maxIters: 1 } });
  if (token !== coachToken) return null;
  // Re-grade using oni statistics.
  const sb = stats.find(s => s.r === best.r && s.c === best.c);
  const sp = stats.find(s => s.r === r && s.c === c);
  let loss = 0;
  if (sb && sp) loss = Math.max(0, sb.winRate - sp.winRate);
  else if (sb && !sp && !(best.r === r && best.c === c)) loss = 0.1;
  if (best.r === r && best.c === c) loss = 0;
  base.loss = loss;
  base.bestMove = best;
  if (loss < 0.03) {
    if (base.grade !== 'brilliant') { base.grade = 'good'; base.message = '👍 ' + coordLabel(r, c) + ' は良い一手です（コーチの最善手とほぼ同じ評価）。'; }
  } else if (loss >= 0.12) {
    base.grade = 'blunder';
    base.message = '💦 少しもったいない手です。' + coordLabel(best.r, best.c) + ' の方が勝ちやすくなる手でした。';
  } else {
    base.grade = 'inaccuracy';
    base.message = '🤔 悪くはありませんが、' + coordLabel(best.r, best.c) + ' の方がさらに有力でした。';
  }
  return base;
}

async function triggerAIMove() {
  const token = ++aiToken;
  aiThinking = true;
  oniStatusText = aiLevel === 'oni' ? '👹 鬼が思考中… 0.0s / 5.0s（0手読み）' : '';
  renderDojo();
  // Yield one frame so status updates cleanly
  await new Promise(r => setTimeout(r, 30));
  let mv;
  if (aiLevel === 'oni') {
    mv = await oniDecide(ONI_MOVE_MS, (p) => {
      if (token !== aiToken) return;
      oniStatusText = '👹 鬼が思考中… ' + (p.elapsedMs / 1000).toFixed(1) + 's / 5.0s（' + fmtNum(p.playouts) + '手読み）';
      const st = document.getElementById('dojo-status');
      if (aiThinking) st.textContent = oniStatusText;
    });
  } else {
    mv = await chooseAIMove(dojoBoard, aiLevel, allowSwap);
  }
  if (token !== aiToken || (mv && mv.cancelled)) return; // cancelled (undo / new game / tab switch)
  // Worker failure or invalid result: fall back to the strong AI, then to the first empty cell,
  // so the AI never freezes on its turn.
  if (!isValidAIMove(mv)) {
    try {
      mv = await chooseAIMove(dojoBoard, 'strong', allowSwap);
    } catch {
      mv = null;
    }
    if (token !== aiToken) return;
    if (!isValidAIMove(mv)) {
      const empties = dojoBoard.emptyCells();
      if (empties.length === 0) { aiThinking = false; renderDojo(); return; }
      mv = { r: empties[0][0], c: empties[0][1] };
    }
  }
  aiThinking = false;
  oniStatusText = '';

  if (mv.swap) {
    dojoBoard.applySwap();
    const last = dojoBoard.history[dojoBoard.history.length - 1];
    evalLog.push({ ply: dojoBoard.history.length, redProb: dojoBoard.evaluateRedWinProb(), player: last.player, r: last.r, c: last.c, swapped: true, loss: 0 });
    setCoachMessage('good', '🔄 AI がスワップしました！初手が強かった証拠です。あなたの番です。');
  } else {
    const aiPlayer = dojoBoard.turn;
    dojoBoard.play(mv.r, mv.c, aiPlayer);
    evalLog.push({ ply: dojoBoard.history.length, redProb: dojoBoard.evaluateRedWinProb(), player: aiPlayer, r: mv.r, c: mv.c, loss: 0 });
  }
  renderDojo();
  if (dojoBoard.winner !== EMPTY) {
    showReview();
  }
}

function showReview() {
  const panel = document.getElementById('review-panel');
  panel.classList.remove('hidden');
  const chartEl = document.getElementById('review-chart');
  const misEl = document.getElementById('review-mistakes');

  const w = 360, h = 120, pad = 16;
  const pts = evalLog.map((e, i) => {
    const x = pad + (evalLog.length > 1 ? (i / (evalLog.length - 1)) * (w - pad * 2) : 0);
    const myProb = humanPlayer === RED ? e.redProb : 1 - e.redProb;
    const y = h - pad - myProb * (h - pad * 2);
    return [x, y];
  });
  const poly = pts.map(([x, y]) => x.toFixed(1) + ',' + y.toFixed(1)).join(' ');
  const area = pad + ',' + (h - pad) + ' ' + poly + ' ' + (pts[pts.length - 1][0]).toFixed(1) + ',' + (h - pad);
  const lineColor = humanPlayer === RED ? '#e03131' : '#1971c2';

  chartEl.innerHTML = [
    '<svg viewBox="0 0 ' + w + ' ' + h + '">',
    '  <line x1="' + pad + '" y1="' + (h / 2) + '" x2="' + (w - pad) + '" y2="' + (h / 2) + '" stroke="#dee2e6" stroke-dasharray="4 3"/>',
    '  <polygon points="' + area + '" fill="' + lineColor + '" opacity="0.12"/>',
    '  <polyline points="' + poly + '" fill="none" stroke="' + lineColor + '" stroke-width="2.4"/>',
    '  <text x="4" y="14" font-size="10" fill="#868e96">有利 100%</text>',
    '  <text x="4" y="' + (h - 4) + '" font-size="10" fill="#868e96">不利 0%</text>',
    '</svg>',
  ].join('');

  const mistakes = evalLog
    .filter(e => e.player === humanPlayer && (e.loss >= 0.06 || e.grade === 'blunder'))
    .sort((a, b) => b.loss - a.loss)
    .slice(0, 4);

  if (mistakes.length === 0) {
    misEl.innerHTML = '<div class="muted">大きな悪手はありませんでした！素晴らしい対局です。</div>';
  } else {
    misEl.innerHTML = '<div class="muted" style="margin-bottom:4px">もったいなかった手（クリックでその直前に戻れます）：</div>';
    mistakes.forEach(m => {
      const row = document.createElement('button');
      row.className = 'mistake-row';
      row.innerHTML = '<span><strong>' + m.ply + '手目 ' + coordLabel(m.r, m.c) + '</strong> → 推奨: ' + coordLabel(m.bestMove.r, m.bestMove.c) + '</span><span>戻って打ち直す ↩</span>';
      row.addEventListener('click', () => rewindToPly(m.ply - 1));
      misEl.appendChild(row);
    });
  }
}

// Dojo controls
document.getElementById('dojo-new').addEventListener('click', startNewDojoGame);
document.getElementById('dojo-level').addEventListener('change', () => {
  const wasBusy = cancelDojoThinking();
  aiLevel = document.getElementById('dojo-level').value;
  if (wasBusy) setCoachMessage('', 'レベルを変更しました。');
  renderDojo();
  // If it is the AI's turn, let the newly selected difficulty take over.
  resumeAITurnIfNeeded();
});
document.getElementById('dojo-coach').addEventListener('change', (e) => {
  coachEnabled = e.target.checked;
  renderDojo();
});
document.getElementById('dojo-swap-btn').addEventListener('click', () => {
  if (aiThinking || coachThinking || !dojoBoard.canSwap() || dojoBoard.turn !== humanPlayer) return;
  coachToken++;
  dojoBoard.applySwap();
  const last = dojoBoard.history[dojoBoard.history.length - 1];
  evalLog.push({ ply: dojoBoard.history.length, redProb: dojoBoard.evaluateRedWinProb(), player: humanPlayer, r: last.r, c: last.c, swapped: true, loss: 0 });
  setCoachMessage('good', '🔄 スワップしました！相手の初手を自分の石として奪いました。');
  renderDojo();
  triggerAIMove();
});
document.getElementById('dojo-hint').addEventListener('click', async () => {
  if (aiThinking || coachThinking || dojoBoard.winner !== EMPTY || dojoBoard.turn !== humanPlayer) return;
  const token = ++coachToken;
  coachThinking = true;
  const oniCoach = aiLevel === 'oni';
  setCoachMessage('', oniCoach ? '🎓 コーチが深く読んでいます… 0.0s / 4.5s' : '🎓 コーチが読んでいます…');
  renderDojo();
  await new Promise(res => setTimeout(res, 20));
  let h;
  if (oniCoach) {
    h = await hintWithOni(token);
  } else {
    h = await getHintAsync(dojoBoard, humanPlayer, { opponentLevel: aiLevel, allowSwap });
  }
  if (token !== coachToken) return;
  if (h && h.cancelled) return;
  coachThinking = false;
  if (h && h.swap) {
    dojoHintCell = null;
    setCoachMessage('good', '💡 ヒント：' + h.reason);
  } else if (h) {
    dojoHintCell = [h.r, h.c];
    setCoachMessage('good', '💡 ヒント：' + h.reason);
  }
  renderDojo();
});
document.getElementById('dojo-undo').addEventListener('click', () => {
  if (aiThinking) {
    // Cancel the AI's thinking; the human's last move is still on the board and will be undone below.
    cancelDojoThinking();
  } else if (coachThinking) {
    cancelDojoThinking();
  }
  if (dojoBoard.history.length === 0) { renderDojo(); return; }
  coachToken++;
  coachThinking = false;
  // Undo back to human's turn
  dojoBoard.undo();
  evalLog.pop();
  if (dojoBoard.history.length > 0 && dojoBoard.turn !== humanPlayer) {
    dojoBoard.undo();
    evalLog.pop();
  }
  dojoHintCell = null;
  document.getElementById('review-panel').classList.add('hidden');
  setCoachMessage('', '1手戻しました。別の手を試してみましょう！');
  renderDojo();
});
document.getElementById('dojo-review-btn').addEventListener('click', showReview);

// ===== INITIALIZE =====
renderHomeDemo();
openChapter(0);
updateProgressUI();
loadPuzzle(PUZZLES[0].id);
startNewDojoGame();