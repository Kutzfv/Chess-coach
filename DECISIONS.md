# Decisions

Choices made while building overnight (no questions were possible). Newest at the bottom of each section.

## Architecture
- **One local Node.js server + your normal browser.** No Electron. The server listens on `127.0.0.1` only, checks the `Host` and `Origin` headers, and requires a custom `X-ChessCoach` header on every write, so a random website cannot talk to it.
- **No frontend build step.** The UI is plain ES modules served straight from the `web/` folder; board = Lichess's open-source *chessground* (GPL-3), rules = *chess.js*. Nothing to compile on Windows.
- **Database: Node's built-in `node:sqlite`** (needs Node 22.13+) instead of `better-sqlite3`, which can need Visual Studio build tools on Windows.
- **Stockfish 19 from the `stockfish` npm package** (WebAssembly, runs inside Node as a separate low-priority process). It needs no download or admin rights. If you drop a native `stockfish.exe` into `engine/`, that is used instead (faster).
- **Win-chance maths follows Lichess's open-source code** (fetched from `lichess-org/lila` and `scalachess`, not from memory): `winChance = 2/(1+e^(-0.00368208·cp)) − 1`, eval clamped to ±1000 cp, mate = ±1000 cp. Labels use the drop in win chance: inaccuracy ≥ 5 points, mistake ≥ 10, blunder ≥ 15 (Lichess: 0.1 / 0.2 / 0.3 in the −1…+1 scale). Accuracy per move = `103.17·e^(−0.04354·drop) − 3.17 (+1)`, averaged over the game.
- **Default port 8765.** Everything personal lives in `games/`, `data/`, `backups/`, `exports/` — all git-ignored.

## Import
- Only the Chess.com **archives** endpoint is used (never the live/current-games endpoint), so only finished games can arrive. Non-standard rules (Chess960, odds, …) are skipped.
- Requests are sequential with a 400 ms gap, retry on HTTP 429, and a generic `User-Agent` (no personal info). Finished past months are fetched once; the current and previous month are re-checked on each sync.
- Duplicate rule: same Chess.com game id (numeric **or** UUID — old games use UUIDs) = same game. Without an id, same players + date + moves = same game. Two *different* Chess.com games with identical moves are both kept.
- Pasted/uploaded PGNs with `Result "*"` (unfinished) are refused — that is the "finished games only" guarantee. Illegal moves are refused with a plain-English reason.
- Filenames: `YYYY-MM-DD_vs_Opponent_result.pgn`, with forbidden characters, reserved names (CON, NUL…), trailing dots and over-long names handled; collisions get `_2`, `_3`.

## Explanations (no AI)
- Every explanation is anchored in facts I can compute: attackers/defenders (static exchange), what the opponent's best reply captured, mate-in-one detection, fork and pin geometry, plus Stockfish's line. If none of the checks fits, the app says it cannot name one simple reason and shows the better line. It never guesses a reason.
- Small differences are ignored: only inaccuracy (win chance −5), mistake (−10) and blunder (−15) get an explanation. Praise is only given for verified things (checkmate, a free piece taken).
- When the engine's best move is hard to understand, a second "simple good move" is offered, chosen from Stockfish's multi-line results and re-checked for safety.

## Player profile
- Recomputed from stored review data after every analysed game, so it never drifts from what the games say. Nothing is invented: every item has links to the game and ply it came from.
- Recency weight: half-life 20 games. A recurring mistake needs ≥ 3 different games to count as a habit (below that: "early signal", confidence capped at 35%). Openings need ≥ 3 games. Trend compares the newest 10 games against the 10 before.
- Corrections win over the calculation: confirm, add a note, hide (dismiss) or delete. Deleted items stay deleted even if more games would show them again.
- Backups use SQLite `VACUUM INTO` into `backups/`; exports are JSON and never include settings secrets or the Ollama URL.

