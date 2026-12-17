// The player profile ("memory of me"): rebuilt from reviewed games after every review.
// Habits need at least 3 supporting games; recent games count more (half-life: 20 games);
// every conclusion links to the games that support it. You can confirm, dismiss, edit or delete anything.
import fs from 'node:fs';
import path from 'node:path';
import { all, get, run, tx, db, getSettings } from './db.js';
import { THEME_TITLE, THEME_DRILL } from './coach/explain.js';
import { BACKUP_DIR, EXPORT_DIR } from './config.js';
import { gamesDir, activeAccount } from './accounts.js';

export const HALF_LIFE_GAMES = 20;      // a game 20 games ago counts half as much as the newest one
export const MIN_HABIT_GAMES = 3;       // fewer supporting games than this = "early signal", never a "habit"
const BAD = new Set(['inaccuracy', 'mistake', 'blunder']);
const HANG = new Set(['hung_piece', 'moved_into_attack', 'ignored_threat', 'exposed_piece', 'bad_capture']);
const conf = (support, total) => Math.round(Math.min(1, (1 - Math.exp(-support / 4)) * Math.min(1, total / 6)) * 100) / 100;
const pct = (x) => `${Math.round(x * 100)}%`;
const PHASE_NAME = { opening: 'opening', middlegame: 'middlegame', endgame: 'endgame' };

