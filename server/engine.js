// Stockfish manager. Runs the engine as separate, low-priority processes (a small pool,
// together limited to about half of the CPU cores).
// Uses a native stockfish(.exe) in engine/ if you put one there; otherwise the
// WebAssembly build from the "stockfish" npm package (no download needed).
import { spawn } from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Chess } from 'chess.js';
import { ENGINE_DIR, MODES } from './config.js';
import { getSettings, get, run } from './db.js';
import { gate } from './gate.js';
import { emit } from './events.js';

const require = createRequire(import.meta.url);

export const engineThreads = (flavor) => (flavor === 'lite-single' || flavor === 'single' ? 1 : Math.max(1, Math.floor(os.cpus().length / 2)));

export function findNativeEngine() {
  try {
    const f = fs.readdirSync(ENGINE_DIR).find((n) => /^stockfish.*(\.exe)?$/i.test(n) && !/\.(txt|md|js|wasm)$/i.test(n));
    return f ? path.join(ENGINE_DIR, f) : null;
  } catch { return null; }
}

/** Parse "info ..." lines. Scores are converted to White's point of view. */
export function parseInfo(line, whiteToMove) {
  if (!line.startsWith('info ') || !/ score /.test(line) || / (lowerbound|upperbound)/.test(line)) return null;
  const t = line.split(/\s+/);
  const out = { multipv: 1, depth: 0, pv: [] };
  for (let i = 1; i < t.length; i++) {
    if (t[i] === 'depth') out.depth = Number(t[++i]);
    else if (t[i] === 'multipv') out.multipv = Number(t[++i]);
    else if (t[i] === 'nodes') out.nodes = Number(t[++i]);
    else if (t[i] === 'score') {
      const type = t[++i]; let value = Number(t[++i]);
      if (!whiteToMove) value = -value;
      out.score = { type: type === 'mate' ? 'mate' : 'cp', value };
    } else if (t[i] === 'pv') { out.pv = t.slice(i + 1); break; }
  }
  return out.score && out.pv.length ? out : null;
}

class UciProcess {
  constructor(flavor) { this.flavor = flavor; this.buf = ''; this.listeners = new Set(); this.ready = null; }
  start() {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      const native = findNativeEngine();
      try {
        this.native = !!native;
        this.proc = native ? spawn(native, [], { stdio: 'pipe' })
          : spawn(process.execPath, [require('stockfish').findEngine(this.flavor)], { stdio: 'pipe' });
      } catch (e) { return reject(new Error('Could not start the Stockfish engine: ' + e.message)); }
      this.proc.on('error', (e) => { this.dead = true; reject(new Error('Could not start the Stockfish engine: ' + e.message)); });
      this.proc.on('exit', () => { this.dead = true; this.listeners.forEach((l) => l(null)); });
      this.proc.stderr.on('data', () => {});
      this.proc.stdout.on('data', (d) => {
        this.buf += d;
        let i;
        while ((i = this.buf.indexOf('\n')) >= 0) { const l = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1); if (l) this.listeners.forEach((fn) => fn(l)); }
      });
      try { os.setPriority(this.proc.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed: fine */ }
      const threads = 1;
      const hash = this.flavor === 'full' ? 64 : 32;
      this.send('uci');
      this.waitFor((l) => l === 'uciok', 30000).then(() => {
        this.send(`setoption name Threads value ${threads}`); this.send(`setoption name Hash value ${hash}`);
        this.send('isready'); return this.waitFor((l) => l === 'readyok', 60000);
      }).then(() => resolve(this)).catch(reject);
    });
    return this.ready;
  }
  send(cmd) { this.proc?.stdin.write(cmd + '\n'); }
  waitFor(test, ms) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.listeners.delete(fn); reject(new Error('The engine did not answer in time.')); }, ms);
      const fn = (l) => { if (l === null) { clearTimeout(timer); this.listeners.delete(fn); reject(new Error('The engine stopped unexpectedly.')); } else if (test(l)) { clearTimeout(timer); this.listeners.delete(fn); resolve(l); } };
      this.listeners.add(fn);
    });
  }
  kill() { try { this.send('quit'); setTimeout(() => this.proc?.kill(), 300); } catch { /* gone */ } this.dead = true; }
}

