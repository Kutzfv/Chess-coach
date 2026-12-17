// Getting games into the app: Chess.com public API, pasted/uploaded PGN, and the games folder.
import fs from 'node:fs';
import path from 'node:path';
import chokidar from 'chokidar';
import { all, get, run, tx, getSettings, getKV, setKV } from './db.js';
import { gamesDir } from './accounts.js';
import { splitPgn, parseGame, PgnError, readHeaders } from './pgn.js';
import { gameFileName } from './filenames.js';
import { emit } from './events.js';

// ------------------------------------------------------------------ saving
/** Save one parsed game: database row + a PGN file in games/. Returns { id, isNew }. */
export function saveParsedGame(g, source, extra = {}) {
  // Same Chess.com link = same game. Without a link, the same players + date + moves also counts as the same game.
  // (Two different Chess.com games can have identical moves, so a link always wins.)
  const dupe = get('SELECT id FROM games WHERE uid = ?', g.uid)
    || (get('SELECT id FROM games WHERE mhash = ? AND lower(white) = ? AND lower(black) = ? AND uid LIKE ?', g.mhash, g.white.toLowerCase(), g.black.toLowerCase(), g.uid.startsWith('cc:') ? 'h:%' : '%'));
  if (dupe) return { id: dupe.id, isNew: false };
  const file = extra.file || gameFileName(
    { date: g.date, opponent: g.opponent || `${g.white}-v-${g.black}`, result: g.result || g.resultCode.replace('/', '-') },
    (n) => fs.existsSync(path.join(gamesDir(), n)) || !!get('SELECT 1 FROM games WHERE file = ?', n));
  const tcClass = extra.timeClass || g.tcClass;
  const r = run(`INSERT INTO games (uid, mhash, source, url, pgn, file, white, black, white_elo, black_elo, my_color, opponent, my_elo, opp_elo,
      result, result_code, termination, date, end_time, time_control, tc_class, eco, opening, plies, has_clock)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    g.uid, g.mhash, source, g.url, g.pgn, file, g.white, g.black, g.whiteElo, g.blackElo, g.myColor, g.opponent, g.myElo, g.oppElo,
    g.result, g.resultCode, g.termination, g.date, g.endTime, g.timeControl, tcClass, g.eco, g.opening, g.plies.length, g.hasClock ? 1 : 0);
  const id = Number(r.lastInsertRowid);
  if (!extra.file && source !== 'demo') {
    try { fs.writeFileSync(path.join(gamesDir(), file), g.pgn.endsWith('\n') ? g.pgn : g.pgn + '\n', { flag: 'wx' }); }
    catch (e) { if (e.code !== 'EEXIST') console.warn('Could not write PGN file:', e.message); }
  }
  return { id, isNew: true };
}

/** Import text that may hold many PGNs. Never throws for a bad game; reports it instead. */
export function importPgnText(text, source = 'paste', opts = {}) {
  const username = getSettings().username;
  const out = { added: [], duplicates: 0, rejected: [] };
  const parts = splitPgn(text);
  if (!parts.length) out.rejected.push({ reason: 'No chess game found in that text. A PGN looks like "1. e4 e5 2. Nf3 ...".' });
  for (const part of parts) {
    try {
      const g = parseGame(part, { username });
      const { id, isNew } = saveParsedGame(g, source, opts);
      if (isNew) out.added.push(id); else out.duplicates++;
    } catch (e) {
      const h = readHeaders(part);
      out.rejected.push({ reason: e instanceof PgnError ? e.message : `Could not read this game: ${e.message}`, label: h.White && h.Black ? `${h.White} vs ${h.Black}` : undefined });
    }
  }
  return out;
}

// ----------------------------------------------------------- chess.com API
let fetchImpl = (...a) => fetch(...a);
export const setFetch = (f) => { fetchImpl = f; };
const UA = 'ChessCoachLocal/1.0 (personal local chess coach)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let chain = Promise.resolve();
let lastCall = 0;
export const API_GAP_MS = Number(process.env.CC_GAP_MS ?? 400);

/** One request at a time, with a pause between requests (Chess.com asks for this). */
export function chessGet(url) {
  const job = chain.then(async () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const wait = lastCall + API_GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      lastCall = Date.now();
      let res;
      try { res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } }); }
      catch (e) { throw new ImportError('network', `Couldn't reach Chess.com (${e.cause?.code || e.message}). Check your internet connection and try again.`); }
      if (res.status === 429) { await sleep(API_GAP_MS === 0 ? 0 : (Number(res.headers.get('retry-after')) || 5 * (attempt + 1)) * 1000); continue; }
      if (res.status === 404) throw new ImportError('notfound', 'Chess.com says that username does not exist. Check the spelling in Settings.');
      if (!res.ok) throw new ImportError('http', `Chess.com answered with an error (${res.status}). Try again in a few minutes.`);
      return res.json();
    }
    throw new ImportError('ratelimit', 'Chess.com is asking us to slow down. Try again in a few minutes.');
  });
  chain = job.catch(() => {});
  return job;
}
export class ImportError extends Error { constructor(code, message) { super(message); this.code = code; } }

