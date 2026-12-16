// Tests for the parts of the Windows installer that can be checked without Windows.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildIco, parseSizeGb } from '../scripts/install-helper.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const helper = (args, home) => execFileSync(process.execPath, [path.join(ROOT, 'scripts/install-helper.js'), ...args], { env: { ...process.env, CHESSCOACH_HOME: home, NODE_NO_WARNINGS: '1' }, encoding: 'utf8' });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cc-inst-'));

test('recommend prints the three modes with model names and sizes', () => {
  const r = JSON.parse(helper(['recommend'], tmp()));
  assert.ok(['full', 'standard', 'lite'].includes(r.recommended));
  assert.deepEqual(r.modes.map((m) => m.key), ['full', 'standard', 'lite']);
  assert.equal(r.modes[0].model, 'qwen3:8b');
  assert.equal(r.modes[1].model, 'qwen3:1.7b');
  assert.equal(r.modes[2].ai, false);
  assert.equal(r.modes[2].sizeGb, 0);
  assert.ok(r.modes[0].sizeGb > 4);
});

test('set-mode saves the mode and tells the first-run screen to keep it', () => {
  const home = tmp();
  helper(['set-mode', 'standard'], home);
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', "import('./server/db.js').then(m=>console.log(JSON.stringify(m.getSettings())))"], { cwd: ROOT, env: { ...process.env, CHESSCOACH_HOME: home, NODE_NO_WARNINGS: '1' }, encoding: 'utf8' });
  const s = JSON.parse(out);
  assert.equal(s.mode, 'standard'); assert.equal(s.modeChosen, true); assert.equal(s.aiEnabled, true);
  helper(['set-mode', 'lite'], home);
});

test('set-mode refuses an unknown mode', () => {
  assert.throws(() => execFileSync(process.execPath, [path.join(ROOT, 'scripts/install-helper.js'), 'set-mode', 'turbo'], { env: { ...process.env, CHESSCOACH_HOME: tmp() }, stdio: 'pipe' }));
});

test('make-icon writes a valid .ico that wraps the extension PNGs', () => {
  const file = path.join(tmp(), 'x.ico'); helper(['make-icon', file], tmp());
  const b = fs.readFileSync(file);
  assert.equal(b.readUInt16LE(0), 0); assert.equal(b.readUInt16LE(2), 1); assert.equal(b.readUInt16LE(4), 3);
  for (let i = 0; i < 3; i++) {
    const size = b.readUInt32LE(6 + i * 16 + 8), off = b.readUInt32LE(6 + i * 16 + 12);
    assert.equal(b.readUInt32BE(off), 0x89504e47, 'each entry points at a PNG');
    assert.ok(off + size <= b.length);
  }
  assert.throws(() => buildIco([Buffer.from('nope')]));
});

test('parseSizeGb reads the sizes shown in the mode cards', () => {
  assert.equal(parseSizeGb('5.2 GB'), 5.2); assert.equal(parseSizeGb(null), 0);
});

test('installer files are in the shape Windows needs', () => {
  for (const f of ['INSTALL-CHESS-COACH.bat', 'UNINSTALL-CHESS-COACH.bat']) {
    const t = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(t.includes('\r\n') && !/[^\r]\n/.test(t), `${f} must use Windows line endings`);
  }
  // Windows PowerShell 5.1 reads a script without a byte-order mark as ANSI, so keep them plain ASCII.
  for (const f of ['scripts/install.ps1', 'scripts/uninstall.ps1']) {
    const t = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/[^\x00-\x7f]/.test(t), `${f} must be plain ASCII`);
    assert.ok(!/\?\?|&&|\|\|/.test(t.replace(/'[^']*'/g, '')), `${f} must avoid PowerShell 7-only syntax`);
  }
});

test('installer never copies personal folders and only downloads from nodejs.org and ollama.com', () => {
  const t = fs.readFileSync(path.join(ROOT, 'scripts/install.ps1'), 'utf8');
  for (const d of ['data', 'games', 'backups', 'exports']) assert.ok(t.includes(`'${d}'`), `${d} must be excluded from the copy`);
  assert.ok(!/\/MIR|\/PURGE/i.test(t), 'copy must never delete files in the destination');
  const hosts = [...t.matchAll(/https?:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi)].map((m) => m[1]).filter((h) => h !== '127.0.0.1');
  for (const h of hosts) assert.ok(['nodejs.org', 'ollama.com'].includes(h), `unexpected download host ${h}`);
  assert.ok(!/Invoke-Expression|\biex\b/i.test(t), 'no downloaded code is ever run as a script');
});