const normFen = (fen) => fen.split(' ').slice(0, 4).join(' ');

class EngineManager {
  // A small pool of engines. A game review is hundreds of independent positions, so several
  // single-thread engines finish it much sooner than one engine working through them in turn.
  // Together they use about half of the CPU cores, like before. A live "analyse this position"
  // request gets more threads for its one search.
  constructor() { this.workers = []; this.flavor = null; this.queue = []; this.idleTimer = null; }

  get busy() { return this.workers.some((w) => w.busy); }
  modeCfg() { const s = getSettings(); return { mode: s.mode, ...MODES[s.mode] || MODES.full }; }

  /** How many engines may run at once. */
  parallelism() {
    const flavor = this.modeCfg().engine;
    let n = Math.max(1, Math.floor(os.cpus().length / 2));
    // A Full engine holds a ~100 MB network and uses about 0.75 GB in all: one per 2.5 GB of RAM, and none
    // when the PC is nearly out of free memory (engines already running are left alone).
    if (flavor === 'full' && !findNativeEngine()) n = Math.min(n, Math.max(1, Math.floor(os.totalmem() / 2 ** 30 / 2.5)), Math.max(this.workers.length, Math.floor((os.freemem() / 2 ** 30 - 1.5) / 0.75)));
    return Math.max(1, n);
  }

  #prune() { this.workers = this.workers.filter((w) => !w.proc.dead); }
  #killAll() { this.workers.forEach((w) => w.proc.kill()); this.workers = []; }

  describe() {
    const cfg = this.modeCfg(); const native = !!findNativeEngine();
    return { flavor: cfg.engine, native, threads: this.parallelism(), depth: cfg.depth, running: this.workers.some((w) => !w.proc.dead) };
  }

  /**
   * Analyse a position. priority: 'interactive' (a person is waiting) or 'background' (game reviews).
   * Returns { fen, depth, lines:[{multipv, score, pv(uci[]), depth}], best, cached }.
   */
  analyse(fen, { depth, multipv = 1, movetime = 0, priority = 'background', useCache = true } = {}) {
    const cfg = this.modeCfg();
    depth = depth || cfg.depth;
    if (useCache) {
      const row = get('SELECT result FROM eval_cache WHERE fen = ? AND depth >= ? AND multipv >= ? ORDER BY depth DESC, multipv ASC LIMIT 1', normFen(fen), movetime ? Math.min(depth, 11) : depth, multipv);
      if (row) { const r = JSON.parse(row.result); return Promise.resolve({ ...r, lines: r.lines.slice(0, multipv), fen, cached: true }); }
    }
    return new Promise((resolve, reject) => {
      const job = { fen, depth, multipv, movetime, priority, resolve, reject, useCache };
      if (priority === 'interactive') {
        // A newer interactive request replaces any waiting interactive one, and stops a running one.
        this.queue = this.queue.filter((j) => { if (j.priority === 'interactive' && j.latest) { j.resolve({ fen: j.fen, lines: [], best: null, stopped: true }); return false; } return true; });
        job.latest = true;
        this.queue.unshift(job);
        for (const w of this.workers) if (w.current?.priority === 'interactive') w.proc.send('stop');
      } else this.queue.push(job);
      this.#pump();
    });
  }

