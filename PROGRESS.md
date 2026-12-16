# Progress

Legend: ✅ done and tested here · 🟡 written, not testable in the build sandbox (needs your PC) · ⬜ not started

## Phase 1 — Design system, import, library
- ✅ Design system ("Felt & Brass"): colours, type, buttons, chips, toggles, tables, modals, toasts, empty/loading/error states
- ✅ Chess.com import (tested against the live public API for the real account: 145 games, 0 duplicates on re-sync)
- ✅ PGN parsing: results, terminations, clocks, castling, promotion, en passant, repetition, stalemate (37 automated tests)
- ✅ Library: search, filters, sorting, favourites, tags, notes, side correction, delete
- ✅ Paste / upload / drag-drop / watched `games/` folder
- 🟡 Windows `START-CHESS-COACH.bat` (written; I can't run Windows batch files here)
