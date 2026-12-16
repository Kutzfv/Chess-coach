// API routes for reviews, engine access and background control.
import { Chess } from 'chess.js';
import { getSettings, setSettings, all, get } from './db.js';
import { emit } from './events.js';
import { engine, uciLineToSan } from './engine.js';
import { getReview } from './analysis.js';
import { enqueue, cancelAll, queueStatus, gameProgress, autoQueue } from './queue.js';
import { MODES } from './config.js';
import { gate } from './gate.js';

export function registerRoutes(app) {
  app.locals.afterImport = (ids) => { if (ids?.length) { emit('library', { added: ids.length }); autoQueue(ids); } };

  app.get('/api/status', (req, res) => {
    const s = getSettings();
    res.json({ paused: s.paused, mode: s.mode, engine: { busy: !!engine.busy, ...engine.describe() }, queue: queueStatus(), gate: gate.snapshot(), ai: { enabled: false, loaded: false } });
  });
  app.post('/api/control/pause', (req, res) => {
    const s = setSettings({ paused: !!req.body?.paused });
    emit('pause', { paused: s.paused }); if (!s.paused) engine.kick();
    res.json({ paused: s.paused });
  });

  app.get('/api/games/:id/review', (req, res) => {
    const id = Number(req.params.id);
    const r = getReview(id);
    if (!r) return res.status(404).json({ error: 'Game not found.' });
    res.json({ ...r, progress: gameProgress(id) });
  });
  app.post('/api/games/:id/analyze', (req, res) => {
    const id = Number(req.params.id);
    if (!get('SELECT 1 FROM games WHERE id = ?', id)) return res.status(404).json({ error: 'Game not found.' });
    enqueue([id], { front: true, force: !!req.body?.force });
    res.json({ queued: true, progress: gameProgress(id) });
  });
  app.post('/api/analyze/unreviewed', (req, res) => {
    const ids = all('SELECT id FROM games WHERE analyzed = 0 ORDER BY COALESCE(end_time, date) DESC').map((r) => r.id);
    res.json({ queued: enqueue(ids) });
  });
  app.post('/api/analyze/cancel', (req, res) => { cancelAll(); res.json({ ok: true }); });

  app.post('/api/training/retry-result', (req, res) => res.json({ ok: true })); // wired up in phase 4

  // Ask the engine about any position (used by the board: "engine lines", explore mode, retry mode).
  app.post('/api/engine/analyse', async (req, res) => {
    const { fen, multipv = 3, depth, movetime = 2500 } = req.body || {};
    try { new Chess(fen); } catch { return res.status(400).json({ error: 'That position is not valid.' }); }
    try {
      const cfg = MODES[getSettings().mode] || MODES.full;
      const r = await engine.analyse(fen, { multipv: Math.min(5, Math.max(1, multipv)), depth: Math.min(depth || cfg.depth, 20), movetime, priority: 'interactive' });
      res.json({ fen, depth: r.depth, stopped: !!r.stopped, cached: !!r.cached, terminal: !!r.terminal, best: r.best, bestSan: r.best ? uciLineToSan(fen, [r.best], 1)[0] : null,
        lines: r.lines.map((l) => ({ ...l, san: uciLineToSan(fen, l.pv, 10) })) });
    } catch (e) { res.status(503).json({ error: `The Stockfish engine isn't available: ${e.message}`, code: 'engine' }); }
  });
}
