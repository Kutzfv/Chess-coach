// Builds static-data/puzzle-bank.json from the free Lichess puzzle database (CC0, public domain).
//   1. Download https://database.lichess.org/lichess_db_puzzle.csv.zst
//   2. node scripts/build-puzzle-bank.js path/to/lichess_db_puzzle.csv.zst
// Keeps only well-rated puzzles (many plays, stable rating) and a random PER_BAND of each rating band.
// Nothing personal is in the output. Run it again with a newer download to refresh the bank.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { BANDS, bandOf } from '../shared/puzzlebands.js';

const PER_BAND = 3000;
const input = process.argv[2];
if (!input || !fs.existsSync(input)) { console.error('Usage: node scripts/build-puzzle-bank.js <lichess_db_puzzle.csv.zst>'); process.exit(1); }

// Small seeded random generator so the same download gives the same bank.
let seed = 20261216; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };

const pools = Object.fromEntries(BANDS.map((b) => [b.key, { seen: 0, keep: [] }]));
const rl = readline.createInterface({ input: fs.createReadStream(input).pipe(zlib.createZstdDecompress()), crlfDelay: Infinity });
let first = true, total = 0;
for await (const line of rl) {
  if (first) { first = false; continue; }                     // header row
  const [id, fen, moves, rating, dev, pop, plays, themes] = line.split(',');
  total++;
  if (Number(dev) > 100 || Number(pop) < 70 || Number(plays) < 150 || moves.split(' ').length < 2) continue;   // keep only trustworthy puzzles
  const band = bandOf(Number(rating)); if (!band) continue;
  const pool = pools[band]; pool.seen++;
  const row = [id, fen, moves, Number(rating), themes];
  if (pool.keep.length < PER_BAND) pool.keep.push(row);       // reservoir sampling: every puzzle has the same chance
  else { const j = Math.floor(rnd() * pool.seen); if (j < PER_BAND) pool.keep[j] = row; }
}
const out = { source: 'Lichess puzzle database (CC0, https://database.lichess.org/#puzzles)', fields: ['id', 'fen', 'moves', 'rating', 'themes'], bands: {} };
for (const b of BANDS) { pools[b.key].keep.sort((a, c) => a[3] - c[3]); out.bands[b.key] = pools[b.key].keep; console.log(`${b.label}: kept ${pools[b.key].keep.length} of ${pools[b.key].seen} good puzzles`); }
const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'static-data', 'puzzle-bank.json');
fs.writeFileSync(file, JSON.stringify(out));
console.log(`Read ${total} puzzles. Wrote ${file} (${(fs.statSync(file).size / 1e6).toFixed(1)} MB)`);
