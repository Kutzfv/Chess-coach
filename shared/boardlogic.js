// Plain-board tactics: who is attacked, who is defended, forks, pins, free captures.
// Runs on the server and in the browser. It never judges a move by itself —
// Stockfish does that. This module only *describes* the board so explanations
// can name real pieces and squares.
import { Chess } from 'chess.js';

export const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const FILES = 'abcdefgh';
const sqName = (f, r) => FILES[f] + (r + 1);
const sqXY = (s) => [FILES.indexOf(s[0]), Number(s[1]) - 1];

/** Board as { e4: {type:'p', color:'w'} , ... } */
export function boardMap(fenOrChess) {
  const c = typeof fenOrChess === 'string' ? new Chess(fenOrChess) : fenOrChess;
  const map = {};
  for (const row of c.board()) for (const p of row) if (p) map[p.square] = { type: p.type, color: p.color, square: p.square };
  return map;
}
const clone = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { ...v }]));

const KN = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const KG = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]], ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Squares a piece attacks (ignores pins; includes squares holding own pieces = "defends"). */
export function attacksFrom(map, sq) {
  const p = map[sq]; if (!p) return [];
  const [f, r] = sqXY(sq); const out = [];
  const push = (nf, nr) => { if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) out.push(sqName(nf, nr)); };
  if (p.type === 'p') { const d = p.color === 'w' ? 1 : -1; push(f - 1, r + d); push(f + 1, r + d); }
  else if (p.type === 'n') KN.forEach(([a, b]) => push(f + a, r + b));
  else if (p.type === 'k') KG.forEach(([a, b]) => push(f + a, r + b));
  else {
    const dirs = p.type === 'b' ? DIAG : p.type === 'r' ? ORTH : [...DIAG, ...ORTH];
    for (const [a, b] of dirs) {
      let nf = f + a, nr = r + b;
      while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) { const s = sqName(nf, nr); out.push(s); if (map[s]) break; nf += a; nr += b; }
    }
  }
  return out;
}

/** Pieces of `color` that attack (or defend) a square. */
export function attackersOf(map, sq, color) {
  const out = [];
  for (const [s, p] of Object.entries(map)) if (p.color === color && s !== sq && attacksFrom(map, s).includes(sq)) out.push(s);
  return out;
}

/** Static exchange evaluation: material won by `byColor` capturing the piece on sq (pawn = 1). */
export function see(map, sq, byColor) {
  const target = map[sq];
  if (!target || target.color === byColor) return 0;
  const m = clone(map);
  const gains = [VAL[target.type]];
  let side = byColor, d = 0;
  const least = (color) => attackersOf(m, sq, color).map((s) => m[s]).sort((a, b) => VAL[a.type] - VAL[b.type])[0];
  let a = least(side);
  if (!a) return 0;
  let occupant = VAL[a.type]; delete m[a.square]; m[sq] = { ...a, square: sq };
  for (;;) {
    side = side === 'w' ? 'b' : 'w'; d++;
    a = least(side);
    if (!a) break;
    gains[d] = occupant - gains[d - 1];
    occupant = VAL[a.type]; delete m[a.square]; m[sq] = { ...a, square: sq };
  }
  while (--d > 0) gains[d - 1] = -Math.max(-gains[d - 1], gains[d]);
  return Math.max(0, gains[0]);
}

const opp = (c) => (c === 'w' ? 'b' : 'w');

/** Pieces of `color` that the other side could win material from by capturing (kings excluded). */
export function hangingPieces(map, color) {
  const out = [];
  for (const [sq, p] of Object.entries(map)) {
    if (p.color !== color || p.type === 'k') continue;
    const atk = attackersOf(map, sq, opp(color));
    if (!atk.length) continue;
    const gain = see(map, sq, opp(color));
    if (gain > 0) out.push({ square: sq, type: p.type, color, attackers: atk, defenders: attackersOf(map, sq, color), gain, undefended: attackersOf(map, sq, color).length === 0 });
  }
  return out.sort((a, b) => VAL[b.type] - VAL[a.type]);
}

/** Pieces with nobody guarding them (whether or not they are attacked right now). */
export function undefendedPieces(map, color, { pawns = false } = {}) {
  const out = [];
  for (const [sq, p] of Object.entries(map)) {
    if (p.color !== color || p.type === 'k' || (p.type === 'p' && !pawns)) continue;
    if (!attackersOf(map, sq, color).length) out.push({ square: sq, type: p.type, attacked: attackersOf(map, sq, opp(color)).length > 0 });
  }
  return out;
}

