// Training: puzzles from your own mistakes plus generic drills, spaced repetition, daily session, streak.
import fs from 'node:fs';
import path from 'node:path';
import { Chess } from 'chess.js';
import { all, get, run, tx, getSettings } from './db.js';
import { ROOT } from './config.js';
import { winPercent } from '../shared/scoring.js';
import { getProfile } from './profile.js';

export const INTERVALS = [0, 1, 3, 7, 14, 30];     // days until a puzzle comes back, by Leitner box
export const SECONDS_PER_PUZZLE = 40;              // how a "10-minute session" turns into a number of puzzles
export const STREAK_MIN_SOLVED = 5;                // a day counts toward the streak after 5 puzzles
export const DRILL_THEMES = {
  capture: { title: 'Free pieces', blurb: 'Spot enemy pieces you can win.' },
  hanging: { title: 'Save your piece', blurb: 'Find the safe move when a piece is in danger.' },
  safe: { title: 'Safe or not?', blurb: 'Judge whether a move leaves something hanging.' },
  mate1: { title: 'Mate in one', blurb: 'Find the checkmate.' },
  fork: { title: 'Forks', blurb: 'One piece, two targets.' },
  pin: { title: 'Pins', blurb: 'Freeze a piece against something bigger.' },
  checkmate: { title: 'Basic checkmates', blurb: 'King and queen or rooks against a lone king.' },
};
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

// ---------- generic drills (static-data/drills.json -> puzzles table)
export function loadDrills() {
  const file = path.join(ROOT, 'static-data', 'drills.json');
  if (!fs.existsSync(file)) return 0;
  const { themes } = JSON.parse(fs.readFileSync(file, 'utf8')); let n = 0;
  tx(() => {
    for (const [theme, list] of Object.entries(themes)) for (const p of list) {
      const data = { prompt: p.prompt, hint: p.hint, explain: p.explain, rule: p.rule, line: p.line, move: p.move, moveSan: p.moveSan };
      const r = run('INSERT OR IGNORE INTO puzzles (uid, source, theme, kind, fen, solution, data, difficulty) VALUES (?,?,?,?,?,?,?,?)', `drill:${p.uid}`, 'drill', theme, p.kind, p.fen, JSON.stringify(p.solution), JSON.stringify(data), p.difficulty);
      n += Number(r.changes);
    }
  });
  return n;
}

// ---------- puzzles from your own mistakes
export function puzzlesFromGame(gameId) {
  const g = get('SELECT id, uid, my_color, opponent, date FROM games WHERE id = ?', gameId); if (!g?.my_color) return 0;
  const rows = all(`SELECT * FROM moves WHERE game_id = ? AND color = ? AND label IN ('blunder','mistake') AND best_uci IS NOT NULL ORDER BY win_loss DESC`, gameId, g.my_color);
  let made = 0;
  const known = (m) => { const t = m.explain ? JSON.parse(m.explain).theme : null; return t && !['unclear', 'opponent_slip'].includes(t); };
  rows.sort((a, b) => Number(known(b)) - Number(known(a)) || b.win_loss - a.win_loss);   // clearly explained mistakes make the best puzzles
  for (const m of rows) {
    if (!known(m) && m.win_loss < 20) continue;
    if (made >= 3 || m.win_before < 25) continue;                    // not worth drilling positions that were already lost
    const ex = m.explain ? JSON.parse(m.explain) : null;
    const lines = m.lines ? JSON.parse(m.lines) : [];
    const me = m.color === 'white' ? 'w' : 'b'; const mw = (l) => (me === 'w' ? winPercent(l.score) : 100 - winPercent(l.score));
    const best = lines[0] ? mw(lines[0]) : m.win_before;
    const accepted = new Set([m.best_uci]);
    for (const l of lines) if (l.pv?.[0] && best - mw(l) < 4) accepted.add(l.pv[0]);
    if (accepted.has(m.uci)) continue;
    const uid = `blunder:${g.uid}:${m.ply}`;
    const data = {
      prompt: `${me === 'w' ? 'White' : 'Black'} to move. This is a position from your game${g.opponent ? ' against ' + g.opponent : ''}. Find a better move than the one you played.`,
      hint: ex?.hint?.length ? ex.hint : ['Check what your opponent is threatening, then look at your checks, captures and threats.'],
      explain: ex ? [ex.headline, ...(ex.body || []), ex.why].filter(Boolean).map((t) => (/[.!?)]$/.test(t.trim()) ? t.trim() : t.trim() + '.')).join(' ') : `Stockfish preferred ${m.best_san}.`,
      rule: ex?.rule, line: (lines[0]?.pv || []).slice(0, 5), played: m.san, playedUci: m.uci, bestSan: m.best_san, simple: ex?.simple || null, gameTheme: ex?.theme || null,
    };
    const r = run('INSERT OR IGNORE INTO puzzles (uid, source, theme, kind, fen, solution, data, difficulty, game_id, ply) VALUES (?,?,?,?,?,?,?,?,?,?)', uid, 'blunder', 'blunder', 'move', m.fen_before, JSON.stringify([...accepted]), JSON.stringify(data), 2, gameId, m.ply);
    if (Number(r.changes)) made++;
  }
  return made;
}

