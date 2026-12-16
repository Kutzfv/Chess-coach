// Endless puzzles from static-data/puzzle-bank.json (a sample of the free Lichess puzzle database).
// The browser is only given the position; the answers stay on the server and are checked here.
// Lichess format: Moves = "opponent move, your move, their reply, your move, ...".
import fs from 'node:fs';
import path from 'node:path';
import { Chess } from 'chess.js';
import { all, run } from './db.js';
import { ROOT } from './config.js';
import { BANDS } from '../shared/puzzlebands.js';

// Plain-English theme names. Only themes that make a useful hint are listed; "hint" is the sentence shown.
const THEMES = {
  mateIn1: ['Mate in 1', 'There is a checkmate in one move.'], mateIn2: ['Mate in 2', 'There is a forced checkmate in two moves.'],
  mateIn3: ['Mate in 3', 'There is a forced checkmate in three moves.'], mateIn4: ['Mate in 4', 'There is a forced checkmate in four moves.'], mateIn5: ['Mate in 5', 'There is a forced checkmate in five moves.'],
  backRankMate: ['Back-rank mate', 'The king is stuck on its back rank. Look for a mate there.'], smotheredMate: ['Smothered mate', 'A knight can checkmate a king that is boxed in by its own pieces.'],
  fork: ['Fork', 'Look for a fork: one piece attacking two things at once.'], pin: ['Pin', 'Look for a pin: a piece that cannot move without exposing something bigger.'],
  skewer: ['Skewer', 'Look for a skewer: attack a big piece so it must move and drop the piece behind it.'], discoveredAttack: ['Discovered attack', 'Moving one piece can uncover an attack by another.'],
  doubleCheck: ['Double check', 'A move that gives check twice at once is very strong.'], hangingPiece: ['Hanging piece', 'A piece is not protected. Can you win it?'],
  trappedPiece: ['Trapped piece', 'An enemy piece has nowhere safe to go.'], deflection: ['Deflection', 'Force a defender away from its job.'], attraction: ['Attraction', 'Lure a piece onto a bad square.'],
  sacrifice: ['Sacrifice', 'Giving something up now can win much more.'], promotion: ['Promotion', 'A pawn is close to becoming a queen.'], capturingDefender: ['Capture the defender', 'Remove the piece that is guarding something.'],
  xRayAttack: ['X-ray', 'A piece attacks through another piece.'], quietMove: ['Quiet move', 'The key move is not a check or a capture.'], zugzwang: ['Zugzwang', 'Any move the opponent makes will hurt them.'],
  exposedKing: ['Exposed king', 'The enemy king has little cover.'], interference: ['Interference', 'Put a piece in the way of a defender.'], defensiveMove: ['Defence', 'You need to defend carefully here.'],
  mate: ['Checkmate', 'There is a checkmate to find.'], advancedPawn: ['Advanced pawn', 'An advanced pawn is the key.'], clearance: ['Clearance', 'Move a piece out of the way to open a line.'],
};
const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const tags = (themes) => themes.split(' ').filter((t) => THEMES[t]);

let bank = null;                                     // { band -> rows }, plus an id lookup
const load = () => {
  if (bank) return bank;
  const file = path.join(ROOT, 'static-data', 'puzzle-bank.json');
  if (!fs.existsSync(file)) return (bank = { bands: {}, byId: new Map() });
  const { bands } = JSON.parse(fs.readFileSync(file, 'utf8')); const byId = new Map();
  for (const rows of Object.values(bands)) for (const r of rows) byId.set(r[0], { id: r[0], fen: r[1], moves: r[2].split(' '), rating: r[3], themes: r[4] });
  return (bank = { bands, byId });
};
const uciOf = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
// Position after the first `n` moves of a puzzle, or null if the line is broken.
function replay(p, n) {
  const c = new Chess(p.fen);
  try { for (let i = 0; i < n; i++) c.move(uciOf(p.moves[i])); } catch { return null; }
  return c;
}
const stepsIn = (p) => Math.ceil((p.moves.length - 1) / 2);   // how many moves you must find

