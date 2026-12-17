// Adding, switching and removing accounts. The storage rules live in accounts.js and db.js;
// this file makes sure nothing is half way through writing when the active account changes.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { useAccount, get, all } from './db.js';
import { listAccounts, activeAccount, findAccount, addRecord, removeRecord, dbFileOf, gamesDirOf, cleanName } from './accounts.js';
import { cancelAll, queueStatus, autoQueue } from './queue.js';
import { chessGet, isSyncing, restartWatcher, ImportError } from './import.js';
import { gate } from './gate.js';
import { emit } from './events.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const busy = (message) => Object.assign(new Error(message), { code: 'busy' });

/** Stop background work so nothing writes into the wrong account's database. */
async function settle() {
  if (isSyncing()) throw busy('Games are being downloaded right now. Try again in a minute.');
  if (gate.snapshot().ai > 0) throw busy('The coach is answering a question. Try again in a moment.');
  cancelAll();
  for (let i = 0; i < 150 && queueStatus().running; i++) await sleep(100);
  if (queueStatus().running) throw busy('A game review is still stopping. Try again in a few seconds.');
}

/** Does Chess.com know this name? Offline is not an error: we just say it is unverified. */
export async function checkUsername(name) {
  const username = cleanName(name);
  try {
    const p = await chessGet(`https://api.chess.com/pub/player/${encodeURIComponent(username.toLowerCase())}`);
    const fromUrl = /\/member\/([^/?#]+)/.exec(p?.url || '')?.[1];   // the profile link has the capital letters
    return { username: fromUrl && fromUrl.toLowerCase() === username.toLowerCase() ? fromUrl : username, verified: true };
  } catch (e) {
    if (e.code === 'notfound') throw new ImportError('notfound', `Chess.com has no player called "${username}". Check the spelling.`);
    if (e.code === 'network') return { username, verified: false };
    throw e;
  }
}

export async function switchAccount(id) {
  if (!findAccount(id)) throw Object.assign(new Error('Unknown account.'), { code: 'unknown' });
  if (id === activeAccount().id) return;
  await settle();
  useAccount(id);
  await restartWatcher();
  autoQueue(all('SELECT id FROM games WHERE analyzed = 0 ORDER BY id DESC LIMIT 200').map((r) => r.id));   // carries on with reviews that were stopped when you left
  emit('account', { id });
}

export async function addAccount(name) {
  const clean = cleanName(name);
  const dupe = listAccounts().find((a) => a.username.toLowerCase() === clean.toLowerCase());
  if (dupe) throw Object.assign(new Error(`${dupe.username} is already added. Switch to it from the list.`), { code: 'exists', id: dupe.id });
  const { username, verified } = await checkUsername(clean);
  const a = addRecord(username);
  try { await switchAccount(a.id); }
  catch (e) { removeRecord(a.id); throw e; }   // do not leave an empty account behind if the switch was refused
  return { account: { id: a.id, username: a.username }, verified };
}

/** Delete an account's database and games folder. Never the active one. */
export function removeAccount(id) {
  const a = findAccount(id);
  if (!a) throw Object.assign(new Error('Unknown account.'), { code: 'unknown' });
  if (listAccounts().length < 2) throw Object.assign(new Error('You need at least one account.'), { code: 'last' });
  removeRecord(id);   // refuses the active account
  const db = dbFileOf(a);
  for (const f of [db, db + '-wal', db + '-shm']) fs.rmSync(f, { force: true });
  const dir = gamesDirOf(a);
  if (a.games) fs.rmSync(dir, { recursive: true, force: true });
  else for (const f of fs.readdirSync(dir)) if (/\.pgn$/i.test(f)) fs.rmSync(path.join(dir, f), { force: true });   // the first account's folder is also the parent of the others
}

/** For the list: how many games and reviews each account has. Reads the other databases without changing them. */
function counts(a) {
  try {
    if (a.id === activeAccount().id) return get('SELECT COUNT(*) AS games, COALESCE(SUM(analyzed),0) AS reviewed FROM games');
    if (!fs.existsSync(dbFileOf(a))) return { games: 0, reviewed: 0 };
    const d = new DatabaseSync(dbFileOf(a), { readOnly: true });
    try { return d.prepare('SELECT COUNT(*) AS games, COALESCE(SUM(analyzed),0) AS reviewed FROM games').get(); } finally { d.close(); }
  } catch { return { games: 0, reviewed: 0 }; }
}
export const accountList = () => listAccounts().map((a) => ({ ...a, ...counts(findAccount(a.id)) }));

const STATUS = { badname: 400, notfound: 404, exists: 409, busy: 409, last: 409, active: 409, unknown: 404, network: 502, http: 502, ratelimit: 502 };

export function registerAccountRoutes(app) {
  const fail = (res, e) => res.status(STATUS[e.code] || 500).json({ error: e.message, code: e.code, id: e.id });
  app.get('/api/accounts', (req, res) => res.json({ activeId: activeAccount().id, accounts: accountList() }));
  app.get('/api/accounts/check', async (req, res) => { try { res.json(await checkUsername(req.query.name)); } catch (e) { fail(res, e); } });
  app.post('/api/accounts', async (req, res) => {
    try { const r = await addAccount(req.body?.name); res.json({ ...r, activeId: activeAccount().id }); } catch (e) { fail(res, e); }
  });
  app.post('/api/accounts/:id/switch', async (req, res) => { try { await switchAccount(req.params.id); res.json({ activeId: activeAccount().id }); } catch (e) { fail(res, e); } });
  app.delete('/api/accounts/:id', (req, res) => {
    if (req.body?.confirm !== true) return res.status(400).json({ error: 'Deleting an account needs your confirmation first.' });
    try { removeAccount(req.params.id); res.json({ ok: true }); } catch (e) { fail(res, e); }
  });
}
