// Stockfish manager. Runs the engine as a separate, low-priority process,
// limited to about half of the CPU cores, one search at a time.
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
      const threads = engineThreads(this.flavor);
      const hash = this.flavor === 'full' ? 128 : 32;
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
  constructor() { this.proc = null; this.flavor = null; this.queue = []; this.current = null; this.idleTimer = null; this.busy = false; }

  modeCfg() { const s = getSettings(); return { mode: s.mode, ...MODES[s.mode] || MODES.full }; }

  async ensure() {
    const cfg = this.modeCfg();
    const flavor = cfg.engine;
    if (this.proc && !this.proc.dead && this.flavor === flavor) return this.proc;
    this.proc?.kill();
    this.proc = new UciProcess(flavor); this.flavor = flavor;
    try { await this.proc.start(); } catch (e) { this.proc = null; throw e; }
    return this.proc;
  }

  describe() { const cfg = this.modeCfg(); return { flavor: cfg.engine, native: !!findNativeEngine(), threads: findNativeEngine() ? engineThreads('x') : engineThreads(cfg.engine), depth: cfg.depth, running: !!this.proc && !this.proc.dead }; }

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
        if (this.current?.priority === 'interactive') this.proc?.send('stop');
      } else this.queue.push(job);
      this.#pump();
    });
  }

  async #pump() {
    if (this.busy) return;
    const s = getSettings();
    const idx = this.queue.findIndex((j) => j.priority === 'interactive' || !s.paused);
    if (idx < 0) { this.#scheduleIdle(); return; }
    const [job] = this.queue.splice(idx, 1);
    this.busy = true; this.current = job; clearTimeout(this.idleTimer);
    emit('queue', { engine: 'busy' });
    try {
      const release = await gate.acquire('engine');
      try { job.resolve(await this.#search(job)); } finally { release(); }
    } catch (e) { job.reject(e); }
    this.busy = false; this.current = null;
    emit('queue', { engine: 'idle' });
    this.#pump();
  }

  async #search(job) {
    const p = await this.ensure();
    const chess = new Chess(job.fen);
    if (chess.isGameOver() || !chess.moves().length) return { fen: job.fen, depth: 0, lines: [], best: null, terminal: true };
    const white = chess.turn() === 'w';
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
    clearTimeout(this.idleTimer);
    // Free the engine's memory after 5 quiet minutes.
    this.idleTimer = setTimeout(() => { if (!this.busy && !this.queue.length) { this.proc?.kill(); this.proc = null; } }, 5 * 60 * 1000);
    this.idleTimer.unref?.();
  }
  pendingBackground() { return this.queue.filter((j) => j.priority === 'background').length; }
  kick() { this.#pump(); }
  shutdown() { clearTimeout(this.idleTimer); this.proc?.kill(); this.proc = null; }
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
