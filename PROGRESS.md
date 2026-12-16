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

## Phase 4 — Training and dashboard
- ✅ Puzzles from your own mistakes: blunders and mistakes from reviewed games become puzzles (best move plus any equally good alternatives from the stored Stockfish lines count as correct)
- ✅ 218 generic drills, built offline with Stockfish by `scripts/build-drills.js` and committed as `static-data/drills.json` (no personal data): free pieces, save your piece, safe or not, mate in one, forks, pins, basic checkmates (K+Q, K+R, K+2R). "Mate in one" is exact; checkmates are verified by Stockfish mate scores; every other answer is checked against Stockfish's lines
- ✅ Spaced repetition (boxes at 0 / 1 / 3 / 7 / 14 / 30 days), difficulty unlocks after every 6 correct answers in a drill theme, 10-minute daily session (about 15 puzzles: due reviews first, then your mistakes, then drills that match your weaknesses), streak counter (a day counts after 5 puzzles)
- ✅ Answers are checked on the server, so the browser never receives the solution early
- ✅ Progress dashboard: blunders per game over time (the main number, with a 5-game average line and comparison with the 10 games before), pieces lost, missed mates, free pieces missed, accuracy, rating, results by colour / time control / opening, mistakes by game phase, time habits, top 3 weaknesses with example games and a matching drill button
- ✅ Today page (plan, streak, main weakness), settings for board theme, animation, auto-review and daily goal
- ✅ Demo mode: `npm run seed-demo` then `npm run demo` makes a folder of invented Stockfish-vs-Stockfish games (`demo-data/`, ignored by git). Screenshots in `docs/screenshots/` come from this demo, not from real games
- ✅ 79 automated tests (including: every drill position and answer is legal; every mate-in-one answer is really mate and all mates are listed; SRS box changes; streak rules; session building)
- 🟡 Not checked: whether the drill difficulty feels right to a ~230-rated player. Levels are a guess; tell me which feel too easy or too hard

## Phase 5 — Ask my coach and hardware modes
- ✅ Hardware check (cores, memory, graphics card name when it can be found) with a recommended mode and a plain-English reason; first-launch welcome screen lets you pick Full / Standard / Lite (Full is the default setting; a weaker PC is steered to a lighter one)
- ✅ Modes: Full (deeper Stockfish + `qwen3:8b`, 5.2 GB), Standard (lighter Stockfish + `qwen3:1.7b`, 1.4 GB), Lite (no AI at all, fastest). Switching changes how new reviews are done; the model can be replaced with any model you have installed in Ollama (Settings → Coach AI)
- ✅ Ollama connection over plain HTTP on your own computer (no key, no cloud). Clear messages when Ollama is not running or the model is not downloaded; the model size is shown and you must confirm before anything downloads
- ✅ Tools the AI must use instead of guessing: `search_games`, `get_game`, `read_profile`, `list_lessons`, `run_stockfish`, `check_move`, `remember`, `save_lesson`. Tool loop is capped at 6 rounds
- ✅ Every move written in an answer is checked: unknown or illegal moves are flagged as unverified; legal moves get a Stockfish verdict under the answer ("Stockfish disagrees: it loses about 32 points. Better: Nf3")
- ✅ Games the answer names (or the coach opened) are linked; notes appear when data is limited or when the AI answered without any tool
- ✅ Goals and preferences are remembered (and fed into the next conversation); lessons written by the AI can be saved and listed; chat history is stored locally and can be cleared
- ✅ Qwen and Stockfish never overlap: the AI holds the "ai" lock only while it is generating, Stockfish holds "engine" per search; the AI model is unloaded before a background review starts, after 1 quiet minute (`keep_alive`), and with the Unload now button
- ✅ Chat page: streaming answers, "what I looked at" chips, starter questions, unload and clear buttons
- ✅ 94 automated tests, including a fake Ollama server that scripts tool calls and checks the whole loop, the lock ordering, the tool cap, move verification, unload and download progress
- 🟡 **Not tested with real Qwen.** The sandbox cannot run Ollama, so the full loop is tested against a fake Ollama that behaves like the documented API. Please try it for real: whether `qwen3:1.7b` calls the tools reliably is the biggest unknown. If it answers without tools you will see a warning under the answer, and Full mode (`qwen3:8b`) is much better at this
- 🟡 Not tested: model downloads over a real connection; hardware detection on Windows (PowerShell query for the graphics card)

