import test from 'node:test';
import assert from 'node:assert/strict';
import { winPercent, labelFor, moveAccuracy, gameAccuracy, formatScore } from '../shared/scoring.js';

test('win percent follows the Lichess curve', () => {
  assert.equal(winPercent({ type: 'cp', value: 0 }), 50);
  assert.ok(Math.abs(winPercent({ type: 'cp', value: 100 }) - 59.1) < 0.2);       // +1.0 pawn ~ 59%
  assert.ok(Math.abs(winPercent({ type: 'cp', value: 300 }) - 75.1) < 0.3);
  assert.ok(Math.abs(winPercent({ type: 'cp', value: -300 }) - 24.9) < 0.3);
  assert.equal(winPercent({ type: 'cp', value: 5000 }), winPercent({ type: 'cp', value: 1000 })); // clamped
  assert.equal(winPercent({ type: 'mate', value: 3 }), winPercent({ type: 'cp', value: 1000 }));
  assert.ok(Math.abs(winPercent({ type: 'mate', value: -1 }) - (100 - winPercent({ type: 'mate', value: 1 }))) < 1e-9);
});
test('labels switch exactly at 0.5 / 5 / 10 / 15 points', () => {
  const l = (x, best) => labelFor(x, best);
  assert.equal(l(0), 'best'); assert.equal(l(0.49), 'best'); assert.equal(l(0.5), 'good'); assert.equal(l(4.99), 'good');
  assert.equal(l(5), 'inaccuracy'); assert.equal(l(9.99), 'inaccuracy'); assert.equal(l(10), 'mistake'); assert.equal(l(14.99), 'mistake');
  assert.equal(l(15), 'blunder'); assert.equal(l(80), 'blunder'); assert.equal(l(20, true), 'best');
});
test('move accuracy: perfect when nothing is lost, falls as more is lost', () => {
  assert.equal(moveAccuracy(50, 50), 100); assert.equal(moveAccuracy(50, 70), 100);
  const a5 = moveAccuracy(60, 55), a20 = moveAccuracy(60, 40), a60 = moveAccuracy(90, 30);
  assert.ok(a5 > a20 && a20 > a60); assert.ok(Math.abs(a20 - 41) < 1.5); assert.ok(a60 < 10);
  assert.equal(gameAccuracy([100, 50]), 75); assert.equal(gameAccuracy([]), null);
});
test('score formatting', () => {
  assert.equal(formatScore({ type: 'cp', value: 123 }), '+1.2'); assert.equal(formatScore({ type: 'cp', value: -250 }), '−2.5');
  assert.equal(formatScore({ type: 'mate', value: -3 }), '-M3'); assert.equal(formatScore({ type: 'cp', value: 0 }), '0.0');
});