export function rebuildProfile() {
  const games = all(`SELECT id, date, end_time, result, my_color, opening, tc_class, accuracy, blunders, mistakes, inaccuracies, opponent, termination, time_control, has_clock
    FROM games WHERE analyzed = 1 AND my_color IS NOT NULL ORDER BY COALESCE(end_time, date) DESC, id DESC`);
  const N = games.length;
  const items = []; // { key, kind, title, detail, confidence, evidence, data, trend }
  const gameIdx = new Map(games.map((g, i) => [g.id, i]));
  const weight = (gid) => Math.pow(0.5, gameIdx.get(gid) / HALF_LIFE_GAMES);
  const totalW = games.reduce((a, g) => a + weight(g.id), 0) || 1;
  const gName = (g) => `vs ${g.opponent || '?'}${g.date ? ' (' + g.date + ')' : ''}`;

  if (N) {
    const moves = all(`SELECT m.game_id, m.ply, m.san, m.label, m.phase, m.win_loss, m.accuracy, m.clock, m.spent, m.explain FROM moves m JOIN games g ON g.id = m.game_id WHERE g.analyzed = 1 AND g.my_color IS NOT NULL AND m.color = g.my_color`)
      .map((m) => ({ ...m, ex: m.explain ? JSON.parse(m.explain) : null }));
    const byGame = new Map(); for (const m of moves) (byGame.get(m.game_id) || byGame.set(m.game_id, []).get(m.game_id)).push(m);
    const gm = new Map(games.map((g) => [g.id, g]));

    // ---------- recurring mistakes (by theme)
    const themes = {};
    for (const m of moves) {
      if (!BAD.has(m.label) || !m.ex || ['unclear', 'opponent_slip'].includes(m.ex.theme)) continue;
      const t = (themes[m.ex.theme] ||= { games: new Map(), occ: 0, pieces: {} });
      t.occ++; t.games.set(m.game_id, [...(t.games.get(m.game_id) || []), m.ply]);
      if (m.ex.evidence?.piece) t.pieces[m.ex.evidence.piece] = (t.pieces[m.ex.evidence.piece] || 0) + 1;
    }
    const half = Math.min(10, Math.floor(N / 2));
    const rate = (t, from, to) => { let c = 0, n = 0; for (let i = from; i < Math.min(to, N); i++) { n++; c += (t.games.get(games[i].id) || []).length; } return n ? c / n : 0; };
    for (const [theme, t] of Object.entries(themes).sort((a, b) => b[1].games.size - a[1].games.size)) {
      const support = t.games.size; const early = support < MIN_HABIT_GAMES;
      const wShare = [...t.games.keys()].reduce((a, id) => a + weight(id), 0) / totalW;
      let trend = null;
      if (N >= 8 && !early) { const r = rate(t, 0, half), o = rate(t, half, half * 2); trend = o === 0 ? (r > 0 ? 'worsening' : 'steady') : r <= o * 0.6 ? 'improving' : r >= o * 1.5 ? 'worsening' : 'steady'; }
      const evidence = [...t.games.entries()].sort((a, b) => gameIdx.get(a[0]) - gameIdx.get(b[0])).slice(0, 6).map(([gid, plies]) => ({ game_id: gid, ply: plies[0], label: gName(gm.get(gid)) }));
      items.push({
        key: `theme:${theme}`, kind: early ? 'signal' : 'weakness', title: THEME_TITLE[theme],
        detail: early ? `Seen ${t.occ} time${t.occ === 1 ? '' : 's'} in ${support} game${support === 1 ? '' : 's'}. That's too few to call it a habit, so keep an eye on it.`
          : `Happened in ${support} of your ${N} reviewed games (${t.occ} times)${t.occ > support ? '' : ''}. Recent games count more: about ${pct(wShare)} of your recent play shows it.`,
        confidence: early ? Math.min(0.35, conf(support, N)) : conf(support, N), evidence, trend, data: { theme, support, occurrences: t.occ, games: N, drill: THEME_DRILL[theme] || null, weightedShare: Math.round(wShare * 100) / 100 },
      });
    }
    // pieces hung
    const hangPieces = {}; let hangTotal = 0; const hangGames = new Set();
    for (const [theme, t] of Object.entries(themes)) if (HANG.has(theme)) { for (const [p, c] of Object.entries(t.pieces)) { hangPieces[p] = (hangPieces[p] || 0) + c; hangTotal += c; } for (const g of t.games.keys()) hangGames.add(g); }
    if (hangTotal) {
      const nm = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen' };
      const top = Object.entries(hangPieces).sort((a, b) => b[1] - a[1]);
      items.push({ key: 'pieces:hung', kind: 'piece', title: 'Pieces you lose most often', detail: top.map(([p, c]) => `${nm[p]}s ×${c}`).join(', ') + `. Counted across ${hangGames.size} game${hangGames.size === 1 ? '' : 's'}.`,
        confidence: hangGames.size < MIN_HABIT_GAMES ? Math.min(0.35, conf(hangGames.size, N)) : conf(hangGames.size, N), evidence: [...hangGames].slice(0, 6).map((gid) => ({ game_id: gid, label: gName(gm.get(gid)) })), data: { pieces: hangPieces, games: hangGames.size } });
    }

    // ---------- blunder rate and improvement
    const bl = (g) => g.blunders ?? 0;
    const recent = games.slice(0, half), older = games.slice(half, half * 2);
    const avg = (a, f) => (a.length ? a.reduce((s, g) => s + f(g), 0) / a.length : null);
    if (N >= 4) {
      const r = avg(recent, bl), o = older.length >= 3 ? avg(older, bl) : null;
      let trend = null, txt = `${r.toFixed(1)} blunders per game over your latest ${recent.length} games.`;
      if (o != null) { trend = r <= o * 0.75 ? 'improving' : r >= o * 1.3 ? 'worsening' : 'steady'; txt += ` Before that: ${o.toFixed(1)}.`; }
      items.push({ key: 'stat:blunders', kind: trend === 'improving' ? 'strength' : 'trend', title: trend === 'improving' ? 'You are blundering less' : 'Your blunder rate', detail: txt, confidence: conf(N, N) * (o != null ? 1 : 0.6), trend, evidence: recent.slice(0, 5).map((g) => ({ game_id: g.id, label: gName(g) })), data: { recent: r, older: o } });
    }

    // ---------- phases
    const phaseAcc = {}, phaseBad = {};
    for (const m of moves) { (phaseAcc[m.phase] ||= []).push(m.accuracy); if (BAD.has(m.label)) phaseBad[m.phase] = (phaseBad[m.phase] || 0) + 1; }
    const overall = moves.reduce((a, m) => a + m.accuracy, 0) / moves.length;
    const badTotal = Object.values(phaseBad).reduce((a, b) => a + b, 0);
    for (const [ph, arr] of Object.entries(phaseAcc)) {
      const a = arr.reduce((x, y) => x + y, 0) / arr.length;
      if (arr.length >= 30 && N >= 5 && a >= overall + 2) items.push({ key: `strength:phase:${ph}`, kind: 'strength', title: `Solid in the ${PHASE_NAME[ph]}`, detail: `Your accuracy in the ${PHASE_NAME[ph]} is ${a.toFixed(0)}%, above your overall ${overall.toFixed(0)}%.`, confidence: conf(Math.min(arr.length / 8, N), N), evidence: [], data: { accuracy: a, moves: arr.length } });
      if (badTotal >= 8 && (phaseBad[ph] || 0) / badTotal > 0.5 && N >= 5) items.push({ key: `weak:phase:${ph}`, kind: 'weakness', title: `Most slips happen in the ${PHASE_NAME[ph]}`, detail: `${pct(phaseBad[ph] / badTotal)} of your inaccuracies, mistakes and blunders come in the ${PHASE_NAME[ph]}.`, confidence: conf(N, N) * 0.8, evidence: [], data: { share: phaseBad[ph] / badTotal } });
    }
    const clean = games.filter((g) => bl(g) === 0);
    if (N >= 5 && clean.length / N >= 0.3) items.push({ key: 'strength:clean', kind: 'strength', title: 'You often play blunder-free games', detail: `${clean.length} of your ${N} reviewed games had no blunders at all.`, confidence: conf(clean.length, N), evidence: clean.slice(0, 5).map((g) => ({ game_id: g.id, label: gName(g) })), data: {} });
    const mates = moves.filter((m) => m.ex?.theme === 'praise_mate'), frees = moves.filter((m) => m.ex?.theme === 'praise_free');
    if (mates.length >= 2) items.push({ key: 'strength:mates', kind: 'strength', title: 'You finish games with checkmate', detail: `You delivered checkmate in ${mates.length} reviewed games.`, confidence: conf(mates.length, N), evidence: mates.slice(0, 5).map((m) => ({ game_id: m.game_id, ply: m.ply, label: gName(gm.get(m.game_id)) })), data: {} });
    const freeGames = new Set(frees.map((m) => m.game_id));
    if (freeGames.size >= MIN_HABIT_GAMES) items.push({ key: 'strength:free', kind: 'strength', title: 'You spot unprotected pieces', detail: `You grabbed a free piece in ${freeGames.size} games. Keep looking for them.`, confidence: conf(freeGames.size, N), evidence: frees.slice(0, 5).map((m) => ({ game_id: m.game_id, ply: m.ply, label: gName(gm.get(m.game_id)) })), data: {} });

    // ---------- openings (3+ games)
    const op = {};
    for (const g of games) { if (!g.opening) continue; const k = `${g.my_color}|${g.opening}`; (op[k] ||= []).push(g); }
    for (const [k, gs] of Object.entries(op).filter(([, v]) => v.length >= 3).sort((a, b) => b[1].length - a[1].length).slice(0, 8)) {
      const [color, name] = k.split('|'); const w = gs.filter((g) => g.result === 'win').length, d = gs.filter((g) => g.result === 'draw').length, l = gs.length - w - d;
      const acc = avg(gs.filter((g) => g.accuracy != null), (g) => g.accuracy);
      items.push({ key: `opening:${k}`, kind: 'opening', title: `${name} (as ${color})`, detail: `${gs.length} games: ${w} won, ${d} drawn, ${l} lost${acc != null ? ` · average accuracy ${acc.toFixed(0)}%` : ''}.`, confidence: conf(gs.length * 1.5, N), evidence: gs.slice(0, 5).map((g) => ({ game_id: g.id, label: gName(g) })), data: { games: gs.length, w, d, l, color, name } });
    }

    // ---------- time habits (needs clock data in at least 5 games)
    const clockGames = games.filter((g) => g.has_clock);
    if (clockGames.length >= 5) {
      const tm = clockGames.flatMap((g) => (byGame.get(g.id) || []).filter((m) => m.spent != null).map((m) => ({ ...m, base: parseInt(gm.get(g.id).time_control) || 0 })));
      const bad = tm.filter((m) => BAD.has(m.label)), fast = (m) => m.spent < 3;
      if (bad.length >= 8) {
        const fb = bad.filter(fast).length / bad.length, fa = tm.filter(fast).length / tm.length;
        if (fb >= fa + 0.15) items.push({ key: 'time:fast', kind: 'time', title: 'Your mistakes come when you move fast', detail: `${pct(fb)} of your mistakes were played in under 3 seconds, although only ${pct(fa)} of all your moves are that quick. Slowing down on important moves would help.`, confidence: conf(clockGames.length, N) * Math.min(1, bad.length / 15), evidence: bad.filter(fast).slice(0, 5).map((m) => ({ game_id: m.game_id, ply: m.ply, label: gName(gm.get(m.game_id)) })), data: { fastBad: fb, fastAll: fa } });
      }
      const low = tm.filter((m) => m.clock != null && m.base && m.clock < Math.max(10, m.base * 0.1)), norm = tm.filter((m) => m.clock != null && m.base && m.clock >= Math.max(10, m.base * 0.1));
      if (low.length >= 20 && norm.length >= 20) {
        const lr = low.filter((m) => BAD.has(m.label)).length / low.length, nr = norm.filter((m) => BAD.has(m.label)).length / norm.length;
        if (lr >= nr * 1.4) items.push({ key: 'time:trouble', kind: 'time', title: 'Time trouble hurts your play', detail: `When you have under 10% of your clock left, ${pct(lr)} of your moves are mistakes, versus ${pct(nr)} the rest of the time.`, confidence: conf(clockGames.length, N) * 0.8, evidence: [], data: { low: lr, normal: nr } });
      }
    }
    // ---------- endgames
    const eg = games.filter((g) => (byGame.get(g.id) || []).filter((m) => m.phase === 'endgame').length >= 8);
    if (eg.length >= 3) {
      const acc = avg(eg, (g) => { const a = byGame.get(g.id).filter((m) => m.phase === 'endgame'); return a.reduce((s, m) => s + m.accuracy, 0) / a.length; });
      const w = eg.filter((g) => g.result === 'win').length, d = eg.filter((g) => g.result === 'draw').length;
      items.push({ key: 'endgame:summary', kind: 'endgame', title: 'Your endgames', detail: `${eg.length} games reached an endgame: ${w} won, ${d} drawn, ${eg.length - w - d} lost. Endgame accuracy ${acc.toFixed(0)}%.`, confidence: conf(eg.length * 1.5, N), evidence: eg.slice(0, 5).map((g) => ({ game_id: g.id, label: gName(g) })), data: { games: eg.length, accuracy: acc } });
    }
  }
  // ---------- puzzles
  for (const r of all(`SELECT p.theme, SUM(pp.attempts) a, SUM(pp.correct) c FROM puzzle_progress pp JOIN puzzles p ON p.id = pp.puzzle_id GROUP BY p.theme HAVING a >= 5`)) {
    const rate = r.c / r.a;
    items.push({ key: `puzzle:${r.theme}`, kind: 'puzzle', title: `Puzzles: ${r.theme}`, detail: `You solved ${r.c} of ${r.a} attempts (${pct(rate)}).`, confidence: conf(r.a / 2, 6), evidence: [], data: { attempts: r.a, correct: r.c, rate } });
  }

  // ---------- save (user corrections survive)
  tx(() => {
    const existing = new Map(all('SELECT id, key, status FROM profile_items').map((r) => [r.key, r]));
    const seen = new Set();
    for (const it of items) {
      seen.add(it.key);
      const row = existing.get(it.key);
      const vals = [it.kind, it.title, it.detail, it.confidence, JSON.stringify(it.evidence || []), JSON.stringify(it.data || {}), it.trend || null];
      if (row) run("UPDATE profile_items SET kind=?, title=?, detail=?, confidence=?, evidence=?, data=?, trend=?, updated_at=datetime('now') WHERE id=?", ...vals, row.id);
      else run('INSERT INTO profile_items (kind, title, detail, confidence, evidence, data, trend, key) VALUES (?,?,?,?,?,?,?,?)', ...vals, it.key);
    }
    for (const [key, row] of existing) if (!seen.has(key) && row.status === 'auto') run('DELETE FROM profile_items WHERE id = ?', row.id);
  });
  return { games: N, items: items.length };
}