## Phase 6 — Chrome extension
- ✅ Manifest V3 extension in `extension/` (permissions: `storage` only; host access: only `http://127.0.0.1:8765`; content script on `www.chess.com` pages only reads the page address)
- ✅ "Review this game" button on `chess.com/game/live|daily/<id>` and `analysis/game/...` pages (also after Chess.com changes page without reloading). Click: the game is looked up in your public archive, saved to the `games` folder (Windows-safe name), and the review opens in a new tab
- ✅ Finished games only: the app accepts a game only after it appears in your Chess.com archive, so a live game gets the message "not finished or not saved yet"
- ✅ Optional auto-review when a game ends (popup switch, off by default). Quick checks start when the page shows a game-over marker, otherwise it checks once a minute
- ✅ Clear message when the app is not running; popup shows whether it is
- ✅ Loaded the real extension in Chromium (headless, via Playwright) against the real app: button appears on a (faked) Chess.com game page, clicking opens the review at `#/review/N`, the "not finished" message works, SPA navigation works, auto mode opens the review by itself, and the "app is not running" message shows
- ✅ Server rules tested: the extension origin may only use `/api/extension/*`; other websites are blocked everywhere; repeated checks for an unfinished game hit Chess.com at most once per 20 s
- 🟡 **Not tested on the real chess.com website** (the sandbox cannot open it): the page address patterns and the "game over" markers (`.game-over-modal-container` and similar) are my best guess and Chess.com can change them. If the button does not appear, or auto mode does not fire at game end, tell me what the page looks like and I can fix the selectors. The button itself still works on any game page because the app decides what is finished
- 🟡 Old games in your account use UUID-style ids in their links. The extension and the app accept both numeric and UUID ids, but I could not check which form Chess.com shows in the address bar for your current games

## Installer (added after the six phases)

Done: `INSTALL-CHESS-COACH.bat` + `scripts/install.ps1` (Node.js, copy to `%LOCALAPPDATA%\ChessCoach`, npm install, mode choice, Ollama, Qwen model, Desktop/Start-menu shortcuts, optional launch), `UNINSTALL-CHESS-COACH.bat` + `scripts/uninstall.ps1`, `scripts/install-helper.js` (recommend / set-mode / make-icon), 7 tests.

Tested here (Linux, PowerShell 7): the script parses; the whole flow ran for Lite and for Standard against a fake `ollama` and a fake Ollama server (copy, npm install, helper calls, mode saved, existing files in `games/` kept). The shortcut step fails on Linux because there is no Desktop or Windows shell object, so it was not exercised.

Also tested: the app's full test suite (107 tests) and a server start pass under Node v26.15.0, the current LTS that winget would install (`node:sqlite` still works). Bringing over games from an earlier `START-CHESS-COACH.bat` run was tested on Linux with a stand-in file.

NOT tested (needs a real Windows PC): winget and MSI installs of Node.js, the Ollama download and signature check, `robocopy`, creating the `.lnk` shortcuts, clearing the downloaded-file mark with `Unblock-File`, running under Windows PowerShell 5.1, the uninstaller, and a real `ollama pull`.

## Endless puzzles (added after the installer)

Done and tested on the real Windows PC (Node v26.15.0): `scripts/build-puzzle-bank.js` built `static-data/puzzle-bank.json` (18,000 puzzles, 3,000 per band, 2.5 MB) from the real Lichess download (6.2 million puzzles read). `server/puzzlebank.js` plus 5 `/api/puzzles/*` routes; `web/js/pages/puzzles.js`; a card on the Train page. Six bands: 0–500, 500–1000, 1000–1500, 1500–2000, 2000–2500 (added; it was missing from the request, likely a typo), 2500–3000+.

- 6 new automated tests: every band's puzzles are inside the band; a tenth of all puzzles replay as legal lines; no repeats within a band; wrong moves are refused 25 times in a row and the right line still works; any checkmating move counts; hints get more specific; the solution lists every move; the answer is never sent to the browser early.
- Driven by hand in the built-in browser against the real app (throwaway data folder): hint 1, hint 2, wrong move (piece snaps back, "Not quite"), a correct two-move solve with the opponent's reply, "Solved!", Enter for the next puzzle, "Show me" (answer played out), Next puzzle, Train page card. No console errors.
- Not tested: the `2000–2500` and `2500–3000+` bands by hand (covered only by the automated tests), long 4+ move puzzles by hand, pawn promotion by hand in the browser, a phone/small screen, and these puzzles do **not** count toward the daily streak or spaced repetition (left out on purpose to keep it simple).
- Known: 3 older test files (`analysis`, `explain`, `import`) report a Windows-only error when they delete their temporary folder (the SQLite file is still open). Their individual tests pass. Not fixed yet.

