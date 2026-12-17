# Chess Coach

My own chess coach app because I'm too broke for chess.com.

Chess Coach runs **on your own Windows PC**. It pulls in your finished Chess.com games, checks every move with the Stockfish engine, explains your mistakes in plain English, remembers how you play, and turns your mistakes into short daily training. An optional free AI (Qwen, through Ollama) lets you ask your coach questions. Nothing leaves your computer, it needs no account or API key, and it never asks for your Chess.com password.

![Today](docs/screenshots/today.png)

*The screenshots here use invented demo games, not real ones.*

| Review a game | Train your weak spots | See your progress |
| --- | --- | --- |
| ![Review](docs/screenshots/review.png) | ![Train](docs/screenshots/train-puzzle.png) | ![Progress](docs/screenshots/progress.png) |

## What you get

- **Import** your public Chess.com games with one click (or automatically when the app starts). You can also paste a game, upload a `.pgn` file, or drop one in the `games` folder.
- **Library**: search by opponent, filter by date, result, colour, time control, opening, rating or accuracy; sort by anything; favourites, tags and notes.
- **Game review**: a board you can step through with the arrow keys, an evaluation bar and graph, move labels (best, good, inaccuracy, mistake, blunder), best-move arrows, a "threats" view, jump to the three biggest turning points, retry a mistake with hints, and explore any position with live engine lines.
- **Plain-English explanations without AI**: hanging pieces, missed free captures, missed mates, forks, pins, unsafe king moves. If the app cannot name a clear reason, it says so and just shows the better line.
- **Player profile**: your recurring mistakes, strengths, openings and time habits, built from your games with links to the evidence. You can correct or delete anything.
- **Training**: your own blunders become puzzles, plus 200+ drills (free pieces, mate in one, forks, pins, safe or not, basic checkmates), spaced repetition, a 10-minute daily session and a streak.
- **Endless puzzles**: pick a difficulty (0–500 up to 2500–3000+) and keep going. Finish one and the next is already loaded. A wrong move says "Not quite" and lets you try again, as often as you like. **Hint** gives the idea, then the piece to move; **Show me** plays out the answer. 18,000 real, rated puzzles from the free Lichess puzzle collection; "difficulty" is the Lichess puzzle rating, which is not the same scale as a Chess.com rating.
- **Sounds**: a click for every move, with different sounds for captures, castling, promotion, check and checkmate, plus a buzz for a wrong puzzle move and a chime when you solve one. They play while you step through a game review, explore moves, retry a mistake, and in every puzzle screen. Switch them off in **Settings → Board**, and press **Play a test** to hear all of them. The sounds are made inside the app (no sound files). To use your own sounds instead, put files named `move`, `capture`, `castle`, `promote`, `check`, `checkmate`, `correct`, `wrong` or `solved` (`.mp3`, `.wav`, `.ogg` or `.m4a`) in the `data/sounds` folder and reload. Any you leave out stay built in. `data` is never uploaded or committed.
- **Progress**: blunders per game over time is the main number, with pieces lost, missed mates, accuracy, results, mistakes by game phase, time habits and your top three things to work on.
- **Ask my coach** (optional): a free local AI that must look at your games and ask Stockfish, and whose moves are checked for legality and against Stockfish.
- **Chrome extension** (optional): a "Review this game" button on finished Chess.com games.

## Install (Windows, about 10 minutes, plus the AI download)

**The easy way: one double-click.**

1. **Download Chess Coach.** On the GitHub page press the green **Code** button, then **Download ZIP**. Right-click the ZIP, choose **Extract All**, and open the new folder. (Do not run it from inside the ZIP.)
2. **Double-click `INSTALL-CHESS-COACH.bat`.** It does everything for you and tells you what it is doing:
   - installs **Node.js** if you do not have it (Windows may ask permission: choose Yes);
   - copies the app to `%LOCALAPPDATA%\ChessCoach` and downloads its parts, including the Stockfish engine;
   - checks your PC and suggests **Full**, **Standard** or **Lite**. Press Enter to accept, or type 1, 2 or 3;
   - for Full and Standard, installs **Ollama** and downloads the **Qwen** AI model (5.2 GB for Full, 1.4 GB for Standard; this is the slow part);
   - puts a **Chess Coach** icon on your Desktop and Start menu.
3. Press **Y** when it offers to open Chess Coach, type your Chess.com username, and press **Import my games**. To add a friend, or a stronger player to study, open **Settings > Accounts**: each username keeps its own games, reviews and training, and you can switch between them.

Next time, double-click the **Chess Coach** icon on your Desktop. A black window stays open while the app runs; close it to stop the app.

You can run the installer again whenever you like. It updates the app and keeps your games. To remove everything, double-click `UNINSTALL-CHESS-COACH.bat` (it keeps your games unless you type DELETE; Node.js and Ollama stay installed).

If Windows shows "Windows protected your PC", press **More info**, then **Run anyway**. The installer is a plain text script you can open in Notepad.

**The manual way** (if the installer does not work on your PC): install Node.js LTS from <https://nodejs.org>, then double-click `START-CHESS-COACH.bat` in the folder you extracted. The first run downloads the app's parts. Install Ollama yourself (see below) if you want the AI.

