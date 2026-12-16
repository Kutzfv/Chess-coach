// Numbers for the Progress dashboard. Everything is computed from stored reviews: nothing is estimated.
import { all, get } from './db.js';
import { getProfile } from './profile.js';
import { THEME_TITLE } from './coach/explain.js';

const BAD = new Set(['inaccuracy', 'mistake', 'blunder']);
const HANG = new Set(['hung_piece', 'moved_into_attack', 'ignored_threat', 'exposed_piece', 'bad_capture']);
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const group = (games, keyFn) => {
  const m = new Map();
  for (const g of games) { const k = keyFn(g); if (!k) continue; const r = m.get(k) || { key: k, games: 0, win: 0, draw: 0, loss: 0 }; r.games++; if (g.result) r[g.result]++; m.set(k, r); }
  return [...m.values()].sort((a, b) => b.games - a.games);
};

export function dashboard({ tc } = {}) {
  const games = all(`SELECT id, date, end_time, result, my_color, my_elo, opponent, opening, tc_class, accuracy, blunders, mistakes, inaccuracies, analyzed, time_control, has_clock
    FROM games WHERE my_color IS NOT NULL ${tc ? 'AND tc_class = ?' : ''} ORDER BY COALESCE(date, '') ASC, id ASC`, ...(tc ? [tc] : []));
  const reviewed = games.filter((g) => g.analyzed);
  const out = { totals: { games: games.length, reviewed: reviewed.length }, tcs: [...new Set(games.map((g) => g.tc_class).filter(Boolean))] };
  if (!reviewed.length) return out;

  // --- main number: blunders per game, over time
  const series = reviewed.map((g, i) => {
    const win = reviewed.slice(Math.max(0, i - 4), i + 1); return { game_id: g.id, date: g.date, blunders: g.blunders ?? 0, avg5: avg(win.map((x) => x.blunders ?? 0)), accuracy: g.accuracy, opponent: g.opponent };
  });
  const last = reviewed.slice(-10), prev = reviewed.slice(-20, -10);
  out.blunders = { series, recent: avg(last.map((g) => g.blunders ?? 0)), previous: prev.length >= 3 ? avg(prev.map((g) => g.blunders ?? 0)) : null, recentGames: last.length, allTime: avg(reviewed.map((g) => g.blunders ?? 0)) };
  out.accuracy = { series: series.filter((s) => s.accuracy != null).map(({ game_id, date, accuracy }) => ({ game_id, date, accuracy })), recent: avg(last.filter((g) => g.accuracy != null).map((g) => g.accuracy)), previous: prev.length >= 3 ? avg(prev.filter((g) => g.accuracy != null).map((g) => g.accuracy)) : null };
  out.rating = { series: games.filter((g) => g.my_elo && g.tc_class && g.date).map((g) => ({ game_id: g.id, date: g.date, elo: g.my_elo, tc: g.tc_class })) };

  // --- per-move facts
  const moves = all(`SELECT m.game_id, m.ply, m.label, m.phase, m.clock, m.spent, m.explain FROM moves m JOIN games g ON g.id = m.game_id WHERE g.analyzed = 1 AND g.my_color IS NOT NULL AND m.color = g.my_color ${tc ? 'AND g.tc_class = ?' : ''}`, ...(tc ? [tc] : []));
  const ex = (m) => (m.explain ? JSON.parse(m.explain) : null);
  let hung = 0, missedMates = 0, allowedMates = 0, missedCaptures = 0; const hungGames = new Set();
  for (const m of moves) { if (!BAD.has(m.label)) continue; const t = ex(m)?.theme; if (HANG.has(t)) { hung++; hungGames.add(m.game_id); } if (t === 'missed_mate') missedMates++; if (t === 'allowed_mate') allowedMates++; if (t === 'missed_capture') missedCaptures++; }
  out.counts = { hung, hungPerGame: hung / reviewed.length, missedMates, allowedMates, missedCaptures, games: reviewed.length };

  // --- results
  out.results = {
    overall: group(reviewed.length ? games : [], () => 'All'),
    color: group(games, (g) => g.my_color), tc: group(games, (g) => g.tc_class), opening: group(games, (g) => g.opening).filter((r) => r.games >= 2).slice(0, 8),
  };

  // --- mistakes by phase (per 100 of your moves)
  out.phases = ['opening', 'middlegame', 'endgame'].map((ph) => { const ms = moves.filter((m) => m.phase === ph); const bad = ms.filter((m) => BAD.has(m.label)); const bl = ms.filter((m) => m.label === 'blunder'); return { phase: ph, moves: ms.length, bad: bad.length, blunders: bl.length, badPer100: ms.length ? (bad.length / ms.length) * 100 : null, blunderPer100: ms.length ? (bl.length / ms.length) * 100 : null }; });

  // --- time habits (only games that carry clock times)
  const clocked = moves.filter((m) => m.spent != null && m.clock != null);
  const clockGames = new Set(clocked.map((m) => m.game_id));
  if (clockGames.size >= 3 && clocked.length >= 60) {
    const base = new Map(games.map((g) => [g.id, parseInt(g.time_control) || 0]));
    const buckets = [['under 3 s', (m) => m.spent < 3], ['3 to 10 s', (m) => m.spent >= 3 && m.spent < 10], ['over 10 s', (m) => m.spent >= 10]].map(([label, f]) => { const ms = clocked.filter(f); return { label, moves: ms.length, badPct: ms.length ? (ms.filter((m) => BAD.has(m.label)).length / ms.length) * 100 : null }; });
    const low = clocked.filter((m) => base.get(m.game_id) && m.clock < Math.max(10, base.get(m.game_id) * 0.1));
    const rest = clocked.filter((m) => base.get(m.game_id) && !(m.clock < Math.max(10, base.get(m.game_id) * 0.1)));
    out.time = { games: clockGames.size, buckets, trouble: { lowMoves: low.length, lowBadPct: low.length >= 10 ? (low.filter((m) => BAD.has(m.label)).length / low.length) * 100 : null, restBadPct: rest.length ? (rest.filter((m) => BAD.has(m.label)).length / rest.length) * 100 : null } };
  }

  // --- top 3 weaknesses with example games and drills
  const P = getProfile();
  out.weaknesses = P.sections.weaknesses.slice().sort((a, b) => (b.data.weightedShare ?? 0) - (a.data.weightedShare ?? 0)).slice(0, 3).map((w) => ({ id: w.id, title: w.title, detail: w.detail, trend: w.trend, confidence: w.confidence, drill: w.data.drill, evidence: w.evidence.slice(0, 3), theme: w.data.theme }));
  out.themeTitles = THEME_TITLE;
  return out;
}
