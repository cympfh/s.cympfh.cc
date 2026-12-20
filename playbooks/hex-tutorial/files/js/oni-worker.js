// Web Worker wrapper for the oni engine. Runs search off the main thread and streams progress.
import { searchOni } from './oni-engine.js';

self.onmessage = (e) => {
  const msg = e.data || {};
  if (msg.type !== 'search') return;
  const grid = msg.grid instanceof Uint8Array ? msg.grid : Uint8Array.from(msg.grid);
  try {
    const res = searchOni(grid, msg.size, msg.player, {
      timeMs: msg.timeMs ?? 5000,
      maxPlayouts: msg.maxPlayouts ?? Infinity,
      onProgress: (p) => self.postMessage({ id: msg.id, type: 'progress', ...p }),
    });
    self.postMessage({ id: msg.id, type: 'result', result: res });
  } catch (err) {
    self.postMessage({ id: msg.id, type: 'error', message: String(err && err.message || err) });
  }
};

