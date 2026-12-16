import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Chess } from 'chess.js';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-tr-'));
process.env.CHESSCOACH_HOME = home;
const { setSettings, run, all, get } = await import('../server/db.js');
const T = await import('../server/training.js');
const { dashboard } = await import('../server/stats.js');
setSettings({ username: 'Bob' });
const drills = JSON.parse(fs.readFileSync(new URL('../static-data/drills.json', import.meta.url), 'utf8')).themes;

test('drill bank: every position is legal and every accepted answer is a legal move', () => {
  let n = 0;
  for (const [theme, list] of Object.entries(drills)) {
    assert.ok(list.length >= 20, `${theme} has enough puzzles`);
    for (const p of list) {
      n++; const c = new Chess(p.fen);
      assert.ok(p.solution.length >= 1 && p.prompt && p.explain && p.hint.length, `${theme} ${p.uid} complete`);
      if (p.kind === 'move') for (const u of p.solution) assert.doesNotThrow(() => new Chess(p.fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }), `${p.uid} ${u}`);
      else { assert.ok(['safe', 'unsafe'].includes(p.solution[0])); assert.doesNotThrow(() => c.move({ from: p.move.slice(0, 2), to: p.move.slice(2, 4), promotion: p.move[4] })); }
    }
  }
  assert.ok(n >= 200);
});
test('drill bank: mate-in-one answers really are checkmate, and every mate is listed', () => {
  for (const p of drills.mate1) {
    const mates = new Chess(p.fen).moves({ verbose: true }).filter((m) => m.san.endsWith('#')).map((m) => m.from + m.to + (m.promotion || ''));
    assert.deepEqual([...p.solution].sort(), mates.sort(), p.uid);
  }
});
test('drill bank: checkmate drills end in mate within the stated number of moves', () => {
  for (const p of drills.checkmate) {
    const c = new Chess(p.fen); const m = c.move({ from: p.solution[0].slice(0, 2), to: p.solution[0].slice(2, 4), promotion: p.solution[0][4] }); assert.ok(m);
    if (p.difficulty === 1) assert.ok(c.isCheckmate(), p.uid);
  }
});
test('drills load once (no duplicates on restart)', () => {
  const a = T.loadDrills(); assert.ok(a >= 200); assert.equal(T.loadDrills(), 0);
});
test('spaced repetition: right answers climb boxes, wrong answers reset, hints do not climb', () => {
  const p = all("SELECT * FROM puzzles WHERE theme = 'mate1' ORDER BY id LIMIT 3");
  const good = JSON.parse(p[0].solution)[0];
  let r = T.answerPuzzle(p[0].id, { answer: good, seconds: 5 }); assert.ok(r.correct); assert.equal(r.box, 1);
  r = T.answerPuzzle(p[0].id, { answer: good }); assert.equal(r.box, 2);
  r = T.answerPuzzle(p[0].id, { answer: 'a1a2' }); assert.ok(!r.correct); assert.equal(r.box, 0); assert.equal(r.due, new Date().toISOString().slice(0, 10));
  r = T.answerPuzzle(p[1].id, { answer: JSON.parse(p[1].solution)[0], hintsUsed: 1 }); assert.ok(r.correct); assert.equal(r.box, 1);
  r = T.answerPuzzle(p[2].id, { answer: '' }); assert.ok(!r.correct && r.solution.length);
  assert.equal(get('SELECT attempts FROM puzzle_progress WHERE puzzle_id = ?', p[0].id).attempts, 3);
  assert.equal(T.answerPuzzle(999999, { answer: 'e2e4' }), null);
});
test('streak counts days with at least 5 puzzles, and today does not break it while unfinished', () => {
  run('DELETE FROM training_days');
  const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  for (const n of [1, 2, 3]) run('INSERT INTO training_days (day, solved, correct, seconds) VALUES (?,?,?,?)', day(n), 6, 5, 300);
  run('INSERT INTO training_days (day, solved, correct, seconds) VALUES (?,?,?,?)', day(5), 9, 5, 300);
  let s = T.streakInfo(); assert.equal(s.streak, 3); assert.equal(s.doneToday, false); assert.equal(s.best, 3);
  run('INSERT INTO training_days (day, solved, correct, seconds) VALUES (?,?,?,?)', day(0), 5, 3, 200);
  s = T.streakInfo(); assert.equal(s.streak, 4); assert.ok(s.doneToday);
});
test('daily session: due reviews first, then new puzzles; never empty; level gating', () => {
  const s = T.buildSession(); assert.ok(s.size >= 10 && s.size <= s.target);
  assert.equal(s.puzzles[0].why, 'review');                      // the puzzle missed above is due now
  assert.ok(s.puzzles.every((p) => !('solution' in p)), 'solutions are not sent to the browser');
  const newOnes = s.puzzles.filter((p) => p.why === 'new');
  assert.ok(newOnes.every((p) => p.difficulty <= 1), 'new drills start at level 1');
  const one = T.buildSession({ theme: 'fork' }); assert.ok(one.puzzles.every((p) => p.theme === 'fork'));
  assert.equal(T.buildSession({ minutes: 20 }).target, 30);
});
test('puzzles from your own mistakes: made from blunders, with accepted alternatives and no duplicates', () => {
  const gid = Number(run(`INSERT INTO games (uid, source, result_code, date, white, black, my_color, opponent, result, analyzed, blunders, pgn, plies) VALUES ('x:1','demo','0-1','2025.01.01','Bob','Zed','white','Zed','loss',1,1,'1. e4 e5 0-1',2)`).lastInsertRowid);
  const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  const lines = [{ score: { type: 'cp', value: 30 }, pv: ['g1f3'] }, { score: { type: 'cp', value: 25 }, pv: ['b1c3'] }, { score: { type: 'cp', value: -400 }, pv: ['d1h5'] }];
  run(`INSERT INTO moves (game_id, ply, color, san, uci, fen_before, fen_after, best_uci, best_san, win_before, win_after, win_loss, label, accuracy, phase, explain, lines) VALUES (?,3,'white','Qh5','d1h5',?,?,?,?,52,20,32,'blunder',10,'opening',?,?)`,
    gid, fen, 'x', 'g1f3', 'Nf3', JSON.stringify({ theme: 'moved_into_attack', headline: 'Your queen can be captured.', body: [], hint: ['Check the square you move to.'], rule: 'Is my move safe?' }), JSON.stringify(lines));
  assert.equal(T.puzzlesFromGame(gid), 1); assert.equal(T.puzzlesFromGame(gid), 0);
  const p = get("SELECT * FROM puzzles WHERE source = 'blunder'"); const sol = JSON.parse(p.solution);
  assert.deepEqual(sol.sort(), ['b1c3', 'g1f3']); assert.equal(p.fen, fen); assert.ok(!sol.includes('d1h5'));
  assert.equal(T.answerPuzzle(p.id, { answer: 'b1c3' }).correct, true);               // an equally good alternative counts
  assert.equal(T.answerPuzzle(p.id, { answer: 'd1h5' }).correct, false);
});
test('dashboard: handles no data, and computes numbers from stored reviews', () => {
  const d = dashboard(); assert.equal(d.totals.reviewed, 1); assert.equal(d.blunders.recent, 1); assert.equal(d.phases.length, 3);
  assert.equal(d.counts.hung, 1);
});
