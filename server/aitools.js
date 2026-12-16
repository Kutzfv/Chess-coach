// The tools the coach AI can call. Everything it says about the player's games comes from here.
import { Chess } from 'chess.js';
import { all, get, run, getSettings } from './db.js';
import { MODES } from './config.js';
import { engine, uciLineToSan } from './engine.js';
import { listGames } from './library.js';
import { getReview } from './analysis.js';
import { getProfile, addMemory } from './profile.js';
import { winPercent, labelFor, formatScore } from '../shared/scoring.js';

const fn = (name, description, properties = {}, required = []) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });
export const TOOLS = [
  fn('search_games', "Find this player's finished games. Use it for any question about their games, opponents, results or openings.", {
    opponent: { type: 'string', description: 'part of the opponent name or opening name' }, result: { type: 'string', enum: ['win', 'loss', 'draw'] }, color: { type: 'string', enum: ['white', 'black'] },
    time_class: { type: 'string', enum: ['bullet', 'blitz', 'rapid', 'daily'] }, reviewed_only: { type: 'boolean' }, sort: { type: 'string', enum: ['date', 'accuracy', 'blunders'] }, worst_first: { type: 'boolean', description: 'sort so the worst games come first' }, limit: { type: 'integer', description: 'max 10' } }),
  fn('get_game', 'Details of one reviewed game: accuracy, counts, turning points and the player\'s biggest mistakes with the position (FEN) before each.', { id: { type: 'integer' } }, ['id']),
  fn('read_profile', "The player's profile: recurring mistakes, strengths, openings, goals. Check it before giving advice about habits.", {}),
  fn('list_lessons', 'Lessons saved earlier, so they can be reused.', {}),
  fn('run_stockfish', 'Ask Stockfish about a position. Returns the best move and the main line. Use it before suggesting any move.', { fen: { type: 'string', description: 'full FEN' }, depth: { type: 'integer' } }, ['fen']),
  fn('check_move', 'Check whether a move is legal and how good it is according to Stockfish. Use it before praising or criticising a move.', { fen: { type: 'string' }, move: { type: 'string', description: 'SAN like Nf3 or UCI like g1f3' } }, ['fen', 'move']),
  fn('remember', 'Save a goal, preference or note the player asked you to keep.', { kind: { type: 'string', enum: ['goal', 'preference', 'note'] }, text: { type: 'string' } }, ['kind', 'text']),
  fn('save_lesson', 'Save a short lesson you wrote so it can be reused later.', { title: { type: 'string' }, body: { type: 'string' }, game_ids: { type: 'array', items: { type: 'integer' } } }, ['title', 'body']),
];

const cfg = () => MODES[getSettings().mode] || MODES.lite;
const label = (g) => `vs ${g.opponent || '?'}${g.date ? ', ' + g.date : ''}`;
const cite = (ctx, g) => ctx.gameIds.set(g.id, label(g));
const valid = (fen) => { try { return new Chess(fen); } catch { return null; } };
const moverWin = (score, turn) => (turn === 'w' ? winPercent(score) : 100 - winPercent(score));

async function search(fen, multipv = 3) {
  const c = cfg();
  return engine.analyse(fen, { depth: c.depth, multipv, movetime: c.movetime, priority: 'interactive' });
}

/** Loss in win-percentage points for playing `uci` in `fen`, with Stockfish's preferred move. */
export async function checkMoveWithEngine(fen, uci) {
  const chess = new Chess(fen); const turn = chess.turn();
  const before = await search(fen, 1); const best = before.lines[0];
  const mv = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  const bestSan = (() => { try { return new Chess(fen).move({ from: best.pv[0].slice(0, 2), to: best.pv[0].slice(2, 4), promotion: best.pv[0][4] }).san; } catch { return best.pv[0]; } })();
  if (best.pv[0] === uci) return { loss: 0, san: mv.san, bestSan, bestUci: best.pv[0], scoreBefore: best.score, scoreAfter: best.score };
  const after = chess.isGameOver() ? { lines: [{ score: chess.isCheckmate() ? { type: 'mate', value: turn === 'w' ? 1 : -1 } : { type: 'cp', value: 0 } }] } : await search(chess.fen(), 1);
  const a = after.lines[0];
  return { loss: Math.max(0, moverWin(best.score, turn) - moverWin(a.score, turn)), san: mv.san, bestSan, bestUci: best.pv[0], scoreBefore: best.score, scoreAfter: a.score };
}