## Fixes after the code review of the endless puzzles (3 phases, each committed and pushed)

**Phase 1 — done and tested (Windows, real browser):**
- ✅ Old puzzle screens kept a click handler on the shared `#view` after you left, so after switching band one click sent two requests and the old puzzle could write its hint/answer into the new panel. Reproduced first (one Hint click = two requests), fixed in `web/js/pages/puzzles.js` and the same leak in `web/js/pages/train.js`, re-checked (one click = one request, answer belongs to the new band).
- ✅ A failed prefetch no longer leaves the screen stuck: stopped the server, clicked Next, restarted it, and "Try again" loaded a new puzzle.
- ✅ New test: a band that is used up starts over (7 puzzle tests now).
- Not tested: the same handler fix on the old "session" screen by hand (it is the same two-line change; its screen was not clicked through).

**Phase 2 — done and tested:**
- ✅ Removed the unused `/api/puzzles/bands` route, `bankStatus()` and the unused `rating`/`fen` fields of the answer check.
- ✅ "Next puzzle" is now `POST /api/puzzles/next` (it records the puzzle as seen, so it needs the `X-ChessCoach` header like every other write). Checked in the real app: puzzles load, Show me and Next work, 3 requests for load + two prefetches.
- ✅ README says refreshing the bank needs Node 22.15+.
- ✅ New HTTP-level test (8 puzzle tests now): the routes answer, "next" is refused without the header, the old GET address no longer works, bad ids get a 400. I added it because my own edit briefly broke `server/routes.js` (a `//` comment swallowed the rest of a line) and no test loaded that file; I caught it by starting the real app, and the new test would now catch it.

**Phase 3 — done and tested:**
- ✅ The 3 old Windows-only failures (`analysis`, `explain`, `import`) are fixed: Windows could not delete the temporary folder because the SQLite file was still open. Each test file now closes the database first and retries the delete. `npm test` now exits cleanly: 115 passed, 0 failed on 4 full runs in a row.
- 🟡 **One unexplained flake:** on the first full run after this change, `tests/ai.test.js` "the coach uses Stockfish through a tool…" failed once. I did not capture the message. It then passed 4 of 4 times alone and 4 of 4 full runs, and I did not touch that test or the code it uses. It runs a real Stockfish search, so heavy load from the other test files at the same moment is a plausible cause, but that is a guess. If it shows up again, run `node --test tests/ai.test.js` and keep the message.

**Not touched on purpose:** the installer failure you reported. I still do not have your error text, and the installer ran cleanly for me on Windows PowerShell 5.1 in Lite, Full and interactive modes (see the Installer section). The copy installed on your Desktop (`%LOCALAPPDATA%\ChessCoach`) is the OLD version without the puzzles; re-running `INSTALL-CHESS-COACH.bat` from the new code would update it. My earlier test runs left its saved mode on Lite (change it in Settings).

**What is next:** (1) get the installer's real error text from you; (2) decide whether endless puzzles should count toward the daily streak; (3) open a new pull request for the branch into `main` (PR #1 was already merged without these commits); (4) try the two hardest bands, a promotion puzzle and a phone-size screen by hand.

## Summary of what has not been tested (needs your PC)
1. `START-CHESS-COACH.bat` on Windows (written carefully, but I cannot run batch files here)
2. Real Qwen through Ollama (the whole chat loop is tested against a fake Ollama only)
3. The extension on the real chess.com website
4. Native `stockfish.exe` auto-detection; Windows hardware detection; Windows file watching and file names
5. Whether drill difficulty and the profile's thresholds feel right for a 200-500 player

## Next (what I would do after you have tried it)
1. You: install Node LTS, double-click `START-CHESS-COACH.bat`, confirm your username, import, let the first reviews finish (or press **Review all** on the Today page), do one Train session
2. You (optional): install Ollama and try **Ask Coach**; load the extension and try it on a finished game
3. Tell me: if the extension button does not appear on chess.com, if Qwen answers without using its tools (you will see a yellow note under the answer), if drills feel too easy or hard, or if any screen looks wrong on your monitor
4. Ideas not built: a real endgame trainer beyond the basic mates, opening repertoire building, sound effects, light theme, a dedicated "play it out against the engine" mode from any position
