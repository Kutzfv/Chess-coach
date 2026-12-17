import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { soundFor, SOUND_NAMES } from '../shared/sounds.js';

test('each kind of move gets the right sound (checkmate beats check beats capture)', () => {
  const cases = { e4: 'move', Nf3: 'move', exd5: 'capture', Qxf7: 'capture', 'Qxf7+': 'check', 'Qxf7#': 'checkmate', Qh5: 'move', 'Bb5+': 'check', 'O-O': 'castle', 'O-O-O': 'castle', 'O-O+': 'check', 'e8=Q': 'promote', 'exd8=Q+': 'check', 'e8=Q#': 'checkmate', 'axb8=N': 'promote' };
  for (const [san, want] of Object.entries(cases)) assert.equal(soundFor(san), want, san);
  assert.equal(soundFor(''), null); assert.equal(soundFor(undefined), null);
});

test('your own sound files: only known names are listed and served', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-snd-'));
  process.env.CHESSCOACH_HOME = home;
  const dir = path.join(home, 'data', 'sounds'); fs.mkdirSync(dir, { recursive: true });
  for (const f of ['move.mp3', 'Capture.WAV', 'notasound.mp3', 'move.txt', 'checkmate.ogg']) fs.writeFileSync(path.join(dir, f), 'x');
  const { createApp } = await import('../server/app.js');
  const { db } = await import('../server/db.js');
  const srv = await new Promise((r) => { const s = http.createServer(createApp()).listen(0, '127.0.0.1', () => r(s)); });
  try {
    const url = (p) => `http://127.0.0.1:${srv.address().port}${p}`;
    const list = await (await fetch(url('/api/sounds'))).json();
    assert.deepEqual(Object.keys(list).sort(), ['capture', 'checkmate', 'move']);
    assert.ok(list.capture.endsWith('Capture.WAV'));
    assert.equal((await fetch(url(list.move))).status, 200);
    assert.equal((await fetch(url('/user-sounds/../coach.db'))).status, 404, 'cannot reach other files');
    assert.ok(SOUND_NAMES.includes('solved'));
  } finally { srv.close(); try { db.close(); } catch { /* already closed */ } fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});
