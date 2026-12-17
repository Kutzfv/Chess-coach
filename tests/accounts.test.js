import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cc-acct-'));
const home = tmp();
process.env.CHESSCOACH_HOME = home; process.env.CC_GAP_MS = '0';
const { importPgnText, setFetch, stopWatcher } = await import('../server/import.js');
const { getSettings, setSettings, get, db } = await import('../server/db.js');
const { listAccounts, activeAccount } = await import('../server/accounts.js');
const { addAccount, switchAccount, removeAccount, accountList, checkUsername } = await import('../server/accountmgr.js');
const { createApp } = await import('../server/app.js');

const pgn = (white, black, link) => `[Event "Live Chess"]\n[Site "Chess.com"]\n[Date "2025.03.01"]\n[White "${white}"]\n[Black "${black}"]\n[Result "1-0"]\n[Link "${link}"]\n[WhiteElo "800"]\n[BlackElo "790"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0\n`;
const player = (name) => async () => ({ status: 200, ok: true, headers: new Map(), json: async () => ({ username: name.toLowerCase(), url: `https://www.chess.com/member/${name}` }) });

setSettings({ autoAnalyze: false });   // switching would otherwise start Stockfish reviews of the test games
test.after(async () => { await stopWatcher(); try { db.close(); } catch { /* already closed */ } fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

test('a brand-new install has one empty account, and the username belongs to it', () => {
  assert.equal(listAccounts().length, 1);
  assert.equal(getSettings().username, '');
  setSettings({ username: 'Alice' });
  assert.equal(activeAccount().username, 'Alice'); assert.equal(getSettings().username, 'Alice');
});

test('each account keeps its own games; computer settings are shared', async () => {
  setSettings({ username: 'Alice', mode: 'standard' });
  const g = importPgnText(pgn('Alice', 'Rival', 'https://www.chess.com/game/live/1'), 'paste');
  assert.equal(g.added.length, 1);
  setFetch(player('Bob'));
  const r = await addAccount('bob');
  assert.equal(r.account.username, 'Bob', 'takes the capital letters from Chess.com');
  assert.equal(r.verified, true);
  assert.equal(activeAccount().username, 'Bob');
  assert.equal(get('SELECT COUNT(*) AS n FROM games').n, 0, "Bob does not see Alice's games");
  assert.equal(getSettings().mode, 'standard', 'mode is a setting of the computer, not of one account');
  importPgnText(pgn('Rival', 'Bob', 'https://www.chess.com/game/live/2'), 'paste');
  assert.ok(fs.existsSync(path.join(home, 'games', 'acct-bob')), "Bob's PGN files go in their own folder");
  assert.equal(fs.readdirSync(path.join(home, 'games')).filter((f) => f.endsWith('.pgn')).length, 1, "and not into Alice's folder");
  await switchAccount('main');
  assert.equal(getSettings().username, 'Alice');
  assert.equal(get('SELECT COUNT(*) AS n FROM games').n, 1); assert.equal(get('SELECT white FROM games').white, 'Alice');
  const list = accountList();
  assert.deepEqual(list.map((a) => [a.username, a.games, a.active]), [['Alice', 1, true], ['Bob', 1, false]], 'the list counts the other account without switching to it');
});

test('a name Chess.com does not know is refused and leaves nothing behind; offline is allowed but unverified', async () => {
  setFetch(async () => ({ status: 404, ok: false, headers: new Map(), json: async () => ({}) }));
  await assert.rejects(addAccount('nobodyhere'), (e) => e.code === 'notfound');
  assert.equal(listAccounts().length, 2);
  setFetch(async () => { throw Object.assign(new Error('x'), { cause: { code: 'ENOTFOUND' } }); });
  assert.deepEqual(await checkUsername('Carol'), { username: 'Carol', verified: false });
  const r = await addAccount('Carol');
  assert.equal(r.verified, false); assert.equal(listAccounts().length, 3);
  await switchAccount('main');
});

test('bad names and repeats are refused', async () => {
  await assert.rejects(addAccount('two words'), (e) => e.code === 'badname');
  await assert.rejects(addAccount('x'), (e) => e.code === 'badname');
  await assert.rejects(addAccount('BOB'), (e) => e.code === 'exists' && e.id === 'u-bob', 'the same name in other letters is the same account');
});

test('removing an account deletes its data, never the active one, never the last one', async () => {
  assert.throws(() => removeAccount('main'), (e) => e.code === 'active');
  const bob = path.join(home, 'data', 'acct-bob.db');
  assert.ok(fs.existsSync(bob));
  removeAccount('u-bob');
  assert.ok(!fs.existsSync(bob) && !fs.existsSync(path.join(home, 'games', 'acct-bob')));
  removeAccount('u-carol');
  assert.deepEqual(listAccounts().map((a) => a.id), ['main']);
  assert.throws(() => removeAccount('main'), (e) => e.code === 'last');
});

test("removing the first account keeps the other accounts' folders", async () => {
  setFetch(player('Dave')); await addAccount('Dave');
  importPgnText(pgn('Dave', 'Rival', 'https://www.chess.com/game/live/9'), 'paste');
  const dave = path.join(home, 'games', 'acct-dave');
  assert.equal(fs.readdirSync(dave).length, 1);
  removeAccount('main');
  assert.equal(fs.readdirSync(dave).length, 1, "Dave's game file is still there");
  assert.equal(fs.readdirSync(path.join(home, 'games')).filter((f) => f.endsWith('.pgn')).length, 0, "Alice's file is gone");
  assert.equal(activeAccount().username, 'Dave');
});

test('the accounts API: list, add, switch, and deleting needs a yes', async () => {
  const srv = await new Promise((r) => { const s = http.createServer(createApp()).listen(0, '127.0.0.1', () => r(s)); });
  const call = async (method, p, body) => { const res = await fetch(`http://127.0.0.1:${srv.address().port}${p}`, { method, headers: { 'X-ChessCoach': '1', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); return { status: res.status, body: await res.json() }; };
  try {
    setFetch(player('Erin'));
    assert.equal((await call('POST', '/api/accounts', { name: 'Erin' })).status, 200);
    const list = (await call('GET', '/api/accounts')).body;
    assert.deepEqual(list.accounts.map((a) => a.username), ['Dave', 'Erin']); assert.equal(list.activeId, 'u-erin');
    assert.equal((await call('POST', '/api/accounts', { name: 'erin' })).status, 409);
    assert.equal((await call('POST', '/api/accounts', { name: 'a b' })).status, 400);
    assert.equal((await call('POST', '/api/accounts/u-dave/switch')).body.activeId, 'u-dave');
    assert.equal((await call('POST', '/api/accounts/nope/switch')).status, 404);
    assert.equal((await call('DELETE', '/api/accounts/u-erin')).status, 400, 'no yes, no delete');
    assert.equal((await call('DELETE', '/api/accounts/u-erin', { confirm: true })).status, 200);
    assert.equal((await call('DELETE', '/api/accounts/u-dave', { confirm: true })).status, 409, 'the open account cannot be deleted');
  } finally { srv.close(); }
});

test('upgrading: an old data/coach.db becomes the first account, with its settings and a username worked out from the games', () => {
  const old = tmp();
  fs.mkdirSync(path.join(old, 'data'), { recursive: true });
  const env = { ...process.env, CHESSCOACH_HOME: old, NODE_NO_WARNINGS: '1' };
  const node = (code) => execFileSync(process.execPath, ['--input-type=module', '-e', code], { cwd: ROOT, env, encoding: 'utf8' });
  node("await import('./server/db.js')");   // lets the app create its normal tables, then we make it look like the version before accounts
  fs.rmSync(path.join(old, 'data', 'accounts.json'));
  const d = new DatabaseSync(path.join(old, 'data', 'coach.db'));
  d.exec("INSERT INTO settings VALUES ('mode','\"lite\"'), ('onboarded','true'), ('kv:lastSync','{}')");
  const ins = d.prepare("INSERT INTO games (uid, source, pgn, white, black, my_color, result_code) VALUES (?, 'paste', 'x', ?, ?, ?, '1-0')");
  ins.run('a', 'Zed', 'Q', 'white'); ins.run('b', 'W', 'Zed', 'black'); ins.run('c', 'Zed', 'R', 'white'); ins.run('d', 'S', 'T', null);
  d.close();
  const out = node("import('./server/db.js').then(m=>console.log(JSON.stringify(m.getSettings())))");
  const s = JSON.parse(out);
  assert.equal(s.username, 'Zed'); assert.equal(s.mode, 'lite'); assert.equal(s.onboarded, true);
  const reg = JSON.parse(fs.readFileSync(path.join(old, 'data', 'accounts.json'), 'utf8'));
  assert.deepEqual(reg.accounts.map((a) => [a.id, a.db]), [['main', 'coach.db']]);
  assert.equal(reg.settings.username, undefined, 'the name is kept on the account, not among the computer settings');
  fs.rmSync(old, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