export function getProfile({ includeHidden = false } = {}) {
  const rows = all('SELECT * FROM profile_items ORDER BY confidence DESC, id').map((r) => ({ ...r, evidence: JSON.parse(r.evidence || '[]'), data: JSON.parse(r.data || '{}') }));
  const visible = rows.filter((r) => !['dismissed', 'deleted'].includes(r.status));
  const hidden = rows.filter((r) => r.status === 'dismissed');
  const games = get('SELECT COUNT(*) n FROM games WHERE analyzed = 1 AND my_color IS NOT NULL').n;
  const by = (k) => visible.filter((r) => k.includes(r.kind));
  return {
    games, halfLife: HALF_LIFE_GAMES, minHabitGames: MIN_HABIT_GAMES,
    sections: { weaknesses: by(['weakness']), signals: by(['signal']), strengths: by(['strength']), trends: by(['trend']), pieces: by(['piece']), openings: by(['opening']), habits: by(['time', 'endgame', 'puzzle']) },
    hidden: includeHidden ? hidden : hidden.map((h) => ({ id: h.id, title: h.title, status: h.status })),
    memory: all('SELECT * FROM memory ORDER BY pinned DESC, id DESC'),
  };
}
export function patchItem(id, { status, user_note }) {
  const ok = ['auto', 'confirmed', 'dismissed', 'edited', 'deleted'];
  if (status && !ok.includes(status)) return false;
  if (status) run("UPDATE profile_items SET status = ?, updated_at = datetime('now') WHERE id = ?", status, id);
  if (typeof user_note === 'string') run("UPDATE profile_items SET user_note = ?, status = CASE WHEN status IN ('auto','confirmed') THEN 'edited' ELSE status END WHERE id = ?", user_note.slice(0, 1000), id);
  return true;
}

