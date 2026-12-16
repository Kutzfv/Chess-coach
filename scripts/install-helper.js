// Small helper the Windows installer (scripts/install.ps1) calls. It lives in Node
// so the parts that decide things can be tested without Windows.
//
//   node scripts/install-helper.js recommend         -> JSON: hardware, suggested mode, all modes
//   node scripts/install-helper.js set-mode <mode>   -> saves the chosen mode in the app's settings
//   node scripts/install-helper.js make-icon <file>  -> writes a Windows .ico for the shortcuts
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** A .ico file can hold PNG pictures as they are, so no image library is needed. */
export function buildIco(pngs) {
  const head = Buffer.alloc(6); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let offset = 6 + 16 * pngs.length; const entries = []; const bodies = [];
  for (const png of pngs) {
    if (png.readUInt32BE(0) !== 0x89504e47) throw new Error('Not a PNG file.');
    const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
    const e = Buffer.alloc(16);
    e[0] = w >= 256 ? 0 : w; e[1] = h >= 256 ? 0 : h; e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6);
    e.writeUInt32LE(png.length, 8); e.writeUInt32LE(offset, 12);
    offset += png.length; entries.push(e); bodies.push(png);
  }
  return Buffer.concat([head, ...entries, ...bodies]);
}

export function parseSizeGb(text) { const n = parseFloat(String(text || '').replace(',', '.')); return Number.isFinite(n) ? n : 0; }

async function recommendJson() {
  const { hardwareReport } = await import('../server/hardware.js');
  const r = await hardwareReport();
  return {
    recommended: r.recommended, why: r.why,
    hardware: { cores: r.cores, ramGb: r.ramGb, gpu: r.gpu },
    modes: r.modes.map((m) => ({ key: m.key, label: m.label, blurb: m.blurb, ai: m.ai, model: m.model, modelSize: m.modelSize, sizeGb: parseSizeGb(m.modelSize) })),
  };
}

async function setMode(mode) {
  const { MODES } = await import('../server/config.js');
  if (!MODES[mode]) throw new Error(`Unknown mode "${mode}". Use full, standard or lite.`);
  const { setSettings } = await import('../server/db.js');
  // modeChosen tells the first-run screen to keep this choice instead of re-suggesting one.
  setSettings({ mode, modeChosen: true, aiEnabled: MODES[mode].ai });
  return { mode };
}

function makeIcon(out) {
  if (!out) throw new Error('Give a file name, for example: make-icon chess-coach.ico');
  const pngs = ['icon128.png', 'icon48.png', 'icon16.png'].map((n) => fs.readFileSync(path.join(ROOT, 'extension', 'icons', n)));
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, buildIco(pngs));
  return { icon: path.resolve(out) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, arg] = process.argv.slice(2);
  try {
    const out = cmd === 'recommend' ? await recommendJson()
      : cmd === 'set-mode' ? await setMode(arg)
      : cmd === 'make-icon' ? makeIcon(arg)
      : (() => { throw new Error('Unknown command. Use: recommend | set-mode <mode> | make-icon <file>'); })();
    console.log(JSON.stringify(out));
  } catch (e) { console.error(e.message); process.exit(1); }
}
