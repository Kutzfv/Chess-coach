import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import http from 'node:http';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-ext-'));
process.env.CHESSCOACH_HOME = home;
const { setSettings } = await import('../server/db.js');
const { setFetch } = await import('../server/import.js');
const { createApp } = await import('../server/app.js');
setSettings({ username: 'TheChongus', autoAnalyze: false });   // keep Stockfish out of this test
const extDir = new URL('../extension/', import.meta.url);
const lib = (() => { const sandbox = { URL, globalThis: null }; sandbox.globalThis = sandbox; vm.runInNewContext(fs.readFileSync(new URL('lib.js', extDir), 'utf8'), sandbox); return sandbox.CCLib; })();

test('game page addresses are understood (live, daily, review page, other languages, UUID ids)', () => {
  assert.deepEqual({ ...lib.parseGameUrl('https://www.chess.com/game/live/12345678901') }, { type: 'live', id: '12345678901', url: 'https://www.chess.com/game/live/12345678901' });
  assert.equal(lib.parseGameUrl('https://www.chess.com/game/daily/555?tab=review').id, '555');
  assert.equal(lib.parseGameUrl('https://www.chess.com/analysis/game/live/777/analysis').id, '777');
  assert.equal(lib.parseGameUrl('https://www.chess.com/es/game/live/42').id, '42');
  assert.equal(lib.parseGameUrl('https://www.chess.com/game/live/92195a45-f8ff-11f1-8dc0-ac8c1c01000f').id, '92195a45-f8ff-11f1-8dc0-ac8c1c01000f');
  for (const bad of ['https://www.chess.com/play/online', 'https://www.chess.com/home', 'https://evil.example/game/live/123', 'https://www.chess.com.evil.example/game/live/123', 'not a url', 'https://www.chess.com/game/live/']) assert.equal(lib.parseGameUrl(bad), null, bad);
});
test('messages shown to the player are clear for every outcome', () => {
  assert.match(lib.describe({ error: 'app_not_running' }).text, /not running.*START-CHESS-COACH/);
  assert.equal(lib.describe({ status: 'ok', isNew: true }).state, 'ok');
  assert.match(lib.describe({ status: 'pending' }).text, /only reviews finished games/);
  assert.equal(lib.describe({ status: 'error', message: 'Only standard chess games can be reviewed.' }).text, 'Only standard chess games can be reviewed.');
});
test('manifest asks for as little as possible', () => {
  const m = JSON.parse(fs.readFileSync(new URL('manifest.json', extDir), 'utf8'));
  assert.equal(m.manifest_version, 3);
  assert.deepEqual(m.permissions, ['storage']);                           // no tabs, no history, no cookies
  assert.deepEqual(m.host_permissions, ['http://127.0.0.1:8765/*']);      // only the app on this computer
  assert.deepEqual(m.content_scripts.map((c) => c.matches), [['https://www.chess.com/*']]);
  assert.ok(!JSON.stringify(m).includes('<all_urls>') && !m.web_accessible_resources && !m.externally_connectable);
  for (const f of ['background.js', 'content.js', 'lib.js', 'popup.html', 'popup.js', ...Object.values(m.icons)]) assert.ok(fs.existsSync(new URL(f, extDir)), f);
});
test('the extension code has no remote code or tracking', () => {
  for (const f of ['background.js', 'content.js', 'popup.js', 'popup.html', 'lib.js']) { const t = fs.readFileSync(new URL(f, extDir), 'utf8'); assert.ok(!/eval\(|new Function|https?:\/\/(?!127\.0\.0\.1|www\.chess\.com|localhost)/.test(t.replace(/https?:\/\/www\.w3\.org[^"']*/g, '')), f); }
});

// ---- the app side
const app = createApp(); const srv = await new Promise((r) => { const s = http.createServer(app).listen(0, '127.0.0.1', () => r(s)); });
const port = srv.address().port;
const req = (method, p, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const r = http.request({ host: '127.0.0.1', port, path: p, method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers } }, (res) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, json: (() => { try { return JSON.parse(d); } catch { return null; } })() })); });
  r.on('error', reject); if (body) r.write(JSON.stringify(body)); r.end();
});
test.after(() => { srv.closeAllConnections?.(); srv.close(); });
const EXT = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';

