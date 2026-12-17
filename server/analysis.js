// Reviews one game with Stockfish: evaluates every position, labels every move,
// computes accuracy and turning points, then stores it all in the database.
import { Chess } from 'chess.js';
import { get, all, run, tx, getSettings } from './db.js';
import { engine, uciLineToSan } from './engine.js';
import { parseGame } from './pgn.js';
import { MODES } from './config.js';
import { winPercent, labelFor, moveAccuracy, gameAccuracy } from '../shared/scoring.js';
import { phaseOf } from '../shared/boardlogic.js';
import { explainMoves } from './coach/explain.js';
import { emit } from './events.js';

const afterHooks = [];
export const onAnalyzed = (fn) => afterHooks.push(fn);

const TERMINAL_MATE = (whiteToMove) => ({ type: 'cp', value: whiteToMove ? -1000 : 1000, terminal: 'mate' });

/** Score of a finished position (or null if the game goes on). From White's point of view. */
function terminalScore(fen) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return TERMINAL_MATE(c.turn() === 'w');
  if (c.isDraw() || c.isStalemate() || c.isInsufficientMaterial() || c.isThreefoldRepetition()) return { type: 'cp', value: 0, terminal: 'draw' };
  return null;
}
/** Run fn(item, index) for every item with up to `limit` in flight at once; stops handing out work after the first failure. */
async function forEachParallel(items, limit, fn) {
  let next = 0, failed = false;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (!failed && next < items.length) {
      const i = next++;
      try { await fn(items[i], i); } catch (e) { failed = true; throw e; }
    }
  }));
}
const whiteWin = (score) => winPercent(score);                 // White's win chance
const moverWin = (score, color) => (color === 'white' ? whiteWin(score) : 100 - whiteWin(score));

