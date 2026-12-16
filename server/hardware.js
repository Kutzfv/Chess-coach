// First-launch hardware check and the mode it suggests.
import os from 'node:os';
import { execFile } from 'node:child_process';
import { MODES } from './config.js';

const run = (cmd, args, ms = 4000) => new Promise((resolve) => {
  try { execFile(cmd, args, { timeout: ms, windowsHide: true }, (err, stdout) => resolve(err ? '' : String(stdout))); } catch { resolve(''); }
});

/** Best-effort graphics card name. Failing to find one is normal and fine. */
export async function detectGpu() {
  if (process.platform === 'win32') {
    const out = await run('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name']);
    const names = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (names.length) return names.join(', ');
  }
  const nv = (await run('nvidia-smi', ['--query-gpu=name', '--format=csv,noheader'])).trim();
  return nv ? nv.split(/\r?\n/)[0] : null;
}

export function recommend({ cores, ramGb, gpu }) {
  const nvidia = /nvidia|geforce|rtx|gtx/i.test(gpu || '');
  let mode, why;
  if (ramGb >= 16 && cores >= 6) { mode = 'full'; why = `Your PC has ${cores} processor cores and ${ramGb} GB of memory, which is plenty for Full mode.`; }
  else if (ramGb >= 8 && cores >= 4) { mode = 'standard'; why = `Your PC has ${cores} cores and ${ramGb} GB of memory. Standard mode keeps things quick and leaves room for your other programs.`; }
  else { mode = 'lite'; why = `Your PC has ${cores} cores and ${ramGb} GB of memory, so Lite mode (no AI chat, fast reviews) will feel best. You can still use everything else.`; }
  if (mode === 'full' && !nvidia && ramGb < 24) { mode = 'standard'; why = `Your PC has ${cores} cores and ${ramGb} GB of memory but no dedicated graphics card that I could find, so the larger AI model would be slow. Standard mode is the comfortable choice; you can still pick Full.`; }
  return { mode, why };
}

export async function hardwareReport() {
  const cores = os.cpus().length, ramGb = Math.round((os.totalmem() / 1024 ** 3) * 10) / 10, freeGb = Math.round((os.freemem() / 1024 ** 3) * 10) / 10;
  const gpu = await detectGpu();
  const rec = recommend({ cores, ramGb, gpu });
  return { cores, ramGb, freeGb, gpu, platform: process.platform, stockfishThreads: Math.max(1, Math.floor(cores / 2)), recommended: rec.mode, why: rec.why,
    modes: Object.entries(MODES).map(([key, m]) => ({ key, label: m.label, blurb: m.blurb, ai: m.ai, model: m.model, modelSize: m.modelSize })) };
}
