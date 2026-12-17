// Local SQLite database (Node's built-in node:sqlite, so nothing to compile).
import { DatabaseSync } from 'node:sqlite';
import { DB_PATH, DEFAULT_SETTINGS } from './config.js';

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT UNIQUE NOT NULL,           -- chess.com URL id, or hash of the moves
  mhash TEXT,                         -- hash of players + moves (catches the same game from two sources)
  source TEXT NOT NULL,               -- chesscom | paste | upload | folder | extension | demo
  url TEXT,
  pgn TEXT NOT NULL,
  file TEXT,
  white TEXT, black TEXT, white_elo INTEGER, black_elo INTEGER,
  my_color TEXT,                      -- white | black | NULL (unknown)
  opponent TEXT, my_elo INTEGER, opp_elo INTEGER,
  result TEXT,                        -- win | loss | draw   (from my point of view; NULL if unknown)
  result_code TEXT NOT NULL,          -- 1-0 | 0-1 | 1/2-1/2
  termination TEXT,                   -- checkmate | resignation | timeout | abandoned | stalemate | repetition | agreement | insufficient | fiftymove | other
  date TEXT, end_time TEXT,
  time_control TEXT, tc_class TEXT,   -- bullet | blitz | rapid | daily | classical
  eco TEXT, opening TEXT,
  plies INTEGER NOT NULL DEFAULT 0,
  has_clock INTEGER NOT NULL DEFAULT 0,
  favorite INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  accuracy REAL,                      -- my accuracy (set by analysis)
  blunders INTEGER, mistakes INTEGER, inaccuracies INTEGER,
  analyzed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_games_date ON games(date);
CREATE INDEX IF NOT EXISTS idx_games_opp ON games(opponent);
CREATE INDEX IF NOT EXISTS idx_games_mhash ON games(mhash);

CREATE TABLE IF NOT EXISTS tags (game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE, tag TEXT NOT NULL, PRIMARY KEY (game_id, tag));

CREATE TABLE IF NOT EXISTS analyses (
  game_id INTEGER PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
  mode TEXT, engine TEXT, depth INTEGER,
  summary TEXT,                       -- JSON: accuracy, counts, turning points, lessons
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS moves (
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  ply INTEGER NOT NULL,               -- 1 = White's first move
  color TEXT NOT NULL,
  san TEXT NOT NULL, uci TEXT NOT NULL,
  fen_before TEXT NOT NULL, fen_after TEXT NOT NULL,
  eval_before TEXT, eval_after TEXT,  -- JSON {type,value} from White's point of view
  best_uci TEXT, best_san TEXT,
  win_before REAL, win_after REAL,    -- mover's win% before / after
  win_loss REAL, label TEXT, accuracy REAL,
  phase TEXT,                         -- opening | middlegame | endgame
  clock REAL,                         -- seconds left after the move
  spent REAL,                         -- seconds spent on the move
  explain TEXT,                       -- JSON explanation (see server/coach/explain.js)
  lines TEXT,                         -- JSON: top engine lines at the position before the move
  PRIMARY KEY (game_id, ply)
);
CREATE INDEX IF NOT EXISTS idx_moves_label ON moves(label);

CREATE TABLE IF NOT EXISTS eval_cache (
  fen TEXT NOT NULL, depth INTEGER NOT NULL, multipv INTEGER NOT NULL, engine TEXT NOT NULL,
  result TEXT NOT NULL, PRIMARY KEY (fen, depth, multipv, engine)
);

CREATE TABLE IF NOT EXISTS profile_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT UNIQUE NOT NULL,           -- stable id so corrections survive recalculation
  kind TEXT NOT NULL,                 -- weakness | strength | opening | piece | tactic | time | endgame | puzzle | note
  title TEXT NOT NULL, detail TEXT,
  confidence REAL NOT NULL DEFAULT 0, -- 0..1
  status TEXT NOT NULL DEFAULT 'auto',-- auto | confirmed | dismissed | edited | deleted
  user_note TEXT,
  evidence TEXT,                      -- JSON: [{game_id, ply}]
  data TEXT,                          -- JSON extras
  trend TEXT,                         -- improving | steady | worsening | NULL
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS memory (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,                 -- goal | preference | advice | lesson | note
  text TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'user', -- user | coach | ai
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS puzzles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT UNIQUE NOT NULL,
  source TEXT NOT NULL,               -- blunder | drill
  theme TEXT NOT NULL,                -- blunder | hanging | safe | mate1 | fork | pin | checkmate | capture
  kind TEXT NOT NULL DEFAULT 'move',  -- move | choose
  fen TEXT NOT NULL,
  solution TEXT NOT NULL,             -- JSON: list of accepted first moves (uci) + optional line
  data TEXT,                          -- JSON: prompt, choices, hint, explanation, game_id, ply...
  difficulty INTEGER NOT NULL DEFAULT 1,
  game_id INTEGER, ply INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS puzzle_progress (
  puzzle_id INTEGER PRIMARY KEY REFERENCES puzzles(id) ON DELETE CASCADE,
  box INTEGER NOT NULL DEFAULT 0, due TEXT NOT NULL DEFAULT (date('now')),
  attempts INTEGER NOT NULL DEFAULT 0, correct INTEGER NOT NULL DEFAULT 0,
  last_result INTEGER, last_seen TEXT
);
CREATE TABLE IF NOT EXISTS puzzle_bank_seen (id TEXT PRIMARY KEY, band TEXT NOT NULL);   -- endless puzzles already shown
CREATE TABLE IF NOT EXISTS training_days (day TEXT PRIMARY KEY, solved INTEGER NOT NULL DEFAULT 0, correct INTEGER NOT NULL DEFAULT 0, seconds INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, thread TEXT NOT NULL DEFAULT 'main',
  role TEXT NOT NULL, content TEXT NOT NULL, meta TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS lessons (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, body TEXT NOT NULL,
  game_ids TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

db.exec("UPDATE games SET opening = NULL WHERE opening = 'Undefined'");

// ---------- tiny helpers ----------
export const all = (sql, ...p) => db.prepare(sql).all(...p);
export const get = (sql, ...p) => db.prepare(sql).get(...p);
export const run = (sql, ...p) => db.prepare(sql).run(...p);
export const tx = (fn) => {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
};

export function getSettings() {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of all('SELECT key, value FROM settings')) {
    if (r.key.startsWith('kv:')) continue;
    try { out[r.key] = JSON.parse(r.value); } catch { /* ignore corrupt value */ }
  }
  return out;
}
export function setSettings(patch) {
  const allowed = Object.keys(DEFAULT_SETTINGS);
  tx(() => {
    for (const [k, v] of Object.entries(patch)) {
      if (!allowed.includes(k)) continue;
      run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, JSON.stringify(v));
    }
  });
  return getSettings();
}
export function getKV(key, fallback = null) {
  const r = get('SELECT value FROM settings WHERE key = ?', 'kv:' + key);
  if (!r) return fallback;
  try { return JSON.parse(r.value); } catch { return fallback; }
}
export function setKV(key, value) {
  run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', 'kv:' + key, JSON.stringify(value));
}
