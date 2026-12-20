// Main-thread client for the oni Web Worker: one search at a time, cancellable instantly.
import { searchOni } from './oni-engine.js';

let worker = null;
let seq = 0;
let current = null; // { id, resolve, onProgress }

function ensureWorker() {
  if (worker) return worker;
  if (typeof Worker === 'undefined') return null;
  try {
    worker = new Worker(new URL('./oni-worker.js', import.meta.url), { type: 'module' });
  } catch {
    worker = null;
    return null;
  }
  worker.onmessage = (e) => {
    const m = e.data || {};
    if (!current || m.id !== current.id) return; // stale
    if (m.type === 'progress') {
      if (current.onProgress) current.onProgress(m);
    } else if (m.type === 'result') {
      const c = current; current = null;
      c.resolve({ ...m.result, cancelled: false });
    } else if (m.type === 'error') {
      const c = current; current = null;
      c.resolve({ error: m.message, cancelled: false });
    }
  };
  worker.onerror = () => {
    if (current) { const c = current; current = null; c.resolve({ error: 'worker', cancelled: false }); }
    if (worker) { worker.terminate(); worker = null; }
  };
  return worker;
}

// Start a search. Resolves with the result, or { cancelled: true } if cancelled.
export function oniSearchAsync(grid, size, player, options = {}) {
  cancelOniSearch();
  const id = ++seq;
  const timeMs = options.timeMs ?? 5000;
  const w = ensureWorker();
  return new Promise((resolve) => {
    if (!w) {
      // Fallback: run on the main thread (no Worker support).
      current = { id, resolve, onProgress: options.onProgress };
      setTimeout(() => {
        if (!current || current.id !== id) return;
        const res = searchOni(grid, size, player, { timeMs, onProgress: options.onProgress });
        if (!current || current.id !== id) return;
        current = null;
        resolve({ ...res, cancelled: false });
      }, 20);
      return;
    }
    current = { id, resolve, onProgress: options.onProgress };
    w.postMessage({ type: 'search', id, grid: Array.from(grid), size, player, timeMs });
  });
}

// Terminate any running search immediately. The pending promise resolves with { cancelled: true }.
export function cancelOniSearch() {
  if (worker) { worker.terminate(); worker = null; }
  if (current) { const c = current; current = null; c.resolve({ cancelled: true }); }
}

export function isOniSearching() {
  return current !== null;
}

