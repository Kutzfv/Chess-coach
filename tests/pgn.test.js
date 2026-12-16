import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGame, splitPgn, PgnError, tokenizeMovetext, clockToSeconds, timeClassOf } from '../server/pgn.js';

const hdr = (o = {}) => Object.entries({ Event: 'Live Chess', Site: 'Chess.com', Date: '2025.03.01', White: 'TheChongus', Black: 'Bob', Result: '1-0', TimeControl: '600', ...o })
  .map(([k, v]) => `[${k} "${v}"]`).join('\n');
const game = (moves, h) => `${hdr(h)}\n\n${moves}\n`;
const parse = (moves, h) => parseGame(game(moves, h), { username: 'thechongus' });

test('checkmate (scholar\'s mate) is detected and I win as White', () => {
  const g = parse('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0', { Termination: 'TheChongus won by checkmate' });
  assert.equal(g.termination, 'checkmate'); assert.equal(g.result, 'win'); assert.equal(g.myColor, 'white'); assert.equal(g.plies.length, 7);
  assert.equal(g.opponent, 'Bob'); assert.equal(g.tcClass, 'rapid');
});
test('resignation', () => {
  const g = parse('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 0-1', { Result: '0-1', Termination: 'Bob won by resignation' });
  assert.equal(g.termination, 'resignation'); assert.equal(g.result, 'loss');
});
test('timeout (win on time for the opponent = loss for me)', () => {
  const g = parse('1. e4 e5 2. Nf3 0-1', { Result: '0-1', Termination: 'Bob won on time' });
  assert.equal(g.termination, 'timeout'); assert.equal(g.result, 'loss');
});
test('draw by agreement', () => {
  const g = parse('1. d4 d5 2. c4 e6 1/2-1/2', { Result: '1/2-1/2', Termination: 'Game drawn by agreement' });
  assert.equal(g.termination, 'agreement'); assert.equal(g.result, 'draw');
});
test('draw by repetition (also when the Termination tag is missing: the board decides)', () => {
  const moves = '1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8 1/2-1/2';
  assert.equal(parse(moves, { Result: '1/2-1/2', Termination: 'Game drawn by repetition' }).termination, 'repetition');
  assert.equal(parse(moves, { Result: '1/2-1/2', Termination: '' }).termination, 'repetition');
});
test('stalemate (Sam Loyd ten-move game)', () => {
  const m = '1. e3 a5 2. Qh5 Ra6 3. Qxa5 h5 4. h4 Rah6 5. Qxc7 f6 6. Qxd7+ Kf7 7. Qxb7 Qd3 8. Qxb8 Qh7 9. Qxc8 Kg6 10. Qe6 1/2-1/2';
  const g = parse(m, { Result: '1/2-1/2', Termination: '' });
  assert.equal(g.termination, 'stalemate'); assert.equal(g.result, 'draw');
});
test('insufficient material and timeout-vs-insufficient are told apart', () => {
  assert.equal(parse('1. e4 e5 1/2-1/2', { Result: '1/2-1/2', Termination: 'Game drawn by insufficient material' }).termination, 'insufficient');
  const t = parse('1. e4 e5 1/2-1/2', { Result: '1/2-1/2', Termination: 'Game drawn by timeout vs insufficient material' });
  assert.equal(t.termination, 'timeout'); assert.equal(t.result, 'draw');
});
test('abandoned game', () => {
  assert.equal(parse('1. e4 e5 2. Nf3 1-0', { Termination: 'TheChongus won by abandonment' }).termination, 'abandoned');
});
test('castling on both wings is replayed correctly', () => {
  const k = parse('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O Nf6 5. d3 O-O 1-0');
  assert.deepEqual(k.plies.filter((p) => p.san === 'O-O').map((p) => p.uci), ['e1g1', 'e8g8']);
  const q = parse('1. d4 d5 2. Nc3 Nc6 3. Bf4 Bf5 4. Qd2 Qd7 5. O-O-O O-O-O 1-0');
  assert.deepEqual(q.plies.filter((p) => p.san === 'O-O-O').map((p) => p.uci), ['e1c1', 'e8c8']);
  assert.ok(q.plies.find((p) => p.san === 'O-O-O').flags.includes('q'));
});
test('promotion (with capture) and en passant', () => {
  const p = parse('1. a4 b5 2. axb5 a6 3. bxa6 Bb7 4. a7 Bc6 5. axb8=Q Rxb8 1-0');
  const promo = p.plies.find((x) => x.san.includes('='));
  assert.equal(promo.uci, 'a7b8q'); assert.equal(promo.captured, 'n'); assert.ok(promo.flags.includes('p'));
  const e = parse('1. e4 a6 2. e5 d5 3. exd6 cxd6 1-0');
  const ep = e.plies.find((x) => x.san === 'exd6');
  assert.ok(ep.flags.includes('e')); assert.equal(ep.captured, 'p');
  assert.ok(!e.plies[5].fenBefore.includes('d5')); // captured pawn is gone from the board
});
test('unfinished games (Result *) are refused', () => {
  assert.throws(() => parse('1. e4 e5 *', { Result: '*' }), (e) => e instanceof PgnError && /unfinished/.test(e.message));
});
test('illegal moves are refused with a helpful message', () => {
  assert.throws(() => parse('1. e4 e5 2. Qh8 1-0'), (e) => e instanceof PgnError && /not legal/.test(e.message));
});
test('chess variants are refused', () => {
  assert.throws(() => parse('1. e4 e5 1-0', { Variant: 'Chess960' }), PgnError);
});
test('games with no moves are refused', () => assert.throws(() => parse('1-0'), PgnError));
test('clock comments give time left and time spent per move', () => {
  const g = parse('1. e4 {[%clk 0:09:58.3]} e5 {[%clk 0:09:55]} 2. Nf3 {[%clk 0:09:50.1]} Nc6 {[%clk 0:09:40]} 1-0', { TimeControl: '600' });
  assert.equal(g.hasClock, true); assert.equal(g.plies[0].clock, 598.3);
  assert.ok(Math.abs(g.plies[0].spent - 1.7) < 0.01); assert.ok(Math.abs(g.plies[2].spent - 8.2) < 0.01);
});
test('tokenizer ignores variations, NAGs and annotations', () => {
  const t = tokenizeMovetext('1. e4! $1 e5 (1... c5 2. Nf3) 2. Nf3 {a comment} Nc6 1-0');
  assert.deepEqual(t.moves.map((m) => m.san), ['e4', 'e5', 'Nf3', 'Nc6']); assert.equal(t.result, '1-0');
});
test('splitPgn separates several games', () => {
  const two = game('1. e4 e5 1-0') + '\n' + game('1. d4 d5 1-0', { White: 'X' });
  assert.equal(splitPgn(two).length, 2);
});
test('uid comes from the Chess.com link (numeric or UUID), else from the moves', () => {
  assert.equal(parse('1. e4 e5 1-0', { Link: 'https://www.chess.com/game/live/123456789' }).uid, 'cc:123456789');
  assert.equal(parse('1. e4 e5 1-0', { Link: 'https://www.chess.com/game/live/c8786a25-751d-11ee-ba6d-6cfe544c0428' }).uid, 'cc:c8786a25-751d-11ee-ba6d-6cfe544c0428');
  assert.match(parse('1. e4 e5 1-0').uid, /^h:/);
});
test('time classes', () => {
  assert.equal(timeClassOf('60'), 'bullet'); assert.equal(timeClassOf('180+2'), 'blitz'); assert.equal(timeClassOf('600'), 'rapid');
  assert.equal(timeClassOf('1/86400'), 'daily'); assert.equal(clockToSeconds('1:02:03.5'), 3723.5);
});
test('when my username is not in the game, no side or result is assumed', () => {
  const g = parseGame(game('1. e4 e5 1-0'), { username: 'nobody' });
  assert.equal(g.myColor, null); assert.equal(g.result, null);
});
