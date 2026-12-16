// Starts Chess Coach on the demo data folder (see seed-demo.js).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
process.env.CHESSCOACH_HOME = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'demo-data');
console.log('DEMO MODE: invented games in ./demo-data. Your real data is untouched.');
await import('../server/index.js');
