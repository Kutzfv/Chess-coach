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

## Sounds (added after the review fixes) (committed and merged)

Built: `shared/sounds.js` (which sound a move gets, from its notation), `web/js/sound.js` (made in the browser with Web Audio; optional own files from `data/sounds`), `GET /api/sounds` + `/user-sounds`, a Settings switch and "Play a test" button, `soundOn` now defaults to on. Hooked into game review (stepping, exploring, retry), the endless puzzles and the older drill screens.

Tested here (real app, real Chromium pane, Windows): the right sound fires for every move of two real games (plain moves, castling, a check, captures, checkmate), stepping backwards plays the move you land on, jumping to the start is silent, a wrong puzzle move plays the buzz, a mating puzzle move plays checkmate then the solved fanfare, the Settings test plays all seven kinds, the switch turns everything silent and back on, and a user-supplied `move.wav` replaces only the move sound. 2 new automated tests (the move-to-sound rules; only known file names are listed and served). I verified sounds by counting the audio parts each one creates, because this environment has no speakers.

**Not tested: how any of it actually SOUNDS.** I could not listen. The synthesised sounds are my own design, not copies of Chess.com's, and may need tuning by ear (tell me which is too loud, too long or too sharp). Also not hand-tested: the review "Try it yourself" retry mode sounds, dragging your own moves in review's explore mode, the older drill screens' sounds, `.mp3`/`.ogg`/`.m4a` files (only `.wav` was tried), and any phone.

**Why not Chess.com's own sounds:** they are copyrighted and this repository is public, so they are not downloaded or bundled. If you want them, put your own copies in `data/sounds` (see README).

## Look and feel pass (black & gold) (committed and merged)

Done: black/yellow palette, all outlines removed, one shared fade-up entrance for every page, board theme Onyx by default, smooth piece drag/settle, 180 ms move animation. Tests: 117 pass. Checked in the real app: Today, Review, Puzzles and Settings screens look right; computed styles confirm the yellow active menu item; a measured fast flick (300 px in 120 ms) trails the cursor by about 100-160 px and catches up ~100 ms after you stop, piece scales to 1.14 while dragging.

Not tested: a real mouse drag by a person (Chessground ignores scripted mouse events, so I measured the smoothing with the CSS directly); every page screenshot (only four looked at: Library, Progress, Profile, Ask Coach, Welcome and the review side panels have not been looked at after the border removal); phone layout; the entrance on slow pages; whether the drag glide feels right (tune the .09s in board.css). Existing users who saved the Jade board keep it.

## App colour themes (committed and merged)
Seven dark palettes via CSS variables (data-ui). Tested: in the real app, clicking Midnight changes the surface and accent colours, saves the setting and survives reload; chart markers follow the accent. Not looked at: Jade, Walnut, Slate, Rose and Paper on screen (only built from the same variables), text contrast on each, the first-paint flash on a slow machine, phone layout.

## Drag centring fix + click bobble (committed and merged)
Fixed the off-centre drag (see DECISIONS). Checked in the real app by placing a lifted piece with Chessground's own position formula at the top-left, middle and bottom-right: centre is 0 px off the cursor everywhere, size 1.14x. A real click on a piece starts the hop animation and shows its move dots. Not tested: a person's real drag, the hop feeling right (tune the numbers in createBoard in board.js), touch screens, the hop on review's explore mode.


1. `START-CHESS-COACH.bat` on Windows (written carefully, but I cannot run batch files here)
2. Real Qwen through Ollama (the whole chat loop is tested against a fake Ollama only)
3. The extension on the real chess.com website
4. Native `stockfish.exe` auto-detection; Windows hardware detection; Windows file watching and file names
5. Whether drill difficulty and the profile's thresholds feel right for a 200-500 player

## Moving background (committed and merged)
Ported Kokonut's flow-field to web/js/flowfield.js; it is the background of the whole app, takes the App colour theme's accent, and has a Settings switch. Tested in the real app: canvas appears and paints; colour changes Midnight, Rose, Gold; the switch removes and restores it and is saved across reload; simulated mouse moves and a click cause no errors and stir the wind. Not tested: CPU/battery cost over time (not measured), a real mouse, phones, the reduced-motion still frame, text legibility over the streaks on every page (only Today and Settings looked at), a 4K screen.

## Evaluation bar (committed and merged)
Rebuilt like Chess.com's (see DECISIONS). Checked in the real app over 24 positions, normal and flipped: the number is on the right side, horizontal, and readable (contrast checked by measuring) every time; looked at two screenshots. Not tested: mate scores (M3) on screen, very small phone layout, whether 0.3 s feels responsive enough (tune in pages.css), the live-analysis bar while exploring your own moves.

## Promotion picker fix (committed and merged)
The four promotion boxes were empty because the picker sat outside the .cg-wrap element, and Chessground only draws piece pictures inside it. It now carries the cg-wrap class. Checked on a throwaway board: all four boxes show queen, rook, bishop and knight (76 px each) and clicking the queen reports promotion q. Not tested: a real drag onto the last rank in the puzzle or review screens, black promotions, the picker on a phone.

## Game review tab + faster page entrance (committed and merged)
Done and checked in the real app on a copy of your real database: tab renamed, 58-row list for a real 116-ply game, filters (47 good / 11 mistakes), row click jumps and keeps the tab, current row stays in view while stepping 40 plies, one scroll area. Entrance animation shortened. Not tested: unreviewed games on this tab (shows the old placeholder text), games with no player colour, phone width, and whether the new speed feels fast enough on your PC. I could not reproduce a slow load, so if it still feels slow tell me which screen.