export async function analyzeGame(gameId, { onProgress, shouldAbort } = {}) {
  const g = get('SELECT * FROM games WHERE id = ?', gameId);
  if (!g) throw new Error('Game not found.');
  const settings = getSettings();
  const cfg = { mode: settings.mode, ...(MODES[settings.mode] || MODES.full) };
  const parsed = parseGame(g.pgn, { username: settings.username });
  const mine = g.my_color;
  const fens = [parsed.startFen, ...parsed.plies.map((p) => p.fenAfter)];

  // ---- 1. evaluate every position once
  // The positions are independent, so the engine pool works on several at the same time.
  const pos = new Array(fens.length); let doneCount = 0;
  await forEachParallel(fens, engine.parallelism(), async (fen, i) => {
    if (shouldAbort?.()) throw new Error('cancelled');
    const term = terminalScore(fen);
    if (term) pos[i] = { score: term, lines: [], best: null };
    else {
      const r = await engine.analyse(fen, { depth: cfg.depth, movetime: cfg.movetime, multipv: 1, priority: 'background' });
      pos[i] = { score: r.lines[0]?.score || { type: 'cp', value: 0 }, lines: r.lines, best: r.best };
    }
    onProgress?.({ done: ++doneCount, total: fens.length + 1, stage: 'positions' });
  });

  // ---- 2. label every move
  const rows = parsed.plies.map((p, idx) => {
    const before = pos[idx], after = pos[idx + 1];
    const winBefore = moverWin(before.score, p.color), winAfter = moverWin(after.score, p.color);
    const winLoss = Math.max(0, winBefore - winAfter);
    const label = labelFor(winLoss, before.best === p.uci);
    return {
      ply: p.ply, color: p.color, san: p.san, uci: p.uci, fenBefore: p.fenBefore, fenAfter: p.fenAfter,
      evalBefore: before.score, evalAfter: after.score, winBefore, winAfter, winLoss, label,
      accuracy: moveAccuracy(winBefore, winAfter), bestUci: before.best, linesBefore: before.lines, pvAfter: after.lines[0]?.pv || [],
      phase: phaseOf(p.ply, p.fenBefore), clock: p.clock, spent: p.spent,
    };
  });

  // ---- 3. second opinions (several lines) where a player went wrong, so we can suggest alternatives
  const study = mine ? rows.filter((r) => r.color === mine) : rows;
  await forEachParallel(study.filter((r) => r.label === 'inaccuracy' || r.label === 'mistake' || r.label === 'blunder'), engine.parallelism(), async (r) => {
    if (shouldAbort?.()) throw new Error('cancelled');
    const res = await engine.analyse(r.fenBefore, { depth: cfg.depth, movetime: cfg.movetime * 2, multipv: cfg.multipv, priority: 'background' });
    if (res.lines.length) r.linesBefore = res.lines;
  });
  onProgress?.({ done: fens.length, total: fens.length + 1, stage: 'explaining' });

  // ---- 4. explanations (board logic + Stockfish lines)
  const { byPly, lessons } = explainMoves({ game: g, parsed, rows, mine });

  // ---- 5. summary
  const counts = { white: {}, black: {} };
  const accs = { white: [], black: [] };
  for (const r of rows) { counts[r.color][r.label] = (counts[r.color][r.label] || 0) + 1; accs[r.color].push(r.accuracy); }
  const W = pos.map((p) => whiteWin(p.score));
  const swings = rows.map((r, i) => ({ ply: r.ply, swing: Math.abs(W[i + 1] - W[i]), color: r.color, label: r.label, san: r.san, from: Math.round(W[i]), to: Math.round(W[i + 1]) }))
    .sort((a, b) => b.swing - a.swing);
  const turning = [];
  for (const s of swings) { if (s.swing < 6) break; if (turning.every((t) => Math.abs(t.ply - s.ply) >= 4)) turning.push(s); if (turning.length === 3) break; }
  turning.sort((a, b) => a.ply - b.ply);
  const summary = {
    accuracy: { white: gameAccuracy(accs.white), black: gameAccuracy(accs.black) }, counts, turningPoints: turning,
    winSeries: W.map((v) => Math.round(v * 10) / 10), lessons,
    engine: { mode: cfg.mode, flavor: cfg.engine, depth: cfg.depth },
  };

  // ---- 6. save
  const myAcc = mine ? summary.accuracy[mine] : null;
  const myCounts = mine ? counts[mine] : null;
  tx(() => {
    run('DELETE FROM moves WHERE game_id = ?', gameId);
    const ins = `INSERT INTO moves (game_id, ply, color, san, uci, fen_before, fen_after, eval_before, eval_after, best_uci, best_san, win_before, win_after, win_loss, label, accuracy, phase, clock, spent, explain, lines)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`;
    for (const r of rows) {
      const bestSan = r.bestUci ? uciLineToSan(r.fenBefore, [r.bestUci], 1)[0] : null;
      const lines = (r.linesBefore || []).map((l) => ({ score: l.score, pv: l.pv.slice(0, 10), san: uciLineToSan(r.fenBefore, l.pv, 8), depth: l.depth }));
      run(ins, gameId, r.ply, r.color, r.san, r.uci, r.fenBefore, r.fenAfter, JSON.stringify(r.evalBefore), JSON.stringify(r.evalAfter), r.bestUci, bestSan,
        r.winBefore, r.winAfter, r.winLoss, r.label, r.accuracy, r.phase, r.clock, r.spent, byPly[r.ply] ? JSON.stringify(byPly[r.ply]) : null, JSON.stringify(lines));
    }
    run('UPDATE games SET analyzed = 1, accuracy = ?, blunders = ?, mistakes = ?, inaccuracies = ? WHERE id = ?', myAcc, myCounts ? myCounts.blunder || 0 : null, myCounts ? myCounts.mistake || 0 : null, myCounts ? myCounts.inaccuracy || 0 : null, gameId);
    run('INSERT INTO analyses (game_id, mode, engine, depth, summary) VALUES (?,?,?,?,?) ON CONFLICT(game_id) DO UPDATE SET mode=excluded.mode, engine=excluded.engine, depth=excluded.depth, summary=excluded.summary, created_at=datetime(\'now\')',
      gameId, cfg.mode, cfg.engine, cfg.depth, JSON.stringify(summary));
  });
  onProgress?.({ done: fens.length + 1, total: fens.length + 1, stage: 'done' });
  for (const fn of afterHooks) { try { await fn(gameId); } catch (e) { console.warn('After-analysis step failed:', e.message); } }
  return summary;
}

/** Everything the review screen needs. */
export function getReview(gameId) {
  const game = get('SELECT * FROM games WHERE id = ?', gameId);
  if (!game) return null;
  const a = get('SELECT * FROM analyses WHERE game_id = ?', gameId);
  if (!a) { // not reviewed yet: still let the board replay the game
    let plain = [];
    try { plain = parseGame(game.pgn, { username: getSettings().username }).plies.map((p) => ({ ply: p.ply, color: p.color, san: p.san, uci: p.uci, fen_before: p.fenBefore, fen_after: p.fenAfter, clock: p.clock, spent: p.spent, label: null, lines: [], explain: null })); } catch { /* unreadable */ }
    return { game: { ...game, tags: all('SELECT tag FROM tags WHERE game_id = ?', gameId).map((t) => t.tag) }, analyzed: false, summary: null, moves: plain, startFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' };
  }
  const moves = all('SELECT * FROM moves WHERE game_id = ? ORDER BY ply', gameId).map((m) => ({
    ...m, eval_before: JSON.parse(m.eval_before), eval_after: JSON.parse(m.eval_after), explain: m.explain ? JSON.parse(m.explain) : null, lines: m.lines ? JSON.parse(m.lines) : [],
  }));
  return { game: { ...game, tags: all('SELECT tag FROM tags WHERE game_id = ?', gameId).map((t) => t.tag) }, analyzed: !!a, summary: a ? JSON.parse(a.summary) : null, moves };
}
