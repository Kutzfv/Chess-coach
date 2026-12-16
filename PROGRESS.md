# Progress

Legend: ✅ done and tested here · 🟡 written, not testable in the build sandbox (needs your PC) · ⬜ not started

## Phase 1 — Design system, import, library
- ✅ Design system ("Felt & Brass"): colours, type, buttons, chips, toggles, tables, modals, toasts, empty/loading/error states
- ✅ Chess.com import (tested against the live public API for the real account: 145 games, 0 duplicates on re-sync)
- ✅ PGN parsing: results, terminations, clocks, castling, promotion, en passant, repetition, stalemate (37 automated tests)
- ✅ Library: search, filters, sorting, favourites, tags, notes, side correction, delete
- ✅ Paste / upload / drag-drop / watched `games/` folder
- 🟡 Windows `START-CHESS-COACH.bat` (written; I can't run Windows batch files here)

## Phase 2 — Board and Stockfish review
- ✅ Stockfish 19 (npm WASM build) run as a separate low-priority process, ~half your cores, priority queue, eval cache; native `stockfish.exe` in `engine/` is picked up automatically
- ✅ Review pipeline: every position evaluated, Lichess win-chance labels, accuracy, turning points, stored in SQLite (tested on real games from the live Chess.com account and on mate/stalemate fixtures)
- ✅ Review screen: board (Chessground), arrow keys, flip, move list, evaluation bar + graph, best-move arrows, threats/undefended highlight, engine lines you can click to play out, free exploration from any position, retry mode with hints, "how labels work" panel (tested by driving it in headless Chromium)
- ✅ Background queue with Pause button; "never Qwen + Stockfish at once" lock is in `server/gate.js` (used by the AI in phase 5)

## Phase 3 — Explanations and player profile
- ✅ Plain-English explanations with no AI (`server/coach/explain.js`): hanging/unprotected pieces, bad captures, ignored threats, missed free captures, missed and allowed mates, forks, pins, short tactics, unsafe king moves, opening principles. Each one is built from board facts (attackers, defenders, exchange values) plus the Stockfish line, has a "simple good move" when the best move is too advanced, a hint ladder for retry mode, and a rule of thumb. If no single reason can be verified it says so and just shows the better line (tested)
- ✅ End-of-game summary: what you did well, the main lessons, one thing to practise
- ✅ Player profile (`server/profile.js`), rebuilt after every reviewed game: recurring mistakes, pieces you lose most, strengths, blunder-rate trend, openings (3+ games), time habits, endgames, puzzle results, goals, past advice. Recent games weigh more (half-life 20 games); a mistake is only called a habit after 3 different games, otherwise it is an "early signal"; every item links to the games and moves behind it; improvement is flagged (tested, and run on 37 real reviewed games)
- ✅ Profile page: confidence meter, evidence links that open the game at that move, confirm / add note / hide / delete on each item, goals and preferences, backup, JSON export, delete profile, delete everything (type DELETE)
- 🟡 Time-trouble and fast-move habits need clock data; they are tested only against synthetic rules, real games here had few clocked moves

Untested: the profile is tuned on one real account (about 37 reviewed games). Thresholds may need adjusting.
