// Accounts: every Chess.com username you add gets its own database and its own games folder,
// so a friend's games (or a stronger player you want to study) never mix with yours.
// Settings that belong to the computer (mode, colours, sounds, Ollama) are shared by all accounts.
//
// Everything lives in data/accounts.json:  { active, accounts: [{ id, username, db, games }], settings }
// The first account keeps the old file names (data/coach.db and games/), so nothing has to be moved.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, GAMES_DIR } from './config.js';

const FILE = path.join(DATA_DIR, 'accounts.json');

function save(r) {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(r, null, 2));
  fs.renameSync(tmp, FILE);   // a crash half way through never leaves a broken accounts.json
}

/** First start with accounts: adopt an existing coach.db (and its settings) as the first account. */
function migrate() {
  const legacy = path.join(DATA_DIR, 'coach.db');
  const settings = {}; let username = '';
  if (fs.existsSync(legacy)) {
    try {
      const d = new DatabaseSync(legacy);
      try {
        for (const r of d.prepare('SELECT key, value FROM settings').all()) {
          if (r.key.startsWith('kv:')) continue;
          try { settings[r.key] = JSON.parse(r.value); } catch { /* ignore a corrupt value */ }
        }
        if (!settings.username) {   // never saved: the name that appears most often as "me" in the games
          const top = d.prepare("SELECT CASE my_color WHEN 'white' THEN white ELSE black END AS n, COUNT(*) AS c FROM games WHERE my_color IS NOT NULL GROUP BY n ORDER BY c DESC LIMIT 1").get();
          username = top?.n || '';
        }
      } finally { d.close(); }
    } catch { /* unreadable or brand new: start empty */ }
  }
  username = String(settings.username || username || '');
  delete settings.username;
  const r = { version: 1, active: 'main', accounts: [{ id: 'main', username, db: 'coach.db', games: '', createdAt: new Date().toISOString() }], settings };
  save(r);
  return r;
}

function load() {
  try {
    const r = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (Array.isArray(r.accounts) && r.accounts.some((a) => a.id === r.active)) { r.settings ||= {}; return r; }
  } catch { /* missing or damaged: rebuild below */ }
  return migrate();
}

let reg = load();

export const listAccounts = () => reg.accounts.map((a) => ({ id: a.id, username: a.username, active: a.id === reg.active, createdAt: a.createdAt }));
export const activeAccount = () => reg.accounts.find((a) => a.id === reg.active);
export const findAccount = (id) => reg.accounts.find((a) => a.id === id);
export const deviceSettings = () => reg.settings;
export function patchDevice(patch) { Object.assign(reg.settings, patch); save(reg); }

export const dbFileOf = (a) => path.join(DATA_DIR, a.db);
export function gamesDirOf(a) {
  const d = a.games ? path.join(GAMES_DIR, a.games) : GAMES_DIR;
  fs.mkdirSync(d, { recursive: true });
  return d;
}
/** Where the active account's PGN files live. */
export const gamesDir = () => gamesDirOf(activeAccount());

export const NAME_RULE = /^[A-Za-z0-9_-]{2,30}$/;   // what a Chess.com username can contain
export function cleanName(name) {
  const n = String(name ?? '').trim();
  if (!NAME_RULE.test(n)) throw Object.assign(new Error('A Chess.com username has only letters, numbers, dashes and underscores (no spaces).'), { code: 'badname' });
  return n;
}

export function addRecord(name) {
  const username = cleanName(name); const key = username.toLowerCase();
  const dupe = reg.accounts.find((a) => a.username.toLowerCase() === key);
  if (dupe) throw Object.assign(new Error(`${dupe.username} is already added. Switch to it from the list.`), { code: 'exists', id: dupe.id });
  const a = { id: 'u-' + key, username, db: `acct-${key}.db`, games: `acct-${key}`, createdAt: new Date().toISOString() };
  reg.accounts.push(a); save(reg);
  return a;
}
export function removeRecord(id) {
  if (id === reg.active) throw Object.assign(new Error('Switch to another account before removing this one.'), { code: 'active' });
  reg.accounts = reg.accounts.filter((a) => a.id !== id); save(reg);
}
export function setActiveId(id) { if (!findAccount(id)) throw Object.assign(new Error('Unknown account.'), { code: 'unknown' }); reg.active = id; save(reg); }
export function renameActive(username) { activeAccount().username = username; save(reg); }
