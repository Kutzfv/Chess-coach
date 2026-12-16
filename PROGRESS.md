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
