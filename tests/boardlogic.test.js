import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { boardMap, hangingPieces, undefendedPieces, freeCaptures, matesInOne, forkTargets, pinsAgainst, see, lineMaterial, phaseOf, kingFacts } from '../shared/boardlogic.js';

const M = (fen) => boardMap(fen);
test('hanging piece: undefended knight attacked by a bishop', () => {
  // white knight on e5 undefended, black bishop on b8 attacks it along the diagonal
  const h = hangingPieces(M('1b2k3/8/8/4N3/8/8/8/4K3 w - - 0 1'), 'w');
  assert.equal(h.length, 1); assert.equal(h[0].square, 'e5'); assert.equal(h[0].undefended, true);
});
test('a defended piece attacked by an equal piece is not hanging; attacked by a cheaper one it is', () => {
  assert.equal(hangingPieces(M('4k3/8/3n4/8/4B3/3P4/8/4K3 w - - 0 1'), 'w').length, 0); // knight takes bishop, pawn takes knight: an even trade
  const h = hangingPieces(M('4k3/8/3p4/4R3/8/8/8/4K3 w - - 0 1'), 'w'); // rook e5 attacked by pawn d6 (cheaper)
  assert.equal(h[0].square, 'e5');
});
test('undefended pieces list', () => {
  const u = undefendedPieces(M('4k3/8/8/3b4/8/8/4N3/4K3 w - - 0 1'), 'w');
  assert.deepEqual(u.map((x) => x.square), []); // knight e2 is guarded by the king
  assert.deepEqual(undefendedPieces(M('4k3/8/8/3b4/8/8/8/R3K3 w - - 0 1'), 'b').map((x) => x.square), ['d5']);
});
test('free capture: take an undefended queen', () => {
  const c = new Chess('4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1');
  const f = freeCaptures(c); assert.equal(f[0].san, 'Rxd5'); assert.equal(f[0].net, 9);
});
test('no "free" capture when the piece is defended and we would lose the exchange', () => {
  const c = new Chess('4k3/8/2p5/3p4/8/8/8/3QK3 w - - 0 1'); // queen takes d5 pawn defended by c6
  assert.equal(freeCaptures(c).length, 0);
});
test('mate in one is found', () => {
  const c = new Chess('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1');
  assert.deepEqual(matesInOne(c).map((m) => m.san), ['Ra8#']);
});
test('knight fork of king and rook', () => {
  const fork = new Chess('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1'); // Nc7+ attacks e8 (king) and a8 (rook)
  const mv = fork.moves({ verbose: true }).find((m) => m.san === 'Nc7+');
  const f = forkTargets(fork, mv); assert.ok(f); assert.deepEqual(f.targets.map((t) => t.square).sort(), ['a8', 'e8']); assert.equal(f.safe, true);
});
test('absolute pin against the king', () => {
  const pins = pinsAgainst(M('4k3/4n3/8/8/8/8/8/4R1K1 w - - 0 1'), 'b');
  assert.equal(pins.length, 1); assert.equal(pins[0].pinned, 'e7'); assert.equal(pins[0].absolute, true);
});
test('SEE counts x-ray recaptures', () => {
  // black pawn d5 attacked by white pawn e4 and white queen d1 (behind nothing); defended by black queen d8
  assert.equal(see(M('3qk3/8/8/3p4/4P3/8/8/3QK3 w - - 0 1'), 'd5', 'w'), 1);
});
test('line material and phases', () => {
  assert.equal(lineMaterial('4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1', ['d1d5', 'e8e7'], 2).gain, 9);
  assert.equal(phaseOf(8, new Chess().fen()), 'opening'); assert.equal(phaseOf(40, '4k3/8/8/8/8/8/4P3/R3K3 w - - 0 1'), 'endgame');
});
test('king facts', () => {
  const k = kingFacts('r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7', 'w');
  assert.equal(k.castled, true); assert.equal(k.shield, 3);
});
