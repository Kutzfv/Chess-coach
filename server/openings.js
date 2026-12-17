// A short, hand-written list of common openings. It holds ONLY the move order: every score and best move
// still comes from Stockfish. `sig` = how many half-moves make the opening recognisable; the app has Stockfish
// look at the position right then (sig) and after the usual reply (sig + 1), so both sides get an answer.
import { Chess } from 'chess.js';

const O = (name, re, line, sig) => ({ name, re, moves: line.split(' '), sig });
export const OPENINGS = [
  O('Najdorf Sicilian', /\bnajdorf\b/i, 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5', 10),
  O('Dragon Sicilian', /\bdragon\b/i, 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7', 10),
  O('Sicilian Defence', /\bsicilian\b/i, 'e4 c5 Nf3 d6', 2),
  O('French Defence', /\bfrench\b/i, 'e4 e6 d4 d5', 2),
  O('Caro-Kann Defence', /\bcaro[\s-]?kann\b/i, 'e4 c6 d4 d5', 2),
  O('Scandinavian Defence', /\bscandinavian\b|\bcenter[\s-]?counter\b/i, 'e4 d5 exd5 Qxd5', 2),
  O('Pirc / Modern Defence', /\bpirc\b|\bmodern defen[cs]e\b/i, 'e4 d6 d4 Nf6 Nc3 g6', 2),
  O('Alekhine Defence', /\balekhine/i, 'e4 Nf6 e5 Nd5 d4 d6', 2),
  O('Evans Gambit', /\bevans\b/i, 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4', 7),
  O('Two Knights Defence', /\btwo knights\b/i, 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5', 6),
  O('Italian Game', /\bitalian\b|\bgiuoco\b/i, 'e4 e5 Nf3 Nc6 Bc4 Bc5', 5),
  O('Ruy Lopez', /\bruy\b|\blopez\b|\bspanish\b/i, 'e4 e5 Nf3 Nc6 Bb5 a6', 5),
  O('Scotch Game', /\bscotch\b/i, 'e4 e5 Nf3 Nc6 d4 exd4', 5),
  O('Petrov Defence', /\bpetrov|\brussian defen[cs]e\b/i, 'e4 e5 Nf3 Nf6 Nxe5 d6', 4),
  O("King's Gambit", /\bking'?s gambit\b/i, 'e4 e5 f4 exf4 Nf3 g5', 3),
  O('Vienna Game', /\bvienna\b/i, 'e4 e5 Nc3 Nf6 f4 d5', 3),
  O("Queen's Gambit", /\bqueen'?s gambit\b|\bqgd\b/i, 'd4 d5 c4 e6 Nc3 Nf6', 3),
  O('Slav Defence', /\bslav\b/i, 'd4 d5 c4 c6 Nf3 Nf6', 4),
  O('London System', /\blondon\b/i, 'd4 d5 Bf4 Nf6 e3 e6', 3),
  O("King's Indian Defence", /\bking'?s indian\b|\bkid\b/i, 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6', 4),
  O('Grünfeld Defence', /\bgr[uü]nfeld\b|\bgrunfeld\b/i, 'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5', 6),
  O('Nimzo-Indian Defence', /\bnimzo/i, 'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O', 6),
  O('Dutch Defence', /\bdutch\b/i, 'd4 f5 g3 Nf6 Bg2 e6', 2),
  O('English Opening', /\benglish\b/i, 'c4 e5 Nc3 Nf6', 1),
];

/** Openings named in the question (at most 2, so the answer stays short and Stockfish stays quick). */
export const findOpenings = (q) => OPENINGS.filter((o) => o.re.test(q)).slice(0, 2);

/** The positions Stockfish should look at: right after the opening's signature move, and after the usual reply. */
export function checkpoints(o) {
  return [o.sig, o.sig + 1].filter((n) => n <= o.moves.length).map((n) => {
    const c = new Chess(); o.moves.slice(0, n).forEach((m) => c.move(m));
    const s = o.moves.slice(0, n).map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}.${m}` : m)).join(' ');
    return { moves: s, fen: c.fen(), toMove: c.turn() === 'w' ? 'White' : 'Black' };
  });
}