// ---------- memory (goals, preferences, advice, lessons)
export const addMemory = (kind, text, source = 'user') => Number(run('INSERT INTO memory (kind, text, source) VALUES (?,?,?)', kind, String(text).slice(0, 1000), source).lastInsertRowid);
export function recordAdvice(gameId, practice) {
  if (!practice) return;
  const last = get("SELECT text FROM memory WHERE kind = 'advice' ORDER BY id DESC LIMIT 1");
  if (last?.text === practice) return;
  addMemory('advice', practice, 'coach');
}

// ---------- backup / export / wipe
export function backupNow() {
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const file = path.join(BACKUP_DIR, `chesscoach-backup-${(activeAccount().username || 'account').replace(/[^\w-]/g, '')}-${stamp}.db`);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  return file;
}
export function exportData({ withPgn = false } = {}) {
  const s = getSettings(); delete s.ollamaUrl;
  return {
    app: 'chess-coach', exportedAt: new Date().toISOString(), settings: s,
    profile: all('SELECT key, kind, title, detail, confidence, status, user_note, trend, evidence, data FROM profile_items'),
    memory: all('SELECT kind, text, source, pinned, created_at FROM memory'), lessons: all('SELECT title, body, created_at FROM lessons'),
    games: all('SELECT uid, url, date, white, black, my_color, result, termination, time_control, opening, accuracy, blunders, mistakes, inaccuracies, favorite, notes, analyzed FROM games').map((g) => ({ ...g, tags: all('SELECT t.tag FROM tags t JOIN games x ON x.id = t.game_id WHERE x.uid = ?', g.uid).map((t) => t.tag), ...(withPgn ? { pgn: get('SELECT pgn FROM games WHERE uid = ?', g.uid).pgn } : {}) })),
    puzzleProgress: all('SELECT p.uid, p.theme, pp.box, pp.due, pp.attempts, pp.correct FROM puzzle_progress pp JOIN puzzles p ON p.id = pp.puzzle_id'),
  };
}
export function wipeProfile() { run('DELETE FROM profile_items'); run("DELETE FROM memory WHERE kind IN ('advice','lesson')"); }
export function wipeEverything() {
  tx(() => { for (const t of ['puzzle_progress', 'puzzles', 'puzzle_bank_seen', 'training_days', 'chat_messages', 'lessons', 'memory', 'profile_items', 'moves', 'analyses', 'tags', 'eval_cache', 'games']) run(`DELETE FROM ${t}`); run("DELETE FROM settings WHERE key LIKE 'kv:%'"); });
  const dir = gamesDir(); for (const f of fs.readdirSync(dir)) if (/\.pgn$/i.test(f)) fs.unlinkSync(path.join(dir, f));
}
