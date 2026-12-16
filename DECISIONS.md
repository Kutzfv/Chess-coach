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