export async function runTool(name, args = {}, ctx) {
  try {
    switch (name) {
      case 'search_games': {
        const q = { limit: Math.min(10, Math.max(1, Number(args.limit) || 5)), sort: args.sort || 'date', dir: args.worst_first ? (args.sort === 'accuracy' ? 'asc' : 'desc') : 'desc' };
        if (args.opponent) q.q = String(args.opponent); if (args.result) q.result = args.result; if (args.color) q.color = args.color; if (args.time_class) q.tc = args.time_class; if (args.reviewed_only) q.analyzed = '1';
        const r = listGames(q);
        r.games.forEach((g) => cite(ctx, g));
        const reviewed = r.games.filter((g) => g.analyzed).length;
        if (!r.total) ctx.limited.push('I could not find any games matching that.');
        return { total_matching: r.total, shown: r.games.length, games: r.games.map((g) => ({ id: g.id, date: g.date, opponent: g.opponent, result: g.result, my_color: g.my_color, opening: g.opening, time_class: g.tc_class, reviewed: !!g.analyzed, accuracy: g.accuracy, blunders: g.blunders })), note: reviewed < r.games.length ? 'Some of these games are not reviewed yet, so they have no accuracy or blunder numbers.' : undefined };
      }
      case 'get_game': {
        const R = getReview(Number(args.id)); if (!R) return { error: 'No game with that id.' };
        const g = R.game; cite(ctx, g); ctx.opened?.add(g.id);
        if (!R.analyzed) { ctx.limited.push(`Game ${g.id} has not been reviewed by Stockfish yet.`); return { id: g.id, opponent: g.opponent, result: g.result, reviewed: false, note: 'This game is not reviewed yet. Tell the player to open it in Games to start a review.' }; }
        const mine = R.moves.filter((m) => m.color === g.my_color && ['blunder', 'mistake'].includes(m.label)).sort((a, b) => b.win_loss - a.win_loss).slice(0, 5);
        mine.forEach((m) => ctx.fens.push(m.fen_before));
        return { id: g.id, date: g.date, opponent: g.opponent, result: g.result, my_color: g.my_color, opening: g.opening, termination: g.termination, accuracy: R.summary?.accuracy, counts: R.summary?.counts,
          biggest_mistakes: mine.map((m) => ({ ply: m.ply, move_played: m.san, better_move: m.best_san, label: m.label, points_lost: Math.round(m.win_loss), why: m.explain?.headline, fen_before: m.fen_before })),
          did_well: R.summary?.lessons?.did_well, main_lessons: R.summary?.lessons?.lessons?.slice(0, 3), practice: R.summary?.lessons?.practice };
      }
      case 'read_profile': {
        const P = getProfile(); const S = P.sections; const item = (i) => { i.evidence.forEach((e) => { const g = get('SELECT id, opponent, date FROM games WHERE id = ?', e.game_id); if (g) cite(ctx, g); }); return { what: i.title, detail: i.detail, confidence: i.confidence >= 0.75 ? 'high' : i.confidence >= 0.45 ? 'medium' : 'low', trend: i.trend, you_said: i.user_note || undefined, game_ids: i.evidence.map((e) => e.game_id) }; };
        if (P.games < 5) ctx.limited.push(`Only ${P.games} reviewed game${P.games === 1 ? '' : 's'} so far, so the profile is thin.`);
        return { reviewed_games: P.games, rule: `A mistake counts as a habit only after ${P.minHabitGames} different games.`, habits: S.weaknesses.slice(0, 6).map(item), early_signals: S.signals.slice(0, 4).map(item), strengths: S.strengths.slice(0, 4).map(item), trends: S.trends.map(item), openings: S.openings.slice(0, 4).map(item),
          goals: P.memory.filter((m) => m.kind === 'goal').map((m) => m.text), preferences: P.memory.filter((m) => m.kind === 'preference').map((m) => m.text), recent_advice: P.memory.filter((m) => m.kind === 'advice').slice(0, 3).map((m) => m.text) };
      }
      case 'list_lessons': return { lessons: all('SELECT id, title, body, created_at FROM lessons ORDER BY id DESC LIMIT 10') };
      case 'run_stockfish': {
        const c = valid(args.fen); if (!c) return { error: 'That is not a valid FEN.' };
        ctx.fens.push(c.fen()); if (c.isGameOver()) return { game_over: true, checkmate: c.isCheckmate() };
        const r = await search(c.fen(), 3);
        const lines = r.lines.map((l) => ({ first_move: uciLineToSan(c.fen(), l.pv, 1)[0], score: formatScore(l.score), main_line: uciLineToSan(c.fen(), l.pv, 6).join(' ') }));
        return { side_to_move: c.turn() === 'w' ? 'White' : 'Black', best_move: lines[0].first_move, score_for_white: lines[0].score, depth: r.depth, top_lines: lines, how_to_read: 'Scores are from White\'s point of view in pawns. +1.0 means White is about a pawn up. M3 means mate in 3.' };
      }
      case 'check_move': {
        const c = valid(args.fen); if (!c) return { error: 'That is not a valid FEN.' };
        let m = null; const mv = String(args.move || '').trim();
        try { m = c.move(mv); } catch { /* try uci */ }
        if (!m && /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(mv)) { try { m = c.move({ from: mv.slice(0, 2), to: mv.slice(2, 4), promotion: mv[4] }); } catch { /* illegal */ } }
        ctx.fens.push(args.fen);
        if (!m) return { legal: false, note: 'That move is not legal in this position. Do not suggest it.', legal_moves: new Chess(args.fen).moves().slice(0, 30) };
        const uci = m.from + m.to + (m.promotion || ''); const r = await checkMoveWithEngine(args.fen, uci);
        return { legal: true, san: m.san, points_of_winning_chance_lost: Math.round(r.loss * 10) / 10, verdict: labelFor(r.loss, r.loss < 0.5), stockfish_best_move: r.bestSan, score_before: formatScore(r.scoreBefore), score_after: formatScore(r.scoreAfter) };
      }
      case 'remember': {
        if (!['goal', 'preference', 'note'].includes(args.kind) || !String(args.text || '').trim()) return { error: 'Need a kind (goal, preference or note) and some text.' };
        const id = addMemory(args.kind, args.text, 'ai'); return { saved: true, id };
      }
      case 'save_lesson': {
        if (!args.title || !args.body) return { error: 'Need a title and a body.' };
        const ids = Array.isArray(args.game_ids) ? args.game_ids.filter(Number.isInteger) : [];
        const r = run('INSERT INTO lessons (title, body, game_ids) VALUES (?,?,?)', String(args.title).slice(0, 120), String(args.body).slice(0, 2000), JSON.stringify(ids)); return { saved: true, id: Number(r.lastInsertRowid) };
      }
      default: return { error: `Unknown tool "${name}".` };
    }
  } catch (e) { return { error: `Tool failed: ${e.message}` }; }
}
