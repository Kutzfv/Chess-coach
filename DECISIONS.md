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

## Sounds
- **Synthesised in the browser, no sound files in the project.** Chess.com's sounds are copyrighted and the repository is public, so I did not download or bundle them (and the app's promise is that it uses no Chess.com artwork or branding). The built-in sounds are generated with Web Audio: free, nothing to license, nothing to download.
- **Your own sounds win.** Files with the known names in `data/sounds` replace the built-in ones one by one. That folder is inside `data/`, which git ignores, and the installer never touches `data/`, so private copies stay private and survive updates.
- **Which sound:** decided from the move's standard notation: checkmate, then check, then promotion, castling, capture, plain move. A capture that gives check plays the check sound, like most chess sites.
- **In review, a sound plays only when the position shown really changes** (stepping, jumping to a move, playing a line, exploring), not on every redraw, and not when entering or leaving "Try it yourself". Jumping to the start is silent. "Show me" in the older drill screens does not buzz, because giving up is not a mistake.
- **`soundOn` is now on by default** (it was an unused setting that defaulted to off). It is one switch in Settings → Board; no volume slider yet, use your computer's volume.

## Look and feel: black and gold, no outlines
- **Colours:** near-black neutral surfaces, warm white text, one yellow (#f4bd2e, from the app icon). The old green felt is gone. Move-quality colours (blue best, orange mistake, red blunder, green win) stay because they carry meaning. The coach's old purple is now the same yellow family.
- **No outlines.** Every box, button, input, chip, toggle and divider outline was removed; things are separated by shade and space. Kept on purpose: the keyboard focus ring (accessibility) and the spinner. Selected things (a mode card, a board swatch, the current page in the menu) show by a yellow fill instead of a frame. The vertical accent bars (menu, coach chat) were removed too.
- **Default board is now "Onyx"** (cream and warm grey) so the yellow highlights show up. Other boards still exist. A saved board choice is not overwritten, so someone who already saved Jade keeps it.
- **One entrance on every page:** each top-level block fades up (16px, 0.5s), staggered by 60ms. It starts when the page's content is actually on screen (before, it finished while the page was still loading, so slow pages popped in). The grey loading placeholder only appears if a page takes over 250 ms. The animation class is removed after 1 s so later redraws do not replay it.
- **Smooth pieces:** moves animate 180 ms (was 220). A dragged piece lifts (grows to 1.14x around its centre) and glides slightly behind the cursor and eases to a stop when the cursor stops (0.32 s ease-out transition on top of Chessground's per-frame jump; each frame restarts it, so it trails ~70 ms while moving and settles softly over ~0.3 s instead of snapping), then settles onto its square (0.2 s). Which square you drop on still comes from the real cursor position, not the trailing piece. Pieces Chessground is already animating are left alone.
## Dragged piece centring (bug fix)
- **Bug:** a dragged piece sat further off the cursor the closer it started to the bottom-right. **Cause:** I enlarged lifted pieces with the CSS `scale` property, which multiplies the position Chessground sets, so the error was 14% of the distance from the top-left corner. **Fix:** grow the piece's box around its centre (width/height 14.25%, negative margin) instead. Never use `scale` or `transform` on `piece`; Chessground owns `transform`.
- **Click bobble:** clicking a piece makes it hop twice in place (0.48 s, using the independent `translate` property so it cannot fight Chessground's `transform`). It starts 110 ms after the press and is skipped if the press turned into a drag or animations are off.

## Evaluation bar (Chess.com style)
- Dark half and light half, 30 px wide. The number is **horizontal**, has **no sign** (like Chess.com), and sits at the end of the bar on whichever side is ahead: dark text on the light half, light text on the dark half, so it can always be read (the old one put black text on the black half). Mate shows as M3. It follows the board when flipped.
- Moves in 0.3 s with a fast-start curve (was 0.5 s). The bar is still the Stockfish win-chance curve, clamped to 2-98%.

## Game review tab and load speed
- The first tab on the review page is now called **Game review**. Under the accuracy numbers it lists **every one of your moves** with its rating (Best, Good, Inaccuracy, Mistake, Blunder), the move Stockfish preferred, and your winning chances before and after. Filter chips: All / Good moves / Mistakes. Clicking a row (or a turning point) jumps to that move and stays on the tab (it used to switch to Moves). If a game has no known player (a pasted PGN), both sides are listed.
- The **Moves** tab now marks best moves with a check mark, not only the mistakes.
- Load speed: measured, not guessed. Opening a game takes about 20-40 ms (116 moves, with Stockfish reviewing in the background too), the Games list about 30 ms for 145 games, the server answers in 3-65 ms, and a 58-move game reviewed in 0.6 s in Lite mode. I could not find real slowness in the data path, so I did not rewrite it. What I did find: my own page entrance animation made the board wait up to 0.62 s before it was fully visible. It is now 0.3 s with 30 ms steps (about 0.4 s at most).

## Faster Stockfish reviews: an engine pool
- **Why it was slow:** a review is 60-150 independent positions. They were searched one after another by one engine process, and in Standard and Full mode that one process used a multi-thread WebAssembly build that scales poorly. Measured on this PC, from scratch, one 58-move game: Lite 2.9 s, Standard 43 s, Full 74-81 s.
- **What changed:** Stockfish now runs as a small pool of single-thread processes, and the review hands them many positions at once (also the extra "second opinion" searches for mistakes). Total use is still about half the CPU cores at low priority (cores / 2 engines). Full mode also limits the pool to one engine per 2.5 GB of RAM (each Full engine uses ~0.75 GB) and starts no more when free memory is low.
- **Result, same game:** Lite 1.3 s, Standard 3.5 s, Full 12 s (6 engines). Same search depth as before (Standard 14.0 mean, Full 16.0 mean, 1 of 71 Full positions stopped at 15) and accuracy within about half a point. Labels are not identical to the old code: on a messy 58-move game the Full mistake count was 1 (old: 3-4, and the old code itself varied between runs); on a clean 71-move game 69 of 71 labels matched, and the one difference was a borderline inaccuracy the old code flagged and the new one did not. Reason: searches are cut off by a time limit, and one thread per engine gives different tie-breaks than six. If you rely on borderline mistakes being flagged, the old behaviour was not exact either.
- **Guards:** the pool is never smaller than 1 engine; an engine that fails to start is dropped and replaced on the next job; while a live request runs, no new background search starts (keeps total use near half the cores, and the live search gets full depth); about 30 s after the work ends the pool shrinks to one engine so a loaded AI model is not squeezed by idle engines; a cancelled review stops reporting progress.
- **Live analysis is unchanged:** a single "analyse this position" request still gets cores/2 threads (about 2 s at depth 20 in both versions), and it can run while a review is going.
- **Not done:** a native Stockfish.exe (drop it in engine/ and the app uses it; it would be faster again) is not downloaded for you, since the app promises not to fetch things without you knowing.

## Review page laid out like Chess.com
- Same arrangement as the Chess.com Game Review screen you showed, in our black and gold look: the board on the left (opponent name, accuracy and a boxed clock on top, you below, evaluation bar on the left of the board), and ONE panel on the right. Top to bottom: header (back arrow, Game review title, then info / tags & notes / favorite / Chess.com buttons, with a one-line game summary under it), the coach (our rook logo as the avatar, a speech bubble with the move, its rating and Stockfish's score), a big gold **Next** button, the tabs and move list, the swing graph, and four large first / previous / next / last buttons at the bottom. The old page title row and the separate graph card are gone.
- The move list is the default tab and shows a rating icon in front of every move (check mark for best, a dot for good, ?! ? ?? for the rest), in two columns like Chess.com. The tab that used to be called Game review is now **Summary** (accuracy, counts, your moves one by one, turning points, lessons) because the panel itself is titled Game review. Say if you want the old name back.
- Switching to a move no longer changes the tab, and "Try it yourself" no longer jumps tabs. The Next button hides during retry mode, where the retry panel has its own buttons.
- The before-every-move checklist is folded into one line you can open, so the coach bubble stays short and the move list keeps room.
- Fixed on the way: the move list never scrolled to the current move (it measured the wrong box); it does now.
- The panel is exactly as tall as the board column on desktop (board plus its bars), and a fixed 700 px tall under 1100 px wide (board on top, panel below).

## Moving background (Kokonut "flow-field")
- **Ported, not installed with shadcn.** You asked for `npx shadcn@latest add https://kokonutui.com/r/flow-field.json`. That command installs a React + Tailwind component and needs a React project (`components.json`, Tailwind, TypeScript, a bundler). This app is plain JavaScript with no build step (a design choice, and the browser cannot load `.tsx`), so running it would have meant adding React, Tailwind and a bundler to the whole app. The effect itself is canvas maths with a thin React wrapper, so I ported it to `web/js/flowfield.js` (MIT licence, credit in the file and README). Behaviour is the same: streamlines that part around the cursor, swirl in its wake, scatter on click.
- **It is the site background:** one fixed canvas behind the app, panels stay solid so text stays readable, 42% opacity. Colour is the CSS colour of the canvas, set to the theme accent, so it changes with the App colour theme within 0.4 s.
- **Differences from the original:** draws over the whole window (not one box); clicks on buttons, links, fields and the chess board do not make gusts; stops drawing in a background tab; honours "reduce motion" with a still picture; a Settings switch ("Moving background", on by default) turns it off at once and saves it (`backgroundOn`).

## App colour themes
- **Black & Gold stays the standard.** Settings has a separate "App colour" picker (Black & Gold, Jade, Walnut, Slate, Midnight, Rose, Paper). It is independent of the board choice, so any mix works. Each non-gold theme takes its accent from the matching board and is always **dark** (light boards like Paper become a dark grey with a silver accent).
- Stored as the setting `uiTheme` (default `gold`). The choice is also cached in the browser so the page does not flash gold first. Board highlights (last move, selected square, arrows) stay yellow in every theme so they remain visible on every board.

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

## Ask Coach page layout

- **One centred column (max 860 px) for every screen of the page**, with the title, subtitle and coach icon centred above it. The three setup screens (AI off, Ollama not running, model download) are centred in the free space as a 580 px card; before, they were left-aligned with an inline max-width, which is what left the right side empty.
- **The chat is one card** that fills the window height (440 to 800 px) with the log scrolling inside it and the question box and the model line pinned at the bottom, so the box does not move when answers get long. Messages use flex alignment (you on the right, the coach on the left). An empty chat shows its intro centred and starts at the top.
- **`main` is now centred on very wide screens** (`margin-inline: auto`, it already had a 1480 px cap). Other pages are unaffected below that width.
- **Honest wording when the AI is off:** Lite mode says so and mentions the 1.4 GB model; if the AI is simply switched off in Settings it says that instead. The empty "()" is gone, and the matching server error no longer claims Lite mode every time.

## Multiple accounts

- **One database and one games folder per account**, not an account column on every table. Nothing can leak between accounts by a forgotten filter, deleting an account is deleting two files, and the first account keeps `data/coach.db` and `games/` so an existing install needs no move. Cost: the position cache (`eval_cache`) is no longer shared, so a second account re-analyses positions the first already did.
- **Settings are shared by the whole computer**, only the username belongs to the account. Otherwise switching to a player you study would also change your colours, sounds and mode. The shared settings and the list of accounts are in `data/accounts.json` (written to a temp file and renamed, so a crash cannot leave it half written). The old settings rows in coach.db are copied once on upgrade and then ignored.
- **Upgrade:** if `accounts.json` does not exist, an existing coach.db becomes the first account. If it never saved a username, the name that is most often "me" in its games is used. The built-in default username (it used to be mine) is now empty, so a friend never sees it.
- **Switching is one global switch for the app, not per browser tab.** That is simple and fits one person at one computer. Before switching the app refuses while games are downloading or the coach is answering, stops the review queue and waits for the running review to stop, so nothing is written to the wrong account. Reviews that were stopped are queued again when you come back (still limited by the auto-review setting). The page reloads after a switch, and so do other open tabs.
- **Names are checked with Chess.com** (one public request, no password) when added, so a typo is caught at once. If the internet is down the name is accepted and marked unverified. Capital letters are taken from the profile link.
- **Deleting an account** needs the yes in a dialog and in the API (`confirm: true`). The open account and the last account cannot be deleted. Deleting the first account removes only its .pgn files, because its folder is also the parent of the others.
- **A new account fetches its games straight away** (the same full import the welcome screen does); to avoid a surprise download of a long history, nothing is imported until you add the name.
- **The AI coach prompt** no longer says "a beginner rated 200 to 500" for everyone. It uses the average rating of the account's last ten games, so studying a stronger player does not get beginner wording.
- **Backups** are named after the account.

## Ask Coach: look things up before Qwen answers
- **The app runs the lookups, not Qwen.** A small model often skips tool calls, so `server/aiprep.js` runs the same tools (`get_game`, `run_stockfish`) when the question names a game ("game 42", "last/most recent loss") or a known opening, and appends the results to the question as "notes from the app". The saved chat keeps only what you typed. If the lookup fails, Qwen simply answers as before.
- **Openings are a move-order list, never analysis.** `server/openings.js` holds 24 openings as move lists only. Every score and best move comes from Stockfish at the current mode's depth. Two positions per opening (after the signature move and after the usual reply) so both "play it" and "play against it" are covered. At most 2 openings per question.
- **Positions it looked at count as checked.** They go into the same list the post-answer move check uses, and the "answered without looking" warning is not shown when a lookup happened.
- **Not done:** sending bad moves back to Qwen to rewrite (option 3) and written opening notes (option 4). Reviews do not use Qwen and are unchanged.
- **Ask Coach chat layout (Claude/ChatGPT style).** The chat page fills the window height (a negative bottom margin cancels the page's bottom padding), messages scroll in a centred 760 px column, and the composer is docked under it. The "You / Coach" labels and the card are gone; the coach's answer has no bubble. Only the chat screen changed.
