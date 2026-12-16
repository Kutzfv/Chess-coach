// Makes a DEMO data folder with invented games so you can try the app (or take screenshots) without real data.
//   npm run seed-demo        then        npm run demo
// The games are played by Stockfish against itself; the "player" makes occasional random blunders on purpose.
// The demo lives in ./demo-data (ignored by git). It never touches your real games or database.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.CHESSCOACH_HOME = path.join(root, 'demo-data');
const { setSettings } = await import('../server/db.js');
const { importPgnText } = await import('../server/import.js');
const { analyzeGame } = await import('../server/analysis.js');
const { engine } = await import('../server/engine.js');
const { rebuildProfile } = await import('../server/profile.js');
const { puzzlesFromGame, loadDrills } = await import('../server/training.js');
const { all } = await import('../server/db.js');
setSettings({ username: 'DemoPlayer', mode: 'lite', onboarded: true, syncOnLaunch: false });

let seed = 42; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const OPEN = ['e4 e5 Nf3 Nc6 Bc4', 'd4 d5 c4 e6', 'e4 c5 Nf3 d6', 'e4 e6 d4 d5', 'Nf3 d5 g3', 'e4 c6 d4 d5', 'd4 Nf6 c4 g6'];
const OPP = ['PawnStorm', 'KnightRider', 'QuietBishop', 'RookLift', 'CastleKing', 'ForkMaster', 'EndgameEd', 'TacticTina'];
const N = Number(process.argv[2]) || 24;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const pickLine = async (c, rank) => {
  const r = await engine.analyse(c.fen(), { depth: 7, multipv: 3, movetime: 200, priority: 'interactive' });
  const lines = r.lines.filter((l) => l.pv?.[0]); if (!lines.length) return null;
  return lines[Math.min(lines.length - 1, rank)].pv[0];
};
const mv = (c, u) => c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

for (let g = 0; g < N; g++) {
  const white = g % 2 === 0, c = new Chess(); const opp = OPP[g % OPP.length];
  for (const s of pick(OPEN).split(' ')) c.move(s);
  let adjudicated = null;
  while (!c.isGameOver() && c.history().length < 120 && !adjudicated) {
    const myTurn = (c.turn() === 'w') === white; let u;
    if (myTurn && rnd() < 0.07) { const ms = c.moves({ verbose: true }); const m = pick(ms); u = m.from + m.to + (m.promotion || 'q'); }   // a deliberate slip
    else u = await pickLine(c, myTurn ? (rnd() < 0.35 ? 1 : 0) : 0);
    if (!u) break; mv(c, u);
    if (c.history().length % 10 === 0 && c.history().length > 30) { // resign when clearly lost
      const r = await engine.analyse(c.fen(), { depth: 8, multipv: 1, movetime: 200, priority: 'interactive' }); const s = r.lines[0]?.score;
      if (s && (s.type === 'mate' || Math.abs(s.value) > 700)) adjudicated = (s.value > 0) === (c.turn() === 'w') ? 'loser' : 'winner';
    }
  }
  let res = '1/2-1/2', term = 'drawn';
  if (c.isCheckmate()) { res = c.turn() === 'w' ? '0-1' : '1-0'; term = 'checkmate'; }
  else if (adjudicated) { const turnLoses = adjudicated === 'loser'; res = (c.turn() === 'w') === turnLoses ? '0-1' : '1-0'; term = 'resignation'; }
  const day = new Date(Date.now() - (N - g) * 86400000 * 1.3); const ds = day.toISOString().slice(0, 10).replace(/-/g, '.');
  const w = white ? 'DemoPlayer' : opp, b = white ? opp : 'DemoPlayer';
  const wins = (res === '1-0' && white) || (res === '0-1' && !white);
  const pgn = `[Event "Demo game"]\n[Site "Chess Coach demo"]\n[Date "${ds}"]\n[White "${w}"]\n[Black "${b}"]\n[Result "${res}"]\n[WhiteElo "${white ? 410 + g * 6 : 450}"]\n[BlackElo "${white ? 450 : 410 + g * 6}"]\n[TimeControl "600"]\n[Termination "${res === '1/2-1/2' ? 'Game drawn' : (wins ? 'DemoPlayer' : opp) + (term === 'checkmate' ? ' won by checkmate' : ' won by resignation')}"]\n\n${c.history().map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ` : '') + m).join(' ')} ${res}\n`;
  const r = importPgnText(pgn, 'demo');
  const id = r.added?.[0]; if (id) { await analyzeGame(id); console.log(`game ${g + 1}/${N}: ${w} vs ${b} ${res}`); }
}
for (const g of all('SELECT id FROM games WHERE analyzed = 1')) puzzlesFromGame(g.id);
loadDrills(); rebuildProfile();
engine.shutdown();
console.log('\nDemo ready. Start it with:  npm run demo');
process.exit(0);