test('extension may use /api/extension/* only; other sites may not use the app at all', async () => {
  assert.equal((await req('GET', '/api/extension/hello', { headers: { Origin: EXT } })).json.ok, true);
  assert.equal((await req('GET', '/api/extension/hello', { headers: { Origin: EXT } })).headers['access-control-allow-origin'], EXT);
  assert.equal((await req('GET', '/api/games', { headers: { Origin: EXT } })).status, 403);
  assert.equal((await req('GET', '/api/settings', { headers: { Origin: EXT } })).status, 403);
  assert.equal((await req('POST', '/api/extension/review', { headers: { Origin: EXT }, body: { url: 'x' } })).status, 403);            // needs X-ChessCoach
  assert.equal((await req('GET', '/api/games', { headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await req('POST', '/api/settings', { headers: { Origin: 'https://www.chess.com', 'X-ChessCoach': '1' }, body: { username: 'x' } })).status, 403);
  assert.equal((await req('GET', '/api/games', { headers: { Host: 'evil.example' } })).status, 403);
});
test('an unfinished game is "pending", repeated checks do not hammer Chess.com, a finished one is saved', async () => {
  let calls = 0; const A = 'https://api.chess.com/pub/player/thechongus/games/';
  const month = { games: [] };
  setFetch(async (url) => { calls++; const body = url.endsWith('/archives') ? { archives: [A + '2025/07'] } : month; return { status: 200, ok: true, headers: new Map(), json: async () => body }; });
  const H = { Origin: EXT, 'X-ChessCoach': '1' };
  const a = await req('POST', '/api/extension/review', { headers: H, body: { url: 'https://www.chess.com/game/live/4242' } }); assert.equal(a.status, 202); assert.equal(a.json.status, 'pending');
  const first = calls; assert.ok(first >= 2);
  const b = await req('POST', '/api/extension/review', { headers: H, body: { url: 'https://www.chess.com/game/live/4242' } }); assert.equal(b.json.status, 'pending'); assert.equal(calls, first, 'second check came from the 20 second memory');
  const bad = await req('POST', '/api/extension/review', { headers: H, body: { url: 'https://example.com/game/live/1' } }); assert.equal(bad.status, 400); assert.match(bad.json.message, /Chess.com game link/);
  month.games.push({ url: 'https://www.chess.com/game/live/5555', pgn: '[Event "Live Chess"]\n[Site "Chess.com"]\n[Date "2025.07.01"]\n[White "TheChongus"]\n[Black "Zed"]\n[Result "1-0"]\n[TimeControl "600"]\n[Link "https://www.chess.com/game/live/5555"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0\n', time_class: 'rapid', rules: 'chess', end_time: 1751400000, white: { username: 'TheChongus', rating: 300, result: 'win' }, black: { username: 'Zed', rating: 310, result: 'checkmated' } });
  const ok = await req('POST', '/api/extension/review', { headers: H, body: { url: 'https://www.chess.com/game/live/5555' } });
  assert.equal(ok.json.status, 'ok'); assert.ok(ok.json.isNew); assert.match(ok.json.reviewUrl, /^http:\/\/127\.0\.0\.1:\d+\/#\/review\/\d+$/);
  assert.ok(fs.readdirSync(path.join(home, 'games')).some((f) => /vs_Zed/.test(f)), 'the game was saved in the games folder');
  const again = await req('POST', '/api/extension/review', { headers: H, body: { url: 'https://www.chess.com/game/live/5555' } }); assert.equal(again.json.isNew, false);
});
