// API routes for reviews, engine access and background control.
import { Chess } from 'chess.js';
import { getSettings, setSettings, all, get } from './db.js';
import { emit } from './events.js';
import { engine, uciLineToSan } from './engine.js';
import { getReview } from './analysis.js';
import { enqueue, cancelAll, queueStatus, gameProgress, autoQueue } from './queue.js';
import { MODES } from './config.js';
import { gate } from './gate.js';
import { onAnalyzed } from './analysis.js';
import { rebuildProfile, getProfile, patchItem, addMemory, recordAdvice, backupNow, exportData, wipeProfile, wipeEverything } from './profile.js';
import { run } from './db.js';
import { loadDrills, puzzlesFromGame, answerPuzzle, buildSession, trainingSummary, DRILL_THEMES } from './training.js';
import { dashboard } from './stats.js';
import { nextPuzzle, checkMove, hintFor, solutionFrom } from './puzzlebank.js';
import { aiStatus, ask, unloadModel, startPull, pullState, history as chatHistory, clearHistory, activeModel } from './ai.js';
import { hardwareReport } from './hardware.js';
loadDrills();
import path from 'node:path';

onAnalyzed(async (gameId) => {
  rebuildProfile(); puzzlesFromGame(gameId);
  const a = get('SELECT summary FROM analyses WHERE game_id = ?', gameId);
  const g = get('SELECT my_color FROM games WHERE id = ?', gameId);
  if (a && g?.my_color) recordAdvice(gameId, JSON.parse(a.summary).lessons?.practice);
  emit('profile', {});
});

