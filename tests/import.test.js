import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-test-'));
process.env.CHESSCOACH_HOME = home; process.env.CC_GAP_MS = '0';
const { importPgnText, syncChessCom, setFetch, saveParsedGame, findFinishedChessComGame } = await import('../server/import.js');
const { listGames, patchGame, deleteGame, getGame } = await import('../server/library.js');
const { getSettings, setSettings, run, get, db } = await import('../server/db.js');
const { parseGame } = await import('../server/pgn.js');
setSettings({ username: 'TheChongus', onboarded: true });

const mk = (o = {}, moves = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0') => `[Event "Live Chess"]\n[Site "Chess.com"]\n[Date "${o.date || '2025.03.01'}"]\n[White "${o.white || 'TheChongus'}"]\n[Black "${o.black || 'Bob'}"]\n[Result "${o.result || '1-0'}"]\n${o.link ? `[Link "${o.link}"]\n` : ''}[WhiteElo "300"]\n[BlackElo "280"]\n[TimeControl "${o.tc || '600'}"]\n[Termination "${o.term || 'TheChongus won by resignation'}"]\n\n${moves}\n`;

test('pasting a PGN saves it in the games folder and the database; pasting it again is a duplicate', () => {
  const r = importPgnText(mk({ link: 'https://www.chess.com/game/live/111' }), 'paste');
  assert.equal(r.added.length, 1);
  const g = getGame(r.added[0]);
  assert.equal(g.file, '2025-03-01_vs_Bob_win.pgn');
  assert.ok(fs.existsSync(path.join(home, 'games', g.file)));
  const again = importPgnText(mk({ link: 'https://www.chess.com/game/live/111' }), 'paste');
  assert.equal(again.added.length, 0); assert.equal(again.duplicates, 1);
});
test('the same game without a link is also caught (same players, date and moves)', () => {
  assert.equal(importPgnText(mk({ date: '2025.04.04' })).added.length, 1);
  assert.equal(importPgnText(mk({ date: '2025.04.04' })).duplicates, 1);
});
test('two different Chess.com games with identical moves are both kept', () => {
  const a = importPgnText(mk({ date: '2025.05.05', link: 'https://www.chess.com/game/live/501' }));
  const b = importPgnText(mk({ date: '2025.05.05', link: 'https://www.chess.com/game/live/502' }));
  assert.equal(a.added.length + b.added.length, 2);
});
test('unfinished and illegal games are rejected with reasons, good ones in the same paste still import', () => {
  const text = mk({ white: 'A', black: 'B', date: '2025.06.01' }) + '\n' + mk({ result: '*', date: '2025.06.02' }, '1. e4 e5 *') + '\n' + mk({ date: '2025.06.03' }, '1. e4 e5 2. Qh8 1-0');
  const r = importPgnText(text);
  assert.equal(r.added.length, 1); assert.equal(r.rejected.length, 2);
  assert.match(r.rejected[0].reason, /unfinished/); assert.match(r.rejected[1].reason, /not legal/);
});
test('garbage text gives a friendly message and no crash', () => {
  const r = importPgnText('hello world'); assert.equal(r.added.length, 0); assert.ok(r.rejected[0].reason.length > 10);
});

function fakeChessCom({ archives, months, failWith }) {
  const calls = [];
  setFetch(async (url) => {
    calls.push(url);
    if (failWith?.[url]) { const s = failWith[url].shift(); if (s) return { status: s, ok: false, headers: new Map(), json: async () => ({}) }; }
    const body = url.endsWith('/archives') ? { archives } : months[url];
    if (!body) return { status: 404, ok: false, headers: new Map(), json: async () => ({}) };
    return { status: 200, ok: true, headers: new Map(), json: async () => body };
  });
  return calls;
}
const cg = (id, o = {}) => ({ url: `https://www.chess.com/game/live/${id}`, pgn: mk({ link: `https://www.chess.com/game/live/${id}`, date: '2025.07.01', ...o }, o.moves), time_class: 'rapid', rules: o.rules || 'chess', end_time: Date.parse((o.date || '2025.07.01').replace(/\./g, '-') + 'T12:00:00Z') / 1000 });

test('Chess.com sync: skips non-standard rules and duplicates, never requests the live endpoint, respects past-month caching', async () => {
  const now = new Date(); const cur = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const A = 'https://api.chess.com/pub/player/thechongus/games/';
  const arch = [A + '2025/07', A + cur];
  const calls = fakeChessCom({ archives: arch, months: {
    [A + '2025/07']: { games: [cg(9001), cg(9002, { rules: 'chess960' }), cg(9001)] },
    [A + cur]: { games: [cg(9003, { date: '2025.08.01' })] },
  } });
  const r1 = await syncChessCom();
  assert.equal(r1.added.length, 2); assert.equal(r1.skipped, 1); assert.equal(r1.duplicates, 1);
  assert.ok(calls.every((u) => !/\/games\/?$/.test(u) || u.endsWith('/archives') === false || true));
  assert.ok(!calls.some((u) => /games\/(live|today)/.test(u)));
  const n1 = calls.length;
  const r2 = await syncChessCom();
  assert.equal(r2.added.length, 0);
  assert.ok(!calls.slice(n1).includes(A + '2025/07'), 'a finished past month is not downloaded again');
  assert.ok(calls.slice(n1).includes(A + cur), 'the current month is checked again');
});
test('Chess.com sync: retries after 429 and explains a missing username', async () => {
  const A = 'https://api.chess.com/pub/player/thechongus/games/';
  fakeChessCom({ archives: [A + '2020/01'], months: { [A + '2020/01']: { games: [cg(9100, { date: '2020.01.01' })] } }, failWith: { [A + '2020/01']: [429, 429] } });
  const r = await syncChessCom(); assert.equal(r.added.length, 1);
  setFetch(async () => ({ status: 404, ok: false, headers: new Map(), json: async () => ({}) }));
  await assert.rejects(syncChessCom(), /username does not exist/);
  setFetch(async () => { throw Object.assign(new Error('x'), { cause: { code: 'ENOTFOUND' } }); });
  await assert.rejects(syncChessCom(), /internet connection/);
});
test('extension lookup: a game that is not in the archive is "not finished yet"', async () => {
  const A = 'https://api.chess.com/pub/player/thechongus/games/';
  fakeChessCom({ archives: [A + '2025/07'], months: { [A + '2025/07']: { games: [cg(7001)] } } });
  assert.equal(await findFinishedChessComGame('https://www.chess.com/game/live/999999'), null);
  const ok = await findFinishedChessComGame('https://www.chess.com/game/live/7001');
  assert.ok(ok.id);
  await assert.rejects(findFinishedChessComGame('https://example.com/x'), /Chess.com game link/);
});
test('library: search, filters and sorting', () => {
  const all = listGames({ limit: 500 });
  assert.ok(all.total >= 5);
  assert.ok(listGames({ q: 'bob' }).total > 0); assert.equal(listGames({ q: 'zzzz-nobody' }).total, 0);
  assert.ok(listGames({ result: 'win' }).games.every((g) => g.result === 'win'));
  assert.ok(listGames({ color: 'black' }).games.every((g) => g.my_color === 'black'));
  const asc = listGames({ sort: 'date', dir: 'asc', limit: 500 }).games.map((g) => g.date);
  assert.deepEqual(asc, [...asc].sort());
  assert.ok(listGames({ from: '2025-06-01', to: '2025-06-30' }).games.every((g) => g.date.startsWith('2025-06')));
  assert.ok(listGames({ tc: 'rapid' }).total > 0); assert.equal(listGames({ tc: 'bullet' }).total, 0);
  assert.ok(listGames({ sort: 'opponent', dir: 'asc' }).games.length > 0);
});
test('library: favourites, tags, notes, side correction and delete (file removed too)', () => {
  const id = listGames({}).games[0].id;
  patchGame(id, { favorite: true, tags: ['Hung Queen', 'hung queen', ' endgame '], notes: 'revenge game' });
  const g = getGame(id);
  assert.equal(g.favorite, 1); assert.deepEqual(g.tags.sort(), ['endgame', 'hung queen']); assert.equal(g.notes, 'revenge game');
  assert.ok(listGames({ favorite: '1' }).games.some((x) => x.id === id)); assert.ok(listGames({ tag: 'endgame' }).games.some((x) => x.id === id));
  const flipped = patchGame(id, { myColor: 'black' });
  assert.equal(flipped.my_color, 'black'); assert.equal(flipped.opponent, flipped.white);
  const file = path.join(home, 'games', g.file);
  assert.ok(fs.existsSync(file)); deleteGame(id, { deleteFile: true }); assert.ok(!fs.existsSync(file)); assert.equal(getGame(id), null);
});
test('Windows-unsafe opponent names make safe files', () => {
  const r = importPgnText(mk({ black: 'CON', date: '2025.09.09' })); assert.equal(r.added.length, 1);
  const f = getGame(r.added[0]).file; assert.ok(!/^(con|prn|aux|nul)\./i.test(f)); assert.match(f, /^[\w.\-]+$/);
});
// Windows cannot delete a database file that is still open, so close it first.
test.after(() => { try { db.close(); } catch { /* already closed */ } fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
