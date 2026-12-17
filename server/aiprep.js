// Before Qwen answers, look up what it would otherwise guess: the review of a game the question names, or
// Stockfish's view of an opening it names. Runs the same tools Qwen has, so the moves it quotes get checked too.
import { runTool } from './aitools.js';
import { findOpenings, checkpoints } from './openings.js';

const GAME_RE = /\bgames? #?(\d+)\b/gi;
const RECENT_RE = /\b(?:my |the )?(last|latest|most recent|previous)\s+(game|loss|win|defeat|draw)\b/i;
const RESULT = { loss: 'loss', defeat: 'loss', win: 'win', draw: 'draw' };

/** Returns { text, steps } to add under the question, or null when the question names no game or opening. */
export async function prepare(question, ctx, step) {
  const parts = [];
  const run = async (name, args) => { step?.(name, args); const r = await runTool(name, args, ctx); ctx.toolsUsed.push(name); return r; };

  // ---- game questions: hand Qwen the existing Stockfish review up front
  const ids = new Set([...question.matchAll(GAME_RE)].map((m) => Number(m[1])));
  const recent = question.match(RECENT_RE);
  if (!ids.size && recent) {
    const found = await run('search_games', { limit: 1, ...(RESULT[recent[2].toLowerCase()] ? { result: RESULT[recent[2].toLowerCase()] } : {}) });
    if (found.games?.[0]) ids.add(found.games[0].id);
  }
  for (const id of [...ids].slice(0, 2)) {
    const g = await run('get_game', { id });
    if (!g.error) parts.push(`Game ${id}, already looked up for you:\n${JSON.stringify(g).slice(0, 3500)}`);
  }

  // ---- opening questions: Stockfish looks at the main positions first
  for (const o of findOpenings(question)) {
    const lines = [];
    for (const cp of checkpoints(o)) {
      const r = await run('run_stockfish', { fen: cp.fen });
      if (r.error || r.game_over) continue;
      lines.push(`- After ${cp.moves} (${cp.toMove} to move): Stockfish's best is ${r.best_move}, score ${r.score_for_white}. Lines: ${r.top_lines.map((l) => l.main_line).join(' | ')}`);
    }
    if (lines.length) parts.push(`${o.name}, main positions checked by Stockfish just now:\n${lines.join('\n')}`);
  }

  if (!parts.length) return null;
  return `[Notes from the app, not written by the player. They come from Stockfish and the saved game review, so use them. Do not name a move that is not in these notes unless you check it with check_move first.]\n${parts.join('\n\n')}`;
}