### Choosing a mode

On first launch the app checks your computer and recommends one of three modes. You can change it any time in **Settings**.

| Mode | Best for | Reviews | AI chat |
| --- | --- | --- | --- |
| **Full** (default) | 16 GB+ memory, 6+ cores, ideally a graphics card | Deepest | Larger Qwen model (`qwen3:8b`, about 5.2 GB) |
| **Standard** | Most laptops (8 GB) | Good | Small Qwen model (`qwen3:1.7b`, about 1.4 GB) |
| **Lite** | Older PCs | Fast | None. Everything else works fully |

Stockfish only ever uses about half of your processor cores at low priority, and the AI and Stockfish never run at the same moment. There are **Pause** and **Unload AI** buttons in the bottom left of the app.

### Turning on the AI coach (optional)

The installer already does this for Full and Standard. If you chose Lite and want the AI later, or skipped it:

1. Install **Ollama** from <https://ollama.com/download> and open it once (a llama icon appears near your clock).
2. In Chess Coach choose **Ask Coach**. It shows the model's size and asks before it downloads anything.
3. Ask away. The AI goes to sleep after a minute of quiet to free your memory. You can use any model you already have in Ollama: **Settings → Coach AI**.

### The Chrome extension (optional)

1. Open `chrome://extensions` in Chrome and switch on **Developer mode** (top right).
2. Press **Load unpacked** and choose the **`extension`** folder inside the Chess Coach folder.
3. Start Chess Coach, then open a **finished** game on chess.com. A gold **Review this game** button appears at the bottom right. Click it and your review opens in the app.

Click the extension's icon to see whether the app is running, and to turn on "review automatically when my game ends". The app only accepts a game once Chess.com has saved it as finished, so it can never be used for help during a live game. Chess Coach is not made by or connected to Chess.com.

## Where is my data?

Everything is in the Chess Coach folder: your games in `games`, your database in `data`, backups in `backups`. Make a backup copy, export your profile, or delete everything from the **Profile** page. None of it is ever uploaded, and `.gitignore` keeps it out of git if you ever put this folder on GitHub.

## Fixing common problems

| What you see | What to do |
| --- | --- |
| The installer says "Node.js is still missing" | Close the window and run the installer again (Windows sometimes needs a fresh window to see a new program), or install the LTS version from <https://nodejs.org> yourself. |
| The Qwen download stops partway | Run the installer again, or open **Ask Coach** and press the download button. It carries on where it stopped. |
| "Node.js is not installed" or "too old" | Install the newest LTS from <https://nodejs.org>, then double-click the file again. |
| Setup fails with network errors | Check your internet, and that antivirus or a firewall is not blocking `npm`. Run the file again. |
| "Port 8765 is already in use" | Chess Coach is probably already open. Close the other black window, or restart the PC. |
| The page says "Chess Coach isn't running" | Start `START-CHESS-COACH.bat` and keep the black window open. |
| Windows Firewall asks about "node" | Choose **Cancel** or **Private networks only**. The app only listens on your own computer. |
| Import says no games found | Check your username spelling. Only public standard-chess games are imported. |
| A review is slow | Switch to **Standard** or **Lite** in Settings, or use the **Pause** button while you play. |
| "I cannot reach Ollama" | Open Ollama (llama icon). It must be running for Ask Coach. |
| The extension button says the app is not running | Start the app first, then click the button again. |
| The extension button does not appear | Reload the Chess.com page. Chess.com can change its page layout, which is the most fragile part of the extension. |

## Optional: try it with demo data

```
npm run seed-demo
npm run demo
```

This makes a separate `demo-data` folder with invented Stockfish-versus-Stockfish games. It never touches your real games.

## For tinkerers

```
npm install
npm test          # 100 automated tests
npm start
```

Built with plain Node.js, SQLite (built in to Node), the Lichess `chessground` board, `chess.js` and Stockfish 19 (WebAssembly). No build step. The reasoning behind the choices is in [DECISIONS.md](DECISIONS.md), and what has and has not been tested is in [PROGRESS.md](PROGRESS.md).

If you have the native `stockfish.exe` (from <https://stockfishchess.org/download/>), put it in the `engine` folder and the app uses it instead; it is faster.

## Licences

Chess Coach is GPL-3.0-or-later. It includes Stockfish (GPL-3), chessground and its piece set (GPL-3, from Lichess), `chess.js` (BSD) and the Bricolage Grotesque and Instrument Sans fonts (SIL OFL). The endless puzzles are a sample of the Lichess puzzle database, which is public domain (CC0). The moving background is a plain-JavaScript port of the "flow-field" background from Kokonut UI by @dorianbaffier (MIT licence, https://kokonutui.com). It does not use Chess.com artwork or branding.

To refresh the puzzle bank (optional): download `lichess_db_puzzle.csv.zst` from <https://database.lichess.org/#puzzles> (about 300 MB), then run (needs Node.js 22.15 or newer) `node scripts/build-puzzle-bank.js path\to\lichess_db_puzzle.csv.zst`.