## Training
- Drills are generic and pre-built (`static-data/drills.json`) so they work instantly and offline, and nothing personal is ever in them. They are generated from random games that start with common openings; board-logic detectors propose candidates and Stockfish decides the correct answers (all moves within 4-5 win-percentage points of the best count as correct, so a good alternative is never marked wrong).
- Spaced repetition is a simple Leitner scheme: right answer = next box, wrong answer = back to box 0 and due again today. Solving with a hint keeps the box (comes back tomorrow). Intervals 0/1/3/7/14/30 days.
- "10-minute session" = 15 puzzles (about 40 seconds each). A day counts for the streak at 5 puzzles, so a bad day still keeps the streak alive.
- Puzzle answers are validated on the server; the browser is only sent the question and the hints.
- Positions where you were already clearly lost (win chance under 25%) are not turned into puzzles, and unexplained mistakes are only used if they were big (20+ points).

## Endless puzzles
- **Real rated puzzles, not generated ones.** Difficulty bands need ratings, and inventing ratings would be made-up data. The bank is a random sample of the Lichess puzzle database (CC0, free, solutions verified by Stockfish on Lichess's side). Only puzzles with 150+ plays, a stable rating (deviation 100 or less) and popularity 70+ are kept, 3,000 per band, shuffled with a fixed seed so rebuilding gives the same bank. Committed to the repo (2.5 MB, no personal data); the 311 MB download is only needed to refresh it.
- **"Infinite" means no repeats until the band is used up, then it starts over.** 3,000 per band is more than a normal player gets through; the full database would be 6 million but not worth a 300 MB install.
- **Answers stay on the server.** The browser gets the position after the opponent's first move and checks each move through `/api/puzzles/check`. Unlimited tries, nothing is stored about wrong attempts. Like Lichess, any move that checkmates counts as correct.
- **Hints use only real data:** the puzzle's theme tag in plain English, then the piece and square to move. No invented explanations. "Show me" is the third level.
- **Bands are "puzzle difficulty", not Chess.com Elo.** A 0–500 band exists but is small and very easy (Lichess puzzle ratings start near 400). Not connected to streaks or spaced repetition for now.

## Review fixes (overnight, no questions possible)
- **No build order was given, so I chose one:** bugs first, then clean-up, then old test failures. Phase 1 = the stale click handler, the stuck-after-failure load and the missing "band used up" test. Phase 2 = remove unused code, make "next puzzle" a POST, README Node note. Phase 3 = the three Windows-only test-cleanup failures. Each phase is committed and pushed to `claude/focused-curie-cpab3r` only. No pull request was opened and `main` was not touched.
- **Click handlers on the shared page container are always removed when you leave a page.** `#view` is reused by every screen, so a listener left behind keeps firing for a screen that no longer exists.
- **Tests close their database before deleting their temporary folder.** Windows cannot delete an open file, which made three test files fail at cleanup even though every test inside passed. The delete also retries a few times.
- **I did not change the installer.** I could not reproduce the reported failure and was never given the error text, so changing it would be guessing. It is the first item under "What is next" in PROGRESS.md.
- **"Next puzzle" is a POST**, not a GET, because it writes (it marks the puzzle as seen) and the rule is that every write needs the `X-ChessCoach` header. Unused API pieces (`/api/puzzles/bands`, `bankStatus`) were deleted rather than kept "for later".
- **A failed puzzle load shows the message and a "Try again" button** instead of a dead end, and a failed prefetch is never reused.

## Dashboard
- The headline is blunders per game, as asked, shown as the latest 10 games against the 10 before, plus a 5-game rolling line. Fewer than 5 reviewed games shows a "numbers settle after about 10" note instead of a trend.
- Time habits show the share of mistakes by seconds spent. The page states that hard positions take longer, so it never says slower play causes mistakes.
- Rating is shown for one time control at a time (the most played unless you pick one), because mixing blitz and rapid ratings makes a meaningless line.

## AI coach and hardware modes
- The AI is only a conversation layer. Facts come from tools that read the local database and Stockfish. The system prompt forbids inventing games or stats, and the server independently checks every move it writes, so a wrong move is flagged even if the model ignores the prompt.
- Moves written as bare squares ("e4") are not flagged when they are not legal moves, because they are usually just mentions of a square. Piece moves, captures and castling are flagged when they are not legal in any position the tools looked at.
- Qwen3 is asked with `think: false` and any `<think>` text is stripped, so answers are short and quick on a weak PC.
- The "never run Qwen and Stockfish at once" rule is enforced by one lock (`server/gate.js`). The AI lock is held only while Ollama is generating; tools such as Stockfish run between generations. A background review first asks Ollama to unload the model. Memory use is also freed after 1 idle minute.
- Downloads: the browser shows the model and size and asks first; the server refuses `/api/ai/pull` without `confirm: true`.
- Recommended mode: 16+ GB and 6+ cores is Full, but only with a dedicated graphics card or 24+ GB (the 8B model on CPU alone is slow); 8+ GB and 4+ cores is Standard; anything smaller is Lite. Full is still the default setting if hardware cannot be checked, as requested.

## Chrome extension
- The extension never analyses or decides anything. It sends the game's address to the app, and the app only accepts it if the game is in the public Chess.com archive for your username, which only contains finished games. That is the guarantee behind "finished games only"; the page markers are only used to check sooner in auto mode.
- Content script matches all of `www.chess.com/*` (not just game URLs) because Chess.com switches pages without reloading; it only reads the address and does nothing on non-game pages. It uses a shadow DOM so Chess.com's styles cannot break the button and the button cannot break the page.
- All network calls go through the service worker, so the web page can never read the app's answers. The app allows the `chrome-extension://` origin on `/api/extension/*` only, and still requires the `X-ChessCoach` header. Any installed Chrome extension could call these two endpoints; the worst it can do is import your own finished games.
- The auto-review setting lives in the extension (Chrome's synced storage), not in the app.

## Installer

- **Plain PowerShell + a .bat, no .exe.** `INSTALL-CHESS-COACH.bat` runs `scripts/install.ps1` with the policy bypass for that one run. A signed `.exe` installer needs a code-signing certificate (not free), and an unsigned one gets a louder Windows warning than a readable script. The script is ASCII only and uses no PowerShell 7 features, so it runs on the PowerShell that ships with Windows 10/11.
- **Installs to `%LOCALAPPDATA%\ChessCoach`**, not wherever the ZIP was extracted, so deleting the Downloads folder cannot delete your games. Re-running updates the program files and never deletes anything (no mirror/purge copy; `data`, `games`, `backups`, `exports` are never copied from the download).
- **Node.js:** winget first, then the official MSI from nodejs.org checked against its published SHA-256. **Ollama:** winget first, then `OllamaSetup.exe` from ollama.com, only run if its Windows signature is valid. Nothing else is downloaded and no downloaded text is run as a script.
- **The mode is chosen with the same hardware rules the app uses** (`server/hardware.js`, via `scripts/install-helper.js`), so the installer and the first-run screen agree. The installer saves the choice and the first-run screen keeps it (`modeChosen`).
- **The model download uses `ollama pull`** with up to three tries (it resumes). If it fails the app still installs and Ask Coach offers the same download later.
- **Uninstaller** runs from a copy in TEMP so the app folder is not in use. It removes shortcuts and program files, keeps personal data unless you type DELETE, and leaves Node.js and Ollama alone because other programs may use them.
- **Earlier run carried over once.** If you already ran `START-CHESS-COACH.bat` from the extracted folder, the installer copies that folder's `data`, `games` and `backups` into the install folder the first time (only when the install folder has no database yet) and leaves the originals alone.
- **Copied files are unblocked** (`Unblock-File`) so the Desktop icon does not show a security warning every launch.