/** Captures available to the side to move that win material (by exchange maths). */
export function freeCaptures(chess) {
  const map = boardMap(chess); const out = [];
  for (const m of chess.moves({ verbose: true })) {
    if (!m.captured) continue;
    // material swing of this specific capture: what we take minus what we may lose on the square afterwards
    const after = clone(map); delete after[m.from]; after[m.to] = { type: m.promotion || m.piece, color: m.color, square: m.to };
    if (m.flags.includes('e')) delete after[m.to[0] + m.from[1]];
    const recapture = attackersOf(after, m.to, opp(m.color)).length ? see(after, m.to, opp(m.color)) : 0;
    const net = VAL[m.captured] - recapture;
    if (net > 0) out.push({ from: m.from, to: m.to, san: m.san, captured: m.captured, piece: m.piece, net });
  }
  return out.sort((a, b) => b.net - a.net);
}

export function matesInOne(chess) { return chess.moves({ verbose: true }).filter((m) => m.san.endsWith('#')); }

/** After `move` (verbose, by the mover), does the moved piece attack 2+ valuable/undefended things? */
export function forkTargets(chessBefore, move) {
  const c = new Chess(chessBefore.fen()); c.move(move.san || { from: move.from, to: move.to, promotion: move.promotion });
  const map = boardMap(c); const sq = move.to; const p = map[sq]; if (!p) return null;
  const targets = [];
  for (const s of attacksFrom(map, sq)) {
    const t = map[s];
    if (!t || t.color === p.color) continue;
    const defended = attackersOf(map, s, t.color).length > 0;
    if (t.type === 'k' || VAL[t.type] > VAL[p.type] || !defended) targets.push({ square: s, type: t.type });
  }
  // the forking piece must not simply be taken for free
  const attackers = attackersOf(map, sq, opp(p.color));
  const safe = !attackers.length || (see(map, sq, opp(p.color)) === 0);
  return targets.length >= 2 && p.type !== 'k' ? { square: sq, piece: p.type, targets, safe } : null;
}

/** Pins against `color`: enemy sliders aiming through one of its pieces at something more valuable. */
export function pinsAgainst(map, color) {
  const out = [];
  for (const [ps, p] of Object.entries(map)) {
    if (p.color === color || !['b', 'r', 'q'].includes(p.type)) continue;
    const dirs = p.type === 'b' ? DIAG : p.type === 'r' ? ORTH : [...DIAG, ...ORTH];
    const [f, r] = sqXY(ps);
    for (const [a, b] of dirs) {
      let nf = f + a, nr = r + b, first = null;
      while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
        const s = sqName(nf, nr); const q = map[s];
        if (q) {
          if (!first) { if (q.color !== color) break; first = { square: s, ...q }; }
          else { if (q.color === color && (q.type === 'k' || VAL[q.type] > VAL[first.type])) out.push({ pinner: ps, pinnerType: p.type, pinned: first.square, pinnedType: first.type, to: s, toType: q.type, absolute: q.type === 'k' }); break; }
        }
        nf += a; nr += b;
      }
    }
  }
  return out;
}

export function material(map) {
  let w = 0, b = 0;
  for (const p of Object.values(map)) if (p.type !== 'k') (p.color === 'w' ? (w += VAL[p.type]) : (b += VAL[p.type]));
  return { w, b, diff: w - b, nonPawn: Object.values(map).reduce((n, p) => n + (p.type === 'k' || p.type === 'p' ? 0 : VAL[p.type]), 0) };
}

export function phaseOf(ply, fen) {
  if (ply <= 20) return 'opening';
  return material(boardMap(fen)).nonPawn <= 16 ? 'endgame' : 'middlegame';
}

/** Material the mover wins/loses along a UCI line, counted after an even number of plies. */
export function lineMaterial(fen, ucis, plies = 4) {
  const c = new Chess(fen); const side = c.turn(); let gain = 0; let n = 0;
  for (const u of ucis.slice(0, plies)) {
    let m; try { m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; }
    n++;
    const v = (m.captured ? VAL[m.captured] : 0) + (m.promotion ? VAL[m.promotion] - 1 : 0);
    gain += m.color === side ? v : -v;
  }
  // If the line stops right after our capture (odd), the reply is unknown: don't overclaim.
  return { gain, plies: n, settled: n % 2 === 0 };
}

/** Simple, checkable king-safety facts. */
export function kingFacts(fen, color) {
  const c = new Chess(fen); const map = boardMap(c);
  const ks = Object.keys(map).find((s) => map[s].type === 'k' && map[s].color === color);
  const [f, r] = sqXY(ks);
  const home = color === 'w' ? 0 : 7, dir = color === 'w' ? 1 : -1;
  let shield = 0;
  for (let df = -1; df <= 1; df++) { const nf = f + df; if (nf < 0 || nf > 7) continue; const s = map[sqName(nf, r + dir)]; if (s && s.color === color && s.type === 'p') shield++; }
  const castled = r === home && (f >= 6 || f <= 2);
  const queens = Object.values(map).some((p) => p.type === 'q');
  return { square: ks, castled, onHomeRank: r === home, centerFile: f >= 3 && f <= 4, shield, queens };
}