export function bankStatus() { const { bands } = load(); return BANDS.map((b) => ({ ...b, max: b.max === Infinity ? null : b.max, count: bands[b.key]?.length || 0 })); }

/** Next puzzle for a band ('any' = surprise me). Never repeats until the band has been used up. */
export function nextPuzzle(band) {
  const { bands } = load();
  const have = BANDS.map((b) => b.key).filter((k) => bands[k]?.length);
  const pick = bands[band]?.length ? band : have[Math.floor(Math.random() * have.length)];
  if (!pick) return null;
  const seen = new Set(all('SELECT id FROM puzzle_bank_seen WHERE band = ?', pick).map((r) => r.id));
  let pool = bands[pick].filter((r) => !seen.has(r[0]));
  if (!pool.length) { run('DELETE FROM puzzle_bank_seen WHERE band = ?', pick); pool = bands[pick]; }   // used them all: start over
  const row = pool[Math.floor(Math.random() * pool.length)];
  run('INSERT OR IGNORE INTO puzzle_bank_seen (id, band) VALUES (?, ?)', row[0], pick);
  const p = load().byId.get(row[0]); const c = replay(p, 1); if (!c) return nextPuzzle(band);   // skip a malformed one
  return { id: p.id, band: pick, rating: p.rating, fen: c.fen(), lastMove: [p.moves[0].slice(0, 2), p.moves[0].slice(2, 4)], orientation: c.turn() === 'w' ? 'white' : 'black', steps: stepsIn(p) };
}

/** Check the move you played at `step` (0 = your first move). Any checkmating move also counts. */
export function checkMove(id, step, uci) {
  const p = load().byId.get(String(id)); if (!p || !Number.isInteger(step) || step < 0 || step >= stepsIn(p) || typeof uci !== 'string') return null;
  const c = replay(p, 1 + 2 * step); if (!c) return null;
  let mv; try { mv = c.move(uciOf(uci)); } catch { return { correct: false }; }
  const correct = uci === p.moves[1 + 2 * step] || c.isCheckmate();
  if (!correct) return { correct: false };
  const replyUci = c.isCheckmate() ? null : p.moves[2 + 2 * step] || null;
  let reply = null; if (replyUci) { try { reply = { uci: replyUci, san: c.move(uciOf(replyUci)).san }; } catch { reply = null; } }
  return { correct: true, san: mv.san, reply, done: !reply, fen: c.fen(), rating: p.rating, tags: !reply ? tags(p.themes).map((t) => THEMES[t][0]) : undefined };
}

/** Hints get more specific: 1 = the idea, 2 = which piece to move. After that you can press "Show me". */
export function hintFor(id, step, level) {
  const p = load().byId.get(String(id)); if (!p || !Number.isInteger(step) || step < 0 || step >= stepsIn(p)) return null;
  if (level <= 1) { const t = tags(p.themes)[0]; return { text: t ? THEMES[t][1] : 'Check every check, capture and threat, for both sides.', last: false }; }
  const c = replay(p, 1 + 2 * step); const u = p.moves[1 + 2 * step]; const piece = c?.get(u.slice(0, 2));
  return { text: piece ? `Move your ${NAMES[piece.type]} on ${u.slice(0, 2)}.` : 'Look at your most active piece.', last: true };
}

/** The rest of the answer, from `step` on, with readable move names. */
export function solutionFrom(id, step) {
  const p = load().byId.get(String(id)); if (!p || !Number.isInteger(step) || step < 0 || step >= stepsIn(p)) return null;
  const c = replay(p, 1 + 2 * step); if (!c) return null; const moves = [];
  for (const u of p.moves.slice(1 + 2 * step)) { try { moves.push({ uci: u, san: c.move(uciOf(u)).san }); } catch { break; } }
  return { moves, tags: tags(p.themes).map((t) => THEMES[t][0]) };
}
