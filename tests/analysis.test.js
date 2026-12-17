import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-an-'));
process.env.CHESSCOACH_HOME = home; process.env.CC_GAP_MS = '0';
const { setSettings, get, all, db } = await import('../server/db.js');
const { importPgnText } = await import('../server/import.js');
const { engine } = await import('../server/engine.js');
const { analyzeGame, getReview } = await import('../server/analysis.js');
setSettings({ username: 'Bob', mode: 'lite' });

const pgn = (white, black, result, moves, term = '') => `[Event "t"]\n[Date "2025.01.01"]\n[White "${white}"]\n[Black "${black}"]\n[Result "${result}"]\n[TimeControl "600"]\n[Termination "${term}"]\n\n${moves}\n`;

test('engine: finds mate in one and reports scores from White\'s point of view', async () => {
  const w = await engine.analyse('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', { depth: 10, multipv: 1, priority: 'interactive' });
  assert.equal(w.best, 'a1a8'); assert.deepEqual(w.lines[0].score, { type: 'mate', value: 1 });
  const b = await engine.analyse('6k1/5ppp/8/8/8/8/8/R5K1 b - - 0 1', { depth: 10, multipv: 1, priority: 'interactive' });
  assert.equal(b.lines[0].score.type, 'cp'); assert.ok(b.lines[0].score.value > 300, 'White is up a rook, shown as positive');
});
test('engine: MultiPV returns several lines, results are cached, finished positions need no search', async () => {
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
  const r = await engine.analyse(fen, { depth: 10, multipv: 3, priority: 'interactive' });
  assert.equal(r.lines.length, 3); assert.ok(r.lines.every((l, i) => l.multipv === i + 1));
  assert.equal((await engine.analyse(fen, { depth: 10, multipv: 2 })).cached, true);
  const t = await engine.analyse('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', { depth: 5 }); assert.equal(t.terminal, true); assert.equal(t.best, null);
});
test('engine pool: positions searched at the same time give the same answers as one at a time', async () => {
  const fens = ['r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4'];
  const one = []; for (const f of fens) one.push(await engine.analyse(f, { depth: 8, useCache: false, priority: 'background' }));
  const many = await Promise.all(fens.map((f) => engine.analyse(f, { depth: 8, useCache: false, priority: 'background' })));
  assert.ok(engine.parallelism() >= 1);
  many.forEach((r, k) => { assert.equal(r.fen, fens[k]); assert.equal(r.best, one[k].best); assert.deepEqual(r.lines[0].score, one[k].lines[0].score); });
});
test('engine pool: never zero engines, even in Full mode with almost no free memory', () => {
  engine.shutdown(); // a cold start: no engines running yet
  const real = os.freemem; os.freemem = () => 0; setSettings({ mode: 'full' });
  try { assert.ok(engine.parallelism() >= 1); } finally { os.freemem = real; setSettings({ mode: 'lite' }); }
});
test('review of scholar\'s mate: Black\'s 3...Nf6?? is a blunder, the mating move is best, mate at the end is handled', async () => {
  const r = importPgnText(pgn('Alice', 'Bob', '1-0', '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0', 'Alice won by checkmate'));
  const id = r.added[0];
  const progress = [];
  const S = await analyzeGame(id, { onProgress: (p) => progress.push(p.stage) });
  const R = getReview(id);
  assert.equal(R.analyzed, true); assert.equal(R.moves.length, 7);
  const nf6 = R.moves[5]; assert.equal(nf6.san, 'Nf6'); assert.equal(nf6.label, 'blunder'); assert.equal(nf6.best_san, 'g6');
  assert.ok(nf6.win_loss > 15);
  assert.equal(R.moves[6].label, 'best'); assert.equal(R.moves[6].win_after > 95, true);
  assert.ok(S.accuracy.white > S.accuracy.black);
  assert.ok(S.turningPoints.some((t) => t.ply === 6));
  const g = get('SELECT analyzed, accuracy, blunders, my_color FROM games WHERE id = ?', id);
  assert.equal(g.analyzed, 1); assert.equal(g.my_color, 'black'); assert.equal(g.blunders, 1); assert.ok(g.accuracy < 90);
  assert.equal(progress.at(-1), 'done');
  assert.ok(R.moves[5].lines.length >= 1 && R.moves[5].lines[0].san.length > 0, 'blunders get alternative lines stored');
  assert.equal(R.summary.winSeries.length, 8);
});
test('review of a stalemate ending and a resignation do not crash and score the final position sensibly', async () => {
  const s = importPgnText(pgn('Bob', 'Zed', '1/2-1/2', '1. e3 a5 2. Qh5 Ra6 3. Qxa5 h5 4. h4 Rah6 5. Qxc7 f6 6. Qxd7+ Kf7 7. Qxb7 Qd3 8. Qxb8 Qh7 9. Qxc8 Kg6 10. Qe6 1/2-1/2', 'Game drawn by stalemate')).added[0];
  const S = await analyzeGame(s);
  assert.equal(S.winSeries.at(-1), 50);   // stalemate = dead equal
  const rr = importPgnText(pgn('Bob', 'Zed', '0-1', '1. f3 e5 2. g4 Qh4# 0-1', 'Zed won by checkmate')).added[0];
  const RS = await analyzeGame(rr);
  assert.ok(RS.counts.white.blunder >= 1); assert.equal(getReview(rr).moves.at(-1).label, 'best');
});
test('review data is available (plain moves) before the game is analyzed', () => {
  const id = importPgnText(pgn('Bob', 'Q', '1-0', '1. d4 d5 2. c4 e6 3. Nc3 Nf6 1-0', 'x')).added[0];
  const R = getReview(id); assert.equal(R.analyzed, false); assert.equal(R.moves.length, 6); assert.equal(R.moves[0].san, 'd4');
});
// Windows cannot delete a database file that is still open, so close it first.
test.after(() => { engine.shutdown(); try { db.close(); } catch { /* already closed */ } fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
