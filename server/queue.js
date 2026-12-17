// Background review queue: one game at a time, newest first, pausable.
import { get, getSettings } from './db.js';
import { analyzeGame } from './analysis.js';
import { emit, bus } from './events.js';
import { engine } from './engine.js';
import { prepareForEngine } from './ai.js';

const waiting = [];
let running = null; let abort = false; let looping = false;
const errors = new Map();

export function enqueue(ids, { front = false, force = false } = {}) {
  let n = 0;
  for (const id of ids) {
    if (running?.id === id || waiting.some((w) => w.id === id)) continue;
    const g = get('SELECT id, analyzed, white, black, opponent FROM games WHERE id = ?', id);
    if (!g || (g.analyzed && !force)) continue;
    errors.delete(id);
    const job = { id, label: g.opponent ? `vs ${g.opponent}` : `${g.white} vs ${g.black}` };
    if (front) waiting.unshift(job); else waiting.push(job);
    n++;
  }
  if (n) { emit('queue', { waiting: waiting.length }); loop(); }
  return n;
}
export function cancelAll() { waiting.length = 0; abort = true; emit('queue', { waiting: 0 }); }
export const queueStatus = () => ({ running: running ? { ...running } : null, waiting: waiting.length, errors: Object.fromEntries(errors) });
export const gameProgress = (id) => (running?.id === id ? { state: 'running', done: running.done, total: running.total } : waiting.some((w) => w.id === id) ? { state: 'queued', position: waiting.findIndex((w) => w.id === id) + 1 } : errors.has(id) ? { state: 'error', message: errors.get(id) } : null);

async function loop() {
  if (looping) return; looping = true;
  while (waiting.length) {
    while (getSettings().paused) await new Promise((r) => setTimeout(r, 1000));
    const job = waiting.shift();
    running = { ...job, done: 0, total: 1 }; abort = false;
    await prepareForEngine().catch(() => {});
    emit('analysis', { gameId: job.id, stage: 'start' });
    try {
      await analyzeGame(job.id, { onProgress: (p) => { if (running?.id !== job.id) return; running.done = p.done; running.total = p.total; emit('analysis', { gameId: job.id, ...p }); }, shouldAbort: () => abort });
      emit('analysis', { gameId: job.id, stage: 'finished' });
    } catch (e) {
      if (e.message !== 'cancelled') { console.warn(`Review of game ${job.id} failed:`, e.message); errors.set(job.id, e.message); emit('analysis', { gameId: job.id, stage: 'error', message: e.message }); }
    }
    running = null;
  }
  looping = false; emit('queue', { waiting: 0 });
}

/** Called after games are imported: review the newest few automatically. */
export function autoQueue(addedIds) {
  const s = getSettings();
  if (!s.autoAnalyze || !addedIds?.length) return;
  const newest = [...addedIds].sort((a, b) => b - a).slice(0, s.autoAnalyzeLimit);
  enqueue(newest);
}