// ---------- answering and spaced repetition
export function answerPuzzle(id, { answer, seconds = 0, hintsUsed = 0 }) {
  const p = get('SELECT * FROM puzzles WHERE id = ?', id); if (!p) return null;
  const solution = JSON.parse(p.solution); const data = JSON.parse(p.data || '{}');
  const norm = (u) => String(u || '').toLowerCase();
  const correct = solution.some((s) => norm(s) === norm(answer) || (norm(s).length === 5 && norm(s).slice(0, 4) === norm(answer) && false));
  const prog = get('SELECT * FROM puzzle_progress WHERE puzzle_id = ?', id) || { box: 0, attempts: 0, correct: 0 };
  let box = prog.box;
  if (correct && hintsUsed === 0) box = Math.min(INTERVALS.length - 1, box + 1);
  else if (correct) box = Math.max(box, 1);              // solved with hints: back tomorrow
  else box = 0;                                          // missed: back in this session / today
  const due = correct ? addDays(today(), INTERVALS[box] || 1) : today();
  tx(() => {
    run(`INSERT INTO puzzle_progress (puzzle_id, box, due, attempts, correct, last_result, last_seen) VALUES (?,?,?,?,?,?,date('now'))
         ON CONFLICT(puzzle_id) DO UPDATE SET box=excluded.box, due=excluded.due, attempts=attempts+1, correct=correct+excluded.correct, last_result=excluded.last_result, last_seen=date('now')`, id, box, due, 1, correct ? 1 : 0, correct ? 1 : 0);
    run(`INSERT INTO training_days (day, solved, correct, seconds) VALUES (?,?,?,?)
         ON CONFLICT(day) DO UPDATE SET solved=solved+1, correct=correct+excluded.correct, seconds=seconds+excluded.seconds`, today(), 1, correct ? 1 : 0, Math.max(0, Math.min(600, Math.round(seconds))));
  });
  const san = (u) => { try { const c = new Chess(p.fen); return c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san; } catch { return u; } };
  return { correct, box, due, solution, solutionSan: solution.slice(0, 4).map(san), line: data.line || [], explain: data.explain, rule: data.rule, simple: data.simple || null, moveSan: data.moveSan, played: data.played, gameId: p.game_id, ply: p.ply, streak: streakInfo() };
}

export function streakInfo() {
  const days = new Map(all('SELECT day, solved, correct, seconds FROM training_days').map((d) => [d.day, d]));
  const goalSolved = (d) => (days.get(d)?.solved || 0) >= STREAK_MIN_SOLVED;
  let d = today(), streak = 0; const doneToday = goalSolved(d);
  if (!doneToday) d = addDays(d, -1);
  while (goalSolved(d)) { streak++; d = addDays(d, -1); }
  const best = (() => { const ks = [...days.keys()].filter(goalSolved).sort(); let b = 0, cur = 0, prev = null; for (const k of ks) { cur = prev && addDays(prev, 1) === k ? cur + 1 : 1; b = Math.max(b, cur); prev = k; } return b; })();
  const t = days.get(today()) || { solved: 0, correct: 0, seconds: 0 };
  return { streak, best, doneToday, today: t, goalSolved: STREAK_MIN_SOLVED, goalMinutes: getSettings().dailyGoalMinutes || 10 };
}

// ---------- the daily session
function ceilings() {
  // Difficulty unlocks gradually: 6 correct answers in a drill theme unlock the next level (max 3).
  const rows = all(`SELECT p.theme, SUM(pp.correct) c FROM puzzle_progress pp JOIN puzzles p ON p.id = pp.puzzle_id WHERE p.source = 'drill' GROUP BY p.theme`);
  const m = Object.fromEntries(rows.map((r) => [r.theme, Math.min(3, 1 + Math.floor(r.c / 6))])); return (t) => m[t] || 1;
}
const strip = (p) => { const d = JSON.parse(p.data || '{}'); return { id: p.id, theme: p.theme, source: p.source, kind: p.kind, fen: p.fen, difficulty: p.difficulty, prompt: d.prompt, hint: d.hint || [], move: d.move || null, moveSan: d.moveSan || null, gameId: p.game_id, ply: p.ply, title: p.source === 'blunder' ? 'From your games' : DRILL_THEMES[p.theme]?.title }; };

