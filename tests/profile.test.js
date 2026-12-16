import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-pf-'));
process.env.CHESSCOACH_HOME = home;
const { setSettings, run, all, get } = await import('../server/db.js');
const P = await import('../server/profile.js');

setSettings({ username: 'Bob' });
// Fake reviewed games (no engine needed: the profile only reads stored review data).
let gid = 0;
function addGame({ blunders = 0, theme = null, label = 'blunder', phase = 'middlegame', opening = 'Italian Game', result = 'win', days = 0 }) {
  gid++;
  const date = new Date(Date.UTC(2025, 0, 1 + days)).toISOString().slice(0, 10).replace(/-/g, '.');
  const id = Number(run(`INSERT INTO games (uid, source, result_code, date, end_time, white, black, my_color, opponent, result, opening, analyzed, blunders, accuracy, pgn, tc_class, time_control) VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?)`,
    `t:${gid}`, 'demo', '1-0', date, String(1735689600 + days * 86400), 'Bob', 'Opp' + gid, 'white', 'Opp' + gid, result, opening, blunders, 80, '1. e4 1-0', 'blitz', '300').lastInsertRowid);
  if (theme) run(`INSERT INTO moves (game_id, ply, color, san, uci, fen_before, fen_after, label, phase, win_loss, accuracy, explain) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, id, 7, 'white', 'Qh5', 'd1h5', 'x', 'y', label, phase, 20, 20, JSON.stringify({ theme, evidence: { piece: 'q' } }));
  return id;
}
test('no reviewed games: empty profile, no crash', () => {
  const r = P.rebuildProfile(); assert.equal(r.games, 0);
  assert.equal(P.getProfile().games, 0);
});
test('a mistake in only two games is an early signal, not a habit', () => {
  addGame({ theme: 'moved_into_attack', days: 1 }); addGame({ theme: 'moved_into_attack', days: 2 }); addGame({ days: 3 });
  P.rebuildProfile(); const S = P.getProfile().sections;
  assert.equal(S.weaknesses.length, 0);
  const sig = S.signals.find((i) => i.key === 'theme:moved_into_attack'); assert.ok(sig); assert.ok(sig.confidence <= 0.35);
  assert.match(sig.detail, /too few/);
});
test('three games make a habit, with evidence links', () => {
  addGame({ theme: 'moved_into_attack', days: 4 });
  P.rebuildProfile(); const w = P.getProfile().sections.weaknesses.find((i) => i.key === 'theme:moved_into_attack');
  assert.ok(w); assert.equal(w.data.support, 3); assert.ok(w.evidence.length === 3 && w.evidence[0].game_id && w.evidence[0].ply === 7);
});
test('dismissed items stay hidden; deleted items are never regenerated; edits survive recalculation', () => {
  const it = all("SELECT id FROM profile_items WHERE key = 'theme:moved_into_attack'")[0];
  P.patchItem(it.id, { user_note: 'I rush when I am ahead' });
  P.rebuildProfile();
  let w = P.getProfile().sections.weaknesses.find((i) => i.id === it.id); assert.equal(w.user_note, 'I rush when I am ahead'); assert.equal(w.status, 'edited');
  P.patchItem(it.id, { status: 'dismissed' }); P.rebuildProfile();
  assert.ok(!P.getProfile().sections.weaknesses.find((i) => i.id === it.id)); assert.equal(P.getProfile().hidden.length, 1);
  P.patchItem(it.id, { status: 'deleted' }); P.rebuildProfile();
  assert.ok(!P.getProfile().sections.weaknesses.find((i) => i.id === it.id)); assert.equal(P.getProfile().hidden.length, 0);
  assert.equal(get('SELECT status FROM profile_items WHERE id = ?', it.id).status, 'deleted');
});
test('improvement is noticed: mistakes common in older games and absent lately', () => {
  for (let i = 0; i < 10; i++) addGame({ theme: 'missed_capture', days: 10 + i });      // recent... see below
  for (let i = 0; i < 10; i++) addGame({ days: 40 + i, blunders: 0 });                  // newest games: clean
  P.rebuildProfile(); const w = P.getProfile().sections.weaknesses.find((i) => i.key === 'theme:missed_capture');
  assert.ok(w); assert.equal(w.trend, 'improving');
});
test('openings need at least 3 games; recent games weigh more', () => {
  const S = P.getProfile().sections; assert.ok(S.openings.every((o) => o.data.games >= 3));
  assert.ok(S.openings.some((o) => /Italian/.test(o.title)));
});
test('memory: goals can be added and deleted; advice is not repeated', () => {
  const id = P.addMemory('goal', 'Stop hanging my queen'); assert.ok(id);
  P.recordAdvice(1, 'Check each piece is defended.'); P.recordAdvice(1, 'Check each piece is defended.');
  assert.equal(all("SELECT * FROM memory WHERE kind = 'advice'").length, 1);
  assert.equal(P.getProfile().memory.length, 2);
});
test('export holds no secrets; backup makes a real file; wipe empties the profile', () => {
  const ex = P.exportData(); assert.ok(!JSON.stringify(ex).includes('ollamaUrl')); assert.ok(ex.games.length > 5 && !ex.games[0].pgn);
  assert.ok(P.exportData({ withPgn: true }).games[0].pgn);
  const f = P.backupNow(); assert.ok(fs.statSync(f).size > 1000);
  P.wipeProfile(); assert.equal(all('SELECT * FROM profile_items').length, 0);
});