/** Only standard chess that has finished (the archives contain finished games only). */
export function chessComGameToPgn(cg) {
  if (!cg || cg.rules !== 'chess') return null;
  if (!cg.pgn) return null;
  let pgn = cg.pgn;
  if (cg.url && !/\[Link\s/.test(pgn)) pgn = `[Link "${cg.url}"]\n` + pgn;
  return pgn;
}

export function importChessComGame(cg) {
  const pgn = chessComGameToPgn(cg);
  if (!pgn) return { skipped: true };
  const g = parseGame(pgn, { username: getSettings().username });
  if (cg.end_time) g.endTime = new Date(cg.end_time * 1000).toISOString();
  return { ...saveParsedGame(g, 'chesscom', { timeClass: cg.time_class && cg.time_class !== 'daily' ? cg.time_class : g.tcClass }), g };
}

let syncing = false;
export const isSyncing = () => syncing;

/**
 * Download games from Chess.com. Past months are fetched once; the current and
 * previous month are re-checked every time. Duplicates are skipped.
 */
export async function syncChessCom({ full = false } = {}) {
  if (syncing) return { busy: true };
  syncing = true;
  const { username } = getSettings();
  const result = { added: [], duplicates: 0, skipped: 0, rejected: 0, rejectedReasons: [], months: 0 };
  try {
    if (!username?.trim()) throw new ImportError('nouser', 'Add your Chess.com username in Settings first.');
    emit('sync', { stage: 'start' });
    const data = await chessGet(`https://api.chess.com/pub/player/${encodeURIComponent(username.trim().toLowerCase())}/games/archives`);
    const archives = data.archives || [];
    const state = getKV('archiveState', {});
    const now = new Date();
    const cur = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    const prevD = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const prev = `${prevD.getUTCFullYear()}/${String(prevD.getUTCMonth() + 1).padStart(2, '0')}`;
    const todo = archives.filter((u) => {
      const key = u.split('/').slice(-2).join('/');
      return full || !state[key]?.complete || key === cur || key === prev;
    });
    let i = 0;
    for (const url of todo) {
      i++;
      const key = url.split('/').slice(-2).join('/');
      emit('sync', { stage: 'month', month: key, index: i, total: todo.length, added: result.added.length });
      const month = await chessGet(url);
      result.months++;
      for (const cg of month.games || []) {
        try {
          const r = importChessComGame(cg);
          if (r.skipped) result.skipped++;
          else if (r.isNew) result.added.push(r.id);
          else result.duplicates++;
        } catch (e) { result.rejected++; if (result.rejectedReasons.length < 5) result.rejectedReasons.push(`${cg.url || 'game'}: ${e.message}`); }
      }
      state[key] = { complete: key !== cur, fetchedAt: new Date().toISOString(), games: (month.games || []).length };
      setKV('archiveState', state);
    }
    setKV('lastSync', { at: new Date().toISOString(), added: result.added.length });
    emit('sync', { stage: 'done', ...result, added: result.added.length });
    return result;
  } catch (e) {
    emit('sync', { stage: 'error', message: e.message });
    throw e;
  } finally { syncing = false; }
}

/**
 * Extension helper: given a chess.com game URL, find it in the player's archives.
 * Being in the archive proves the game is finished (live games are never listed there).
 */
export async function findFinishedChessComGame(gameUrl) {
  const m = /chess\.com\/(?:[a-z]{2}\/)?game\/(live|daily)\/([\w-]+)/i.exec(gameUrl || '');
  if (!m) throw new ImportError('badurl', 'That does not look like a Chess.com game link.');
  const { username } = getSettings();
  if (!username) throw new ImportError('nouser', 'Add your Chess.com username in the app Settings first.');
  const existing = get('SELECT id FROM games WHERE uid = ?', `cc:${m[2]}`);
  if (existing) return { id: existing.id, isNew: false };
  const data = await chessGet(`https://api.chess.com/pub/player/${encodeURIComponent(username.trim().toLowerCase())}/games/archives`);
  const archives = (data.archives || []).slice(-3).reverse();
  for (const url of archives) {
    const month = await chessGet(url);
    const cg = (month.games || []).find((x) => x.url && x.url.endsWith(`/${m[2]}`));
    if (cg) {
      const r = importChessComGame(cg);
      if (r.skipped) throw new ImportError('unsupported', 'Only standard chess games can be reviewed.');
      return { id: r.id, isNew: r.isNew };
    }
  }
  return null; // not (yet) in the archive: unfinished, or not yours, or Chess.com is still processing it
}

// ----------------------------------------------------------- folder watcher
let watcher = null; let watcherCallback = null;
export function startWatcher(onNewGames = watcherCallback) {
  if (watcher) return watcher;
  watcherCallback = onNewGames;
  watcher = chokidar.watch(gamesDir(), { ignoreInitial: false, depth: 0, awaitWriteFinish: { stabilityThreshold: 600, pollInterval: 100 } });
  const handle = (file) => {
    if (!/\.pgn$/i.test(file)) return;
    const name = path.basename(file);
    if (get('SELECT 1 FROM games WHERE file = ?', name)) return; // we wrote it ourselves
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch { return; }
    const r = importPgnText(text, 'folder', { file: name });
    if (r.added.length) { emit('library', { added: r.added.length }); onNewGames?.(r.added); }
  };
  watcher.on('add', handle).on('change', handle);
  watcher.on('error', (e) => console.warn('Folder watcher problem:', e.message));
  return watcher;
}
export const stopWatcher = async () => { if (watcher) { const w = watcher; watcher = null; await w.close(); } };
/** After switching accounts: watch the new account's games folder. */
export async function restartWatcher() { await stopWatcher(); return startWatcher(); }