export function buildSession({ minutes, theme } = {}) {
  const goal = minutes || getSettings().dailyGoalMinutes || 10; const N = Math.max(5, Math.round((goal * 60) / SECONDS_PER_PUZZLE));
  const picked = []; const ids = new Set(); const push = (rows, why) => { for (const r of rows) { if (picked.length >= N || ids.has(r.id)) continue; ids.add(r.id); picked.push({ ...r, why }); } };
  const only = theme && theme !== 'mix' ? (theme === 'blunder' ? "AND p.source = 'blunder'" : `AND p.theme = '${theme.replace(/[^a-z0-9]/g, '')}'`) : '';
  const ceil = ceilings();
  // 1. reviews that are due (missed ones first)
  push(all(`SELECT p.* FROM puzzles p JOIN puzzle_progress pp ON pp.puzzle_id = p.id WHERE pp.due <= ? ${only} ORDER BY pp.last_result ASC, pp.due ASC, p.id LIMIT ?`, today(), N), 'review');
  // 2. new puzzles from your own games (newest mistakes first)
  push(all(`SELECT p.* FROM puzzles p LEFT JOIN puzzle_progress pp ON pp.puzzle_id = p.id WHERE pp.puzzle_id IS NULL AND p.source = 'blunder' ${only} ORDER BY p.id DESC LIMIT 5`), 'new');
  // 3. new drills, starting with the themes that match your weaknesses, easy before hard
  const weak = getProfile().sections.weaknesses.map((w) => w.data.drill).filter(Boolean);
  const order = [...new Set([...weak, ...Object.keys(DRILL_THEMES)])].filter((t) => !theme || theme === 'mix' || theme === t);
  const pools = order.map((t) => all(`SELECT p.* FROM puzzles p LEFT JOIN puzzle_progress pp ON pp.puzzle_id = p.id WHERE pp.puzzle_id IS NULL AND p.source = 'drill' AND p.theme = ? AND p.difficulty <= ? ORDER BY p.difficulty, p.id`, t, ceil(t)));
  for (let i = 0; picked.length < N && pools.some((p) => p.length > i); i++) for (const pool of pools) if (pool[i]) push([pool[i]], 'new');
  // 4. if still short, bring back the soonest-due ones so a session is never empty
  if (picked.length < Math.min(N, 5)) push(all(`SELECT p.* FROM puzzles p JOIN puzzle_progress pp ON pp.puzzle_id = p.id WHERE 1=1 ${only} ORDER BY pp.due ASC LIMIT ?`, N), 'extra');
  return { size: picked.length, target: N, minutes: goal, puzzles: picked.map((p) => ({ ...strip(p), why: p.why })) };
}

export function trainingSummary() {
  const themes = Object.entries(DRILL_THEMES).map(([key, t]) => {
    const r = get(`SELECT COUNT(*) total, SUM(CASE WHEN pp.puzzle_id IS NOT NULL THEN 1 ELSE 0 END) seen, SUM(COALESCE(pp.attempts,0)) attempts, SUM(COALESCE(pp.correct,0)) correct, SUM(CASE WHEN pp.box >= 4 THEN 1 ELSE 0 END) mastered
      FROM puzzles p LEFT JOIN puzzle_progress pp ON pp.puzzle_id = p.id WHERE p.theme = ? AND p.source = 'drill'`, key);
    return { key, ...t, total: r.total, seen: r.seen || 0, attempts: r.attempts || 0, correct: r.correct || 0, mastered: r.mastered || 0, level: ceilings()(key) };
  });
  const b = get(`SELECT COUNT(*) total, SUM(CASE WHEN pp.puzzle_id IS NOT NULL THEN 1 ELSE 0 END) seen, SUM(CASE WHEN pp.box >= 4 THEN 1 ELSE 0 END) mastered FROM puzzles p LEFT JOIN puzzle_progress pp ON pp.puzzle_id = p.id WHERE p.source = 'blunder'`);
  const due = get('SELECT COUNT(*) n FROM puzzle_progress WHERE due <= ?', today()).n;
  const recent = all('SELECT day, solved, correct FROM training_days ORDER BY day DESC LIMIT 14').reverse();
  return { ...streakInfo(), due, themes, blunders: { total: b.total, seen: b.seen || 0, mastered: b.mastered || 0 }, recent };
}
