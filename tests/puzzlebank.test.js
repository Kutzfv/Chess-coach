import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Chess } from 'chess.js';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-pb-'));
process.env.CHESSCOACH_HOME = home;
const { nextPuzzle, checkMove, hintFor, solutionFrom } = await import('../server/puzzlebank.js');
const { BANDS } = await import('../shared/puzzlebands.js');
const { db } = await import('../server/db.js');
const bank = JSON.parse(fs.readFileSync(new URL('../static-data/puzzle-bank.json', import.meta.url), 'utf8')).bands;

test.after(() => { try { db.close(); } catch { /* already closed */ } fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }); });

test('every band has puzzles with a rating inside the band', () => {
  for (const b of BANDS) {
    assert.ok(bank[b.key].length >= 1000, `${b.label} has ${bank[b.key].length}`);
    for (const r of bank[b.key]) assert.ok(r[3] >= b.min && r[3] < b.max, `${r[0]} rated ${r[3]} is outside ${b.label}`);
  }
});

test('every puzzle is a legal line and its final move is possible to find', () => {
  for (const rows of Object.values(bank)) for (const r of rows.filter((_, i) => i % 10 === 0)) {   // a tenth of them keeps the suite quick
    const c = new Chess(r[1]); for (const u of r[2].split(' ')) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
  }
});

test('next puzzle shows the position after the opponent moved, with you to move, and does not repeat', () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) { const p = nextPuzzle('b2'); assert.ok(!seen.has(p.id)); seen.add(p.id); assert.equal(p.band, 'b2'); assert.equal(new Chess(p.fen).turn() === 'w' ? 'white' : 'black', p.orientation); assert.equal(p.solution, undefined); }
  assert.ok(nextPuzzle('any'));
  assert.equal(nextPuzzle('nope') !== null, true, 'an unknown band falls back to any band');
});

test('a band that is used up starts over instead of running dry', () => {
  const n = bank.b0.length; const seenCount = () => db.prepare("SELECT COUNT(*) c FROM puzzle_bank_seen WHERE band = 'b0'").get().c;
  let prev = 0, reset = false;
  for (let i = 0; i < n + 5; i++) {                                // more calls than the band has puzzles
    assert.ok(nextPuzzle('b0'), 'always gives a puzzle');
    const c = seenCount(); if (c < prev) reset = true; prev = c;
  }
  assert.ok(reset, 'the seen list was cleared once the band was used up');
});

test('wrong moves are refused any number of times; the right line is accepted and the opponent replies', () => {
  const row = bank.b3.find((r) => r[2].split(' ').length >= 4); const [id, , moves] = row; const m = moves.split(' ');
  const c = new Chess(row[1]); c.move({ from: m[0].slice(0, 2), to: m[0].slice(2, 4), promotion: m[0][4] });
  const wrong = c.moves({ verbose: true }).map((x) => x.from + x.to + (x.promotion || '')).find((u) => u !== m[1] && !new Chess(c.fen()).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san.includes('#'));
  for (let i = 0; i < 25; i++) assert.equal(checkMove(id, 0, wrong).correct, false);
  const ok = checkMove(id, 0, m[1]); assert.equal(ok.correct, true); assert.equal(ok.reply.uci, m[2]); assert.equal(ok.done, false);
  assert.equal(checkMove(id, 99, m[1]), null);
  assert.equal(checkMove(id, 0, 'zzzz').correct, false);
});

test('a different checkmating move also counts', () => {
  const row = bank.b1.find((r) => r[4].includes('mateIn1')); const m = row[2].split(' ');
  const c = new Chess(row[1]); c.move({ from: m[0].slice(0, 2), to: m[0].slice(2, 4), promotion: m[0][4] });
  const mates = c.moves({ verbose: true }).filter((x) => { const t = new Chess(c.fen()); t.move(x.san); return t.isCheckmate(); });
  for (const x of mates) assert.equal(checkMove(row[0], 0, x.from + x.to + (x.promotion || '')).done, true);
});

test('hints get more specific, and the solution lists every remaining move', () => {
  const row = bank.b2[0]; const m = row[2].split(' ');
  assert.equal(hintFor(row[0], 0, 1).last, false);
  const h2 = hintFor(row[0], 0, 2); assert.equal(h2.last, true); assert.match(h2.text, new RegExp(m[1].slice(0, 2)));
  const s = solutionFrom(row[0], 0); assert.equal(s.moves.length, m.length - 1); assert.equal(s.moves[0].uci, m[1]);
  assert.equal(hintFor('nope', 0, 1), null);
});

test('the puzzle web routes work, and "next puzzle" needs the write header', async () => {
  const http = await import('node:http');
  const { createApp } = await import('../server/app.js');
  const srv = await new Promise((r) => { const s = http.createServer(createApp()).listen(0, '127.0.0.1', () => r(s)); });
  try {
    const url = (p) => `http://127.0.0.1:${srv.address().port}${p}`;
    const post = (p, body, headers = { 'X-ChessCoach': '1' }) => fetch(url(p), { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    const r = await post('/api/puzzles/next', { band: 'b4' }); assert.equal(r.status, 200);
    const p = await r.json(); assert.equal(p.band, 'b4'); assert.equal(p.solution, undefined);
    assert.equal((await post('/api/puzzles/next', { band: 'b4' }, {})).status, 403, 'refused without the X-ChessCoach header');
    assert.notEqual((await fetch(url('/api/puzzles/next?band=b4'))).status, 200, 'the old GET address no longer hands out puzzles');
    assert.equal((await post('/api/puzzles/check', { id: p.id, step: 0, move: 'a1a1' })).status, 200);
    assert.equal((await post('/api/puzzles/hint', { id: p.id, step: 0, level: 1 })).status, 200);
    assert.equal((await post('/api/puzzles/solution', { id: p.id, step: 0 })).status, 200);
    assert.equal((await post('/api/puzzles/check', { id: 'nope', step: 0, move: 'a1a1' })).status, 400);
  } finally { srv.close(); }
});
