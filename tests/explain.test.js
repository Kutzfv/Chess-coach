import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-ex-'));
process.env.CHESSCOACH_HOME = home;
const { setSettings, db } = await import('../server/db.js');
const { importPgnText } = await import('../server/import.js');
const { engine } = await import('../server/engine.js');
const { analyzeGame, getReview } = await import('../server/analysis.js');
setSettings({ username: 'Bob', mode: 'lite' });
const pgn = (w, b, res, moves) => `[Date "2025.01.01"]\n[White "${w}"]\n[Black "${b}"]\n[Result "${res}"]\n[TimeControl "600"]\n\n${moves}\n`;
const review = async (w, b, res, moves) => { const id = importPgnText(pgn(w, b, res, moves)).added[0]; await analyzeGame(id); return getReview(id); };

test('hung queen: "moved into attack" with the right piece, square and attacker', async () => {
  // Bob (White) plays 5.Qxd5?? ... simple: 1.e4 d5 2.exd5 Qxd5 3.Nc3 Qa5 4.Qh5?? Qxh5? use a clear one-move hang:
  const R = await review('Bob', 'Alice', '0-1', '1. e4 e5 2. Qh5 Nc6 3. Qxe5+ Nxe5 0-1');
  const m = R.moves[4]; assert.equal(m.san, 'Qxe5+'); assert.ok(['blunder', 'mistake'].includes(m.label));
  assert.equal(m.explain.theme, 'bad_capture'); assert.match(m.explain.body[0], /queen on e5 can be taken by Nxe5/);
  assert.ok(m.explain.rule && m.explain.hint.length);
});
test('missed mate in one is named, with the mating move', async () => {
  const R = await review('Bob', 'Alice', '1-0', '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0');
  assert.equal(R.moves[6].label, 'best');
  const R2 = await review('Bob', 'Alice', '1-0', '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7+ Kxf7 1-0'.replace('Qxf7+ Kxf7', 'Nf3 d6'));
  const m = R2.moves[6]; assert.equal(m.color, 'white'); assert.equal(m.explain.theme, 'missed_mate'); assert.match(m.explain.headline, /checkmate in one/); assert.match(m.explain.body[0], /Qxf7#/);
});
test('allowing checkmate is flagged on the move that allows it', async () => {
  const R = await review('Alice', 'Bob', '1-0', '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0');
  const m = R.moves[5]; assert.equal(m.san, 'Nf6'); assert.equal(m.explain.theme, 'allowed_mate'); assert.match(m.explain.headline, /allows checkmate in one/);
});
test('unverifiable reasons are not invented: the explanation says so and shows the line', async () => {
  const R = await review('Bob', 'Alice', '1-0', '1. e4 e5 2. a4 d6 3. a5 b6 4. h4 c6 1-0');
  const unclear = R.moves.filter((m) => m.explain?.theme === 'unclear');
  for (const m of unclear) assert.match(m.explain.body[0], /can't name a single simple reason/);
});
test('lessons always include a true "did well" and a practice suggestion', async () => {
  const R = await review('Bob', 'Zed', '0-1', '1. e4 e5 2. Qh5 Nc6 3. Qxe5+ Nxe5 0-1');
  assert.ok(R.summary.lessons.did_well.length > 10); assert.ok(R.summary.lessons.practice.length > 10); assert.ok(R.summary.lessons.lessons.length >= 1);
});
// Windows cannot delete a database file that is still open, so close it first.
test.after(() => { engine.shutdown(); try { db.close(); } catch { /* already closed */ } fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