## Faster reviews (engine pool) (committed and merged)
See DECISIONS. Checked: benchmark old vs new code on the same game in all three modes (depth and accuracy match), a new test for concurrent searches, full suite, and the real app on a copy of your database: a 91-move game reviewed in Full mode in about 10 s with the progress bar moving, cancel mid-review, switching mode mid-session (old engines replaced, none left behind), live analysis during a review and while paused. Not tested: a PC with less RAM or fewer cores than this one (6 engines here), a native Stockfish.exe in engine/ with the pool, long runs of many games in a row (memory over hours), the installed copy (needs the installer re-run).

## Review page in the Chess.com layout (committed and merged)
See DECISIONS. Checked in the real app on a copy of your database: desktop sizes 1600x940 and 1280x720 (measured: two columns, panel as tall as the board column, nothing overflowing), the stacked layout at 800 px (looked at the panel and board in screenshots), a blunder / best move / start position (coach bubble and list heights adapt), Next and the four nav buttons, disabled at the ends, tabs, graph click, favorite, info and notes dialogs, retry mode hiding Next, an unreviewed game. Not tested: how it looks at full size on your monitor (the preview pane here shows a 1600 px window scaled down, so I judged fine detail at the 800 px size), phones, the Ask Coach and Today pages (untouched), the real Chess.com layout side by side, keyboard-only use of the new buttons.

## Ask Coach page, centred (committed and merged)
See DECISIONS. All four screens (chat, AI off, Ollama not running, model download) now sit in one centred column with the title and coach icon centred, and the chat is one card that fills the height, with the box pinned at the bottom. Also fixed the wording: it said "off in Lite mode" and showed an empty "()" even when you were in Full mode with the AI switched off. Checked in the real app on a copy of your database at 1920x1000, 1000x760 and 390x800: measured the content as exactly centred (0 px off) on all four screens, empty-chat intro centred in the log, no page scrolling or sideways overflow, form visible on a phone, the Lite-mode and switched-off wording, and the download and not-running screens (forced by pointing the copy at an absent model / wrong Ollama address). Not tested: a real conversation with the AI (the model was never asked a question here, so long-answer scrolling, the typing dots and the Stockfish-checked move lines are unchecked after the layout change), light use of the other themes, keyboard-only use.

## Multiple accounts (committed and merged)
See DECISIONS. A new computer now asks for a Chess.com username (empty box, checked with Chess.com) on the welcome screen. Settings has an Accounts section: add a username (checked with Chess.com), switch between accounts, delete one (with a confirmation). Each account has its own database and games folder; computer settings (mode, colours, sounds, Ollama) are shared. The sidebar shows whose account is open. Tests: 8 new (127 in all pass): data kept apart, settings shared, bad/unknown/duplicate names, removal (never the open account, never the last, the first account's removal keeps the others' PGN files), the API, and upgrading an old coach.db. Checked in the real app on a copy of your database (it upgraded to the first account with its 145 games, 42 reviews and settings intact; added and switched to and deleted a second account; the old account was untouched; switching in the middle of a review stopped it cleanly and wrote nothing into the other account) and on an empty data folder acting as a new computer (welcome screen, error messages). Not tested: the installer on a second PC; two browser tabs open at once (the reload-on-switch event); a real sync for a second account (I avoided downloading a stranger's whole history, the sync code is the same one your account uses); the first-sync toast after adding; phones; very large accounts in the list; Windows locking the database file when deleting an account that was opened earlier in the same run.

## Ask Coach looks things up first (named games and openings)
Before Qwen answers, the app now does two lookups itself and puts the results under your question: (1) if you name a game ("game 42", "my last loss") it opens that game's saved Stockfish review; (2) if you name one of 24 common openings (Caro-Kann, Italian, Najdorf, London…) it has Stockfish look at the position after the opening's signature move and after the usual reply. Qwen is told to use those notes, and the moves it writes are still checked afterwards. Reviews are untouched. Tests: 4 new (131 in all pass): every opening's move order is legal, an opening question reaches Qwen with real Stockfish lines and the saved chat shows only your words, a game question hands over the review and links the game, "my most recent loss" finds the game, an unknown game id is ignored, a general question is left alone. Not tested: a real conversation with Qwen (the model is faked in tests, so whether it actually follows the notes is unknown), how long the extra Stockfish lookups feel before the first word on your PC (two short searches per opening), openings not in the list (they still fall back to Qwen's memory plus the warning), "game 3" typed in some other sense being read as game 3 in your library.

## Ask Coach looks like a normal chat app
The chat page is now laid out like Claude or ChatGPT: no title or card, your messages in a rounded bubble on the right, the coach's answers as plain text on the left, a rounded box docked at the bottom with a round gold send button, and the model / Unload / Clear line under it in small text. The chat scrolls above the box; the page itself never scrolls. Other Ask Coach screens (AI off, Ollama not running, download) are unchanged. Checked in the real app on a copy of your database with the real qwen3.5:4b model: the empty screen, one real question ("most recent loss") end to end (the new lookups ran, the answer streamed in and linked game 144), and a phone-sized window (box and nav bar do not overlap, no page scroll). Not tested: very long answers scrolling, a long chat history, whether the answer's chess claims were correct (I did not check the Qwen answer against the game), other colour themes, a real phone.

## Next (what I would do after you have tried it)
1. You: install Node LTS, double-click `START-CHESS-COACH.bat`, confirm your username, import, let the first reviews finish (or press **Review all** on the Today page), do one Train session
2. You (optional): install Ollama and try **Ask Coach**; load the extension and try it on a finished game
3. Tell me: if the extension button does not appear on chess.com, if Qwen answers without using its tools (you will see a yellow note under the answer), if drills feel too easy or hard, or if any screen looks wrong on your monitor
4. Ideas not built: a real endgame trainer beyond the basic mates, opening repertoire building, sound effects, light theme, a dedicated "play it out against the engine" mode from any position