export function registerRoutes(app) {
  app.locals.afterImport = (ids) => { if (ids?.length) { emit('library', { added: ids.length }); autoQueue(ids); } };

  app.get('/api/status', async (req, res) => {
    const s = getSettings();
    res.json({ paused: s.paused, mode: s.mode, engine: { busy: !!engine.busy, ...engine.describe() }, queue: queueStatus(), gate: gate.snapshot(), ai: await aiStatus() });
  });
  // ---- Hardware, modes and the local AI
  app.get('/api/hardware', async (req, res) => res.json(await hardwareReport()));
  app.get('/api/ai/status', async (req, res) => res.json(await aiStatus({ fresh: true })));
  app.post('/api/ai/unload', async (req, res) => res.json({ ok: await unloadModel() }));
  app.post('/api/ai/pull', (req, res) => {     // only after the browser has shown the size and the person said yes
    const model = String(req.body?.model || '').trim();
    if (!req.body?.confirm) return res.status(400).json({ error: 'Downloads need your confirmation first.' });
    if (!/^[\w.\-:\/]{1,80}$/.test(model)) return res.status(400).json({ error: 'That model name does not look right.' });
    res.json(startPull(model));
  });
  app.get('/api/ai/pull', (req, res) => res.json(pullState() || { done: true }));
  app.get('/api/coach/history', (req, res) => res.json({ messages: chatHistory() }));
  app.delete('/api/coach/history', (req, res) => { clearHistory(); res.json({ ok: true }); });
  app.post('/api/coach/chat', async (req, res) => {
    const q = String(req.body?.message || '').trim().slice(0, 2000);
    if (!q) return res.status(400).json({ error: 'Type a question first.' });
    res.set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' }); res.flushHeaders?.();
    const send = (o) => { if (!res.writableEnded) res.write(JSON.stringify(o) + '\n'); };
    try { await ask(q, send); } catch (e) { send({ type: 'error', code: e.code || 'error', message: e.message, model: e.model }); }
    res.end();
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

  // ---- Profile & memory
  app.get('/api/profile', (req, res) => res.json(getProfile({ includeHidden: req.query.hidden === '1' })));
  app.post('/api/profile/rebuild', (req, res) => res.json(rebuildProfile()));
  app.patch('/api/profile/items/:id', (req, res) => res.json({ ok: patchItem(Number(req.params.id), req.body || {}) }));
  app.delete('/api/profile/items/:id', (req, res) => res.json({ ok: patchItem(Number(req.params.id), { status: 'deleted' }) }));
  app.post('/api/memory', (req, res) => {
    const { kind, text } = req.body || {};
    if (!['goal', 'preference', 'note'].includes(kind) || !String(text || '').trim()) return res.status(400).json({ error: 'Write something to remember.' });
    res.json({ id: addMemory(kind, text, 'user') });
  });
  app.patch('/api/memory/:id', (req, res) => { if (typeof req.body?.text === 'string') run('UPDATE memory SET text = ? WHERE id = ?', req.body.text.slice(0, 1000), Number(req.params.id)); if (req.body?.pinned !== undefined) run('UPDATE memory SET pinned = ? WHERE id = ?', req.body.pinned ? 1 : 0, Number(req.params.id)); res.json({ ok: true }); });
  app.delete('/api/memory/:id', (req, res) => { run('DELETE FROM memory WHERE id = ?', Number(req.params.id)); res.json({ ok: true }); });
  app.post('/api/data/backup', (req, res) => { try { const f = backupNow(); res.json({ file: f, name: path.basename(f) }); } catch (e) { res.status(500).json({ error: 'Backup failed: ' + e.message }); } });
  app.get('/api/data/export', (req, res) => { res.set({ 'Content-Disposition': 'attachment; filename="chess-coach-export.json"', 'Content-Type': 'application/json' }); res.send(JSON.stringify(exportData({ withPgn: req.query.pgn === '1' }), null, 2)); });
  app.post('/api/data/wipe-profile', (req, res) => { wipeProfile(); res.json({ ok: true }); });
  app.post('/api/data/wipe-everything', (req, res) => { if (req.body?.confirm !== 'DELETE') return res.status(400).json({ error: 'Type DELETE to confirm.' }); wipeEverything(); res.json({ ok: true }); });

  // ---- Training & dashboard
  app.get('/api/training/summary', (req, res) => res.json(trainingSummary()));
  app.get('/api/training/session', (req, res) => res.json(buildSession({ theme: String(req.query.theme || 'mix'), minutes: req.query.minutes ? Math.min(60, Math.max(1, Number(req.query.minutes))) : undefined })));
  app.post('/api/training/answer', (req, res) => {
    const b = req.body || {}; const r = answerPuzzle(Number(b.puzzleId), { answer: b.answer, seconds: Number(b.seconds) || 0, hintsUsed: Number(b.hintsUsed) || 0 });
    if (!r) return res.status(404).json({ error: 'That puzzle no longer exists.' }); res.json(r);
  });
  // Endless puzzles (Lichess puzzle bank). Answers are checked here so the browser never sees them early.
  // next puzzle is a POST because it records the puzzle as seen (every write needs the X-ChessCoach header)
  app.post('/api/puzzles/next', (req, res) => { const p = nextPuzzle(String(req.body?.band || 'any')); p ? res.json(p) : res.status(404).json({ error: 'The puzzle bank is missing. Run: node scripts/build-puzzle-bank.js (see README).' }); });
  app.post('/api/puzzles/check', (req, res) => { const b = req.body || {}; const r = checkMove(b.id, Number(b.step), b.move); r ? res.json(r) : res.status(400).json({ error: 'Unknown puzzle or move.' }); });
  app.post('/api/puzzles/hint', (req, res) => { const b = req.body || {}; const r = hintFor(b.id, Number(b.step), Number(b.level) || 1); r ? res.json(r) : res.status(400).json({ error: 'Unknown puzzle.' }); });
  app.post('/api/puzzles/solution', (req, res) => { const b = req.body || {}; const r = solutionFrom(b.id, Number(b.step)); r ? res.json(r) : res.status(400).json({ error: 'Unknown puzzle.' }); });
  app.post('/api/training/retry-result', (req, res) => {   // a mistake you re-solved in review mode counts toward today's practice
    const { gameId, ply, ok } = req.body || {}; const p = get('SELECT id FROM puzzles WHERE game_id = ? AND ply = ?', Number(gameId), Number(ply));
    if (p && ok) { const pr = get('SELECT box FROM puzzle_progress WHERE puzzle_id = ?', p.id); run(`INSERT INTO puzzle_progress (puzzle_id, box, due) VALUES (?,?,date('now','+1 day')) ON CONFLICT(puzzle_id) DO UPDATE SET box = MAX(box, 1), due = date('now','+1 day')`, p.id, pr ? pr.box : 1); }
    res.json({ ok: true });
  });
  app.get('/api/home', (req, res) => {
    const t = trainingSummary(); const P = getProfile();
    const top = P.sections.weaknesses.slice().sort((a, b) => (b.data.weightedShare ?? 0) - (a.data.weightedShare ?? 0))[0] || null;
    const c = get("SELECT COUNT(*) total, SUM(analyzed) analyzed FROM games WHERE my_color IS NOT NULL");
    const last = get("SELECT id, opponent, result, opening, date, accuracy, blunders, analyzed FROM games WHERE my_color IS NOT NULL ORDER BY COALESCE(end_time, date) DESC, id DESC LIMIT 1");
    res.json({ training: { streak: t.streak, due: t.due, solvedToday: t.today.solved, goal: t.goalSolved, doneToday: t.doneToday, minutes: t.goalMinutes, puzzles: t.blunders.total + t.themes.reduce((a, x) => a + x.total, 0) },
      focus: top && { id: top.id, title: top.title, detail: top.detail, drill: top.data.drill, trend: top.trend, evidence: top.evidence.slice(0, 2) },
      games: { total: c.total, analyzed: c.analyzed || 0, unreviewed: c.total - (c.analyzed || 0) }, last, goals: P.memory.filter((m) => m.kind === 'goal').slice(0, 3) });
  });
  app.get('/api/stats', (req, res) => res.json(dashboard({ tc: req.query.tc || '' })));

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