  #pump() {
    const s = getSettings();
    const flavor = this.modeCfg().engine;
    this.#prune();
    if (this.flavor !== flavor) { // the mode changed: let running searches finish, then start fresh engines
      if (this.busy) return;
      this.#killAll(); this.flavor = flavor;
    }
    const max = this.parallelism();
    const liveRunning = this.workers.some((w) => w.current?.priority === 'interactive'); // it uses extra threads: background work waits
    for (;;) {
      const idx = this.queue.findIndex((j) => j.priority === 'interactive' || (!s.paused && !liveRunning));
      if (idx < 0) break;
      let w = this.workers.find((x) => !x.busy);
      if (!w && this.workers.length < max) { w = { proc: new UciProcess(flavor), busy: false, current: null, threads: 1 }; this.workers.push(w); }
      if (!w) break;
      const [job] = this.queue.splice(idx, 1);
      this.#run(w, job);
    }
    if (!this.busy) this.#scheduleIdle();
  }

  async #run(w, job) {
    w.busy = true; w.current = job; clearTimeout(this.idleTimer); clearTimeout(this.trimTimer);
    emit('queue', { engine: 'busy' });
    try {
      const release = await gate.acquire('engine');
      try { job.resolve(await this.#search(w, job)); } finally { release(); }
    } catch (e) { job.reject(e); }
    w.busy = false; w.current = null;
    if (!this.busy) emit('queue', { engine: 'idle' });
    this.#pump();
  }

  async #search(w, job) {
    const p = w.proc;
    try { await p.start(); } catch (e) { p.kill(); throw e; } // a dead engine is dropped by the next #pump
    const chess = new Chess(job.fen);
    if (chess.isGameOver() || !chess.moves().length) return { fen: job.fen, depth: 0, lines: [], best: null, terminal: true };
    const white = chess.turn() === 'w';
    const threads = job.priority === 'interactive' ? engineThreads(this.flavor) : 1;
    if (w.threads !== threads) { p.send(`setoption name Threads value ${threads}`); p.send('isready'); await p.waitFor((l) => l === 'readyok', 60000); w.threads = threads; }
    p.send('ucinewgame'); p.send(`setoption name MultiPV value ${job.multipv}`);
    p.send(`position fen ${job.fen}`);
    const lines = new Map();
    let best = null;
    const done = p.waitFor((l) => {
      const info = parseInfo(l, white);
      if (info) { const prev = lines.get(info.multipv); if (!prev || info.depth >= prev.depth) lines.set(info.multipv, info); }
      const m = /^bestmove\s+(\S+)/.exec(l);
      if (m) { best = m[1] === '(none)' ? null : m[1]; return true; }
      return false;
    }, 120000);
    p.send(job.movetime ? `go depth ${job.depth} movetime ${job.movetime}` : `go depth ${job.depth}`);
    await done;
    const out = [...lines.values()].sort((a, b) => a.multipv - b.multipv).map(({ multipv, score, pv, depth }) => ({ multipv, score, pv, depth }));
    const result = { fen: job.fen, depth: out[0]?.depth || 0, lines: out, best: best || out[0]?.pv[0] || null };
    if (job.useCache && out.length >= Math.min(job.multipv, new Chess(job.fen).moves().length) && out[0].depth >= Math.min(job.depth, 10)) {
      run('INSERT OR REPLACE INTO eval_cache(fen, depth, multipv, engine, result) VALUES (?,?,?,?,?)', normFen(job.fen), out[0].depth, job.multipv, this.flavor, JSON.stringify({ depth: result.depth, lines: out, best: result.best }));
    }
    return result;
  }

  #scheduleIdle() {
    clearTimeout(this.idleTimer); clearTimeout(this.trimTimer);
    // Soon after the work stops keep just one engine warm, so the AI model is not squeezed by idle engines.
    this.trimTimer = setTimeout(() => { if (!this.busy && !this.queue.length) { const keep = this.workers.find((w) => !w.proc.dead); this.workers.filter((w) => w !== keep).forEach((w) => w.proc.kill()); this.workers = keep ? [keep] : []; } }, 30 * 1000);
    this.trimTimer.unref?.();
    // Free the engines' memory after 5 quiet minutes.
    this.idleTimer = setTimeout(() => { if (!this.busy && !this.queue.length) this.#killAll(); }, 5 * 60 * 1000);
    this.idleTimer.unref?.();
  }
  pendingBackground() { return this.queue.filter((j) => j.priority === 'background').length; }
  kick() { this.#pump(); }
  shutdown() { clearTimeout(this.idleTimer); clearTimeout(this.trimTimer); this.#killAll(); }
}

export const engine = new EngineManager();

/** Convert a UCI line to SAN from a FEN (stops at the first illegal move). */
export function uciLineToSan(fen, ucis, max = 12) {
  const c = new Chess(fen); const out = [];
  for (const u of ucis.slice(0, max)) {
    try { const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); out.push(m.san); } catch { break; }
  }
  return out;
}
