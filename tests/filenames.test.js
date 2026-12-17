import test from 'node:test';
import assert from 'node:assert/strict';
import { safeName, gameFileName } from '../server/filenames.js';

test('forbidden Windows characters are removed', () => {
  assert.equal(safeName('a<b>c:d"e/f\\g|h?i*j'), 'abcdefghij');
});
test('reserved device names are neutralized', () => {
  for (const n of ['CON', 'prn', 'Aux', 'NUL', 'COM1', 'lpt9']) assert.notEqual(safeName(n).toLowerCase(), n.toLowerCase());
});
test('trailing dots and spaces, leading dots, empty names', () => {
  assert.equal(safeName('bob.'), 'bob'); assert.equal(safeName('...'), 'unknown'); assert.equal(safeName(''), 'unknown'); assert.equal(safeName(null), 'unknown');
  assert.equal(safeName('.hidden'), 'hidden');
});
test('accents and spaces', () => { assert.equal(safeName('José Ñandú'), 'Jose_Nandu'); });
test('long names are cut', () => { assert.ok(safeName('x'.repeat(200)).length <= 40); });
test('file name pattern: date, opponent, result; collisions get a suffix', () => {
  assert.equal(gameFileName({ date: '2025-02-14', opponent: 'Some:Guy', result: 'win' }), '2025-02-14_vs_SomeGuy_win.pgn');
  const taken = new Set(['2025-02-14_vs_Bob_loss.pgn', '2025-02-14_vs_Bob_loss_2.pgn']);
  assert.equal(gameFileName({ date: '2025-02-14', opponent: 'Bob', result: 'loss' }, (n) => taken.has(n)), '2025-02-14_vs_Bob_loss_3.pgn');
  assert.match(gameFileName({ date: null, opponent: 'CON', result: 'draw' }), /^undated_vs__CON_draw\.pgn$/);
});
