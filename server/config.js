// Central place for paths, ports and defaults. Everything personal lives in
// "games/", "data/" and "backups/" (all ignored by git).
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// CHESSCOACH_HOME lets tests (and demo mode) use a throwaway data folder.
const HOME = process.env.CHESSCOACH_HOME ? path.resolve(process.env.CHESSCOACH_HOME) : ROOT;

export const PORT = Number(process.env.PORT || 8765);
export const HOST = '127.0.0.1'; // never exposed to the network
export const DATA_DIR = path.join(HOME, 'data');
export const GAMES_DIR = path.join(HOME, 'games');
export const BACKUP_DIR = path.join(HOME, 'backups');
export const EXPORT_DIR = path.join(HOME, 'exports');
export const ENGINE_DIR = path.join(ROOT, 'engine');
export const DB_PATH = path.join(DATA_DIR, 'coach.db');
export const WEB_DIR = path.join(ROOT, 'web');
export const SHARED_DIR = path.join(ROOT, 'shared');
export const STATIC_DATA_DIR = path.join(ROOT, 'static-data');

for (const d of [DATA_DIR, GAMES_DIR, BACKUP_DIR, EXPORT_DIR]) fs.mkdirSync(d, { recursive: true });

export const DEFAULT_SETTINGS = {
  username: '', // belongs to the active account (see accounts.js); empty until you type it on the welcome screen
  mode: 'full', // full | standard | lite
  onboarded: false,
  modeChosen: false, // true when the installer already picked a mode for this PC
  syncOnLaunch: true,
  autoAnalyze: true,
  autoAnalyzeLimit: 20, // newest games analysed automatically after a sync
  boardTheme: 'onyx',
  backgroundOn: true, // the moving wind background
  uiTheme: 'gold', // app colours: gold | jade | walnut | slate | midnight | rose | paper
  pieceAnimation: true,
  soundOn: true,
  ollamaUrl: 'http://127.0.0.1:11434',
  aiEnabled: true,
  aiModelOverride: '', // empty = use the model recommended for the mode
  aiIdleMinutes: 1,
  paused: false,
  dailyGoalMinutes: 10,
};

// Mode presets: Stockfish and Qwen settings per hardware tier.
export const MODES = {
  full: {
    label: 'Full',
    blurb: 'Deepest reviews and the larger Qwen model. Best on a PC with 16 GB+ RAM and 6+ cores.',
    engine: 'full', depth: 16, movetime: 2500, multipv: 3, ai: true, model: 'qwen3:8b', modelSize: '5.2 GB',
  },
  standard: {
    label: 'Standard',
    blurb: 'Good reviews and a small Qwen model. Works well on most modern laptops (8 GB RAM).',
    engine: 'lite', depth: 14, movetime: 1500, multipv: 3, ai: true, model: 'qwen3:1.7b', modelSize: '1.4 GB',
  },
  lite: {
    label: 'Lite',
    blurb: 'No AI chat at all. Fastest reviews; runs on almost any PC. Everything else works fully.',
    engine: 'lite-single', depth: 12, movetime: 900, multipv: 2, ai: false, model: null, modelSize: null,
  },
};
