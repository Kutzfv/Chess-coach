// The web server: serves the UI and a local JSON API. Listens on 127.0.0.1 only.
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { ROOT, WEB_DIR, SHARED_DIR, PORT, HOST, DATA_DIR } from './config.js';
import { gamesDir } from './accounts.js';
import { SOUND_NAMES } from '../shared/sounds.js';
import { getSettings, setSettings, getKV, get, all } from './db.js';
import { sseHandler } from './events.js';
import { listGames, libraryFacets, getGame, patchGame, deleteGame } from './library.js';
import { importPgnText, syncChessCom, isSyncing, findFinishedChessComGame, ImportError } from './import.js';
import { registerRoutes } from './routes.js';
import { registerAccountRoutes } from './accountmgr.js';

const nm = (p) => path.join(ROOT, 'node_modules', p);
const SOUNDS_DIR = path.join(DATA_DIR, 'sounds');   // inside data/, which git ignores

export function createApp() {
  const app = express();
  app.disable('x-powered-by');

  // ---- Safety: only this computer, only our own pages (or our browser extension) may call the API.
  app.use((req, res, next) => {
    const host = (req.headers.host || '').toLowerCase();
    if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)) return res.status(403).send('Forbidden host');
    next();
  });
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    const fromExtension = typeof origin === 'string' && origin.startsWith('chrome-extension://');
    if (fromExtension) {
      res.set({ 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Content-Type, X-ChessCoach', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', Vary: 'Origin' });
      if (req.method === 'OPTIONS') return res.sendStatus(204);
      if (!req.path.startsWith('/extension/')) return res.status(403).json({ error: 'The extension may only use /api/extension.' });
    } else if (origin) {
      const self = new RegExp(`^http://(127\\.0\\.0\\.1|localhost)(:${PORT})?$`);
      if (!self.test(origin)) return res.status(403).json({ error: 'Blocked: this request came from another website.' });
    }
    if (req.method !== 'GET' && req.method !== 'OPTIONS' && req.headers['x-chesscoach'] !== '1') return res.status(403).json({ error: 'Missing X-ChessCoach header.' });
    next();
  });
  app.use(express.json({ limit: '10mb' }));
  app.use(express.text({ type: ['text/plain', 'application/x-chess-pgn'], limit: '10mb' }));

  // ---- Static files
  app.use('/vendor/chessground', express.static(nm('@lichess-org/chessground/dist')));
  app.use('/vendor/chessground-css', express.static(nm('@lichess-org/chessground/assets')));
  app.use('/vendor/chess.js', express.static(nm('chess.js/dist/esm')));
  app.use('/vendor/fonts/bricolage', express.static(nm('@fontsource-variable/bricolage-grotesque')));
  app.use('/vendor/fonts/instrument', express.static(nm('@fontsource-variable/instrument-sans')));
  app.use('/shared', express.static(SHARED_DIR));
  app.use('/user-sounds', express.static(SOUNDS_DIR));
  app.use(express.static(WEB_DIR, { extensions: ['html'] }));

  // ---- Core API
  app.get('/api/events', sseHandler);
  app.get('/api/ping', (req, res) => res.json({ ok: true, app: 'chess-coach', version: '1.0.0' }));
  app.get('/api/settings', (req, res) => res.json(getSettings()));
  app.post('/api/settings', (req, res) => res.json(setSettings(req.body || {})));

  app.get('/api/games', (req, res) => res.json(listGames(req.query)));
  app.get('/api/library/facets', (req, res) => res.json(libraryFacets()));
  app.get('/api/games/:id', (req, res) => {
    const g = getGame(Number(req.params.id));
    return g ? res.json(g) : res.status(404).json({ error: 'Game not found.' });
  });
  app.patch('/api/games/:id', (req, res) => {
    const g = patchGame(Number(req.params.id), req.body || {});
    return g ? res.json(g) : res.status(404).json({ error: 'Game not found.' });
  });
  app.delete('/api/games/:id', (req, res) => res.json({ ok: deleteGame(Number(req.params.id), { deleteFile: true }) }));

  app.post('/api/import/pgn', (req, res) => {
    const text = typeof req.body === 'string' ? req.body : req.body?.pgn;
    if (!text || !String(text).trim()) return res.status(400).json({ error: 'Paste a PGN first.' });
    const r = importPgnText(String(text), req.body?.source === 'upload' ? 'upload' : 'paste');
    app.locals.afterImport?.(r.added);
    res.json(r);
  });
  app.post('/api/import/chesscom', async (req, res) => {
    try {
      const r = await syncChessCom({ full: !!req.body?.full });
      if (r.busy) return res.status(409).json({ error: 'A sync is already running.' });
      app.locals.afterImport?.(r.added);
      res.json({ ...r, added: r.added.length });
    } catch (e) {
      res.status(e instanceof ImportError ? 502 : 500).json({ error: e.message, code: e.code });
    }
  });
  app.get('/api/import/status', (req, res) => res.json({ syncing: isSyncing(), lastSync: getKV('lastSync'), gamesDir: gamesDir(), soundsDir: SOUNDS_DIR, extensionDir: path.join(ROOT, 'extension') }));
  // Your own sound files (optional): only the known names, in data/sounds, are listed and served.
  app.get('/api/sounds', (req, res) => {
    const out = {};
    try { for (const f of fs.readdirSync(SOUNDS_DIR)) { const m = /^([a-z]+)\.(mp3|wav|ogg|m4a)$/i.exec(f); if (m && SOUND_NAMES.includes(m[1].toLowerCase())) out[m[1].toLowerCase()] = '/user-sounds/' + encodeURIComponent(f); } } catch { /* no folder yet */ }
    res.json(out);
  });

  // ---- Browser extension (finished games only; being in the archive proves it)
  app.get('/api/extension/hello', (req, res) => res.json({ ok: true, app: 'chess-coach' }));
  const misses = new Map();   // game id -> time of the last "not in the archive yet" answer, so polling does not hammer Chess.com
  app.post('/api/extension/review', async (req, res) => {
    try {
      const key = /\/game\/(?:live|daily)\/([\w-]+)/.exec(String(req.body?.url || ''))?.[1];
      if (key && Date.now() - (misses.get(key) || 0) < 20000) return res.status(202).json({ status: 'pending', message: 'This game is not in your Chess.com archive yet. It may still be in progress, or Chess.com is still saving it. Try again in a minute.' });
      const found = await findFinishedChessComGame(req.body?.url);
      if (!found && key) misses.set(key, Date.now());
      if (!found) return res.status(202).json({ status: 'pending', message: 'This game is not in your Chess.com archive yet. It may still be in progress, or Chess.com is still saving it. Try again in a minute.' });
      if (found.isNew) app.locals.afterImport?.([found.id]);
      res.json({ status: 'ok', id: found.id, isNew: found.isNew, reviewUrl: `http://${HOST}:${PORT}/#/review/${found.id}` });
    } catch (e) { res.status(e instanceof ImportError ? 400 : 500).json({ status: 'error', message: e.message }); }
  });

  registerRoutes(app);
  registerAccountRoutes(app);

  app.use('/api', (req, res) => res.status(404).json({ error: 'Unknown API endpoint.' }));
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    console.error(err);
    res.status(err.status || 500).json({ error: err.message || 'Something went wrong.' });
  });
  return app;
}
