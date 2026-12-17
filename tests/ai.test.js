import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-ai-'));
process.env.CHESSCOACH_HOME = home;
const { setSettings, all, get } = await import('../server/db.js');
const { importPgnText } = await import('../server/import.js');
const { analyzeGame } = await import('../server/analysis.js');
const { engine } = await import('../server/engine.js');
const { gate } = await import('../server/gate.js');
const AI = await import('../server/ai.js');
const { runTool } = await import('../server/aitools.js');
const { rebuildProfile } = await import('../server/profile.js');
const { recommend } = await import('../server/hardware.js');

// ---------- a fake Ollama (the real Qwen cannot be downloaded in the build sandbox)
const fake = { script: [], requests: [], loaded: true, unloaded: 0, gateDuringChat: [], models: [{ name: 'qwen3:1.7b', size: 1.4e9 }], pulls: 0 };
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (d) => (body += d)); req.on('end', () => {
    const j = body ? JSON.parse(body) : {};
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: fake.models }));
    if (req.url === '/api/ps') return res.end(JSON.stringify({ models: fake.loaded ? [{ name: 'qwen3:1.7b' }] : [] }));
    if (req.url === '/api/generate') { if (j.keep_alive === 0) { fake.unloaded++; fake.loaded = false; } return res.end('{}'); }
    if (req.url === '/api/pull') { fake.pulls++; res.write(JSON.stringify({ status: 'pulling manifest' }) + '\n'); res.write(JSON.stringify({ status: 'downloading', completed: 50, total: 100 }) + '\n'); return res.end(JSON.stringify({ status: 'success' }) + '\n'); }
    if (req.url === '/api/chat') {
      fake.requests.push(j); fake.gateDuringChat.push(gate.snapshot()); fake.loaded = true;
      const step = fake.script.shift() || { content: 'Fallback answer.' };
      const msg = step.tool_calls ? { role: 'assistant', content: '', tool_calls: step.tool_calls.map((c) => ({ function: { name: c.name, arguments: c.args } })) } : null;
      if (msg) { res.write(JSON.stringify({ message: msg, done: false }) + '\n'); return res.end(JSON.stringify({ done: true }) + '\n'); }
      const words = step.content.split(/(?<= )/); for (const w of words) res.write(JSON.stringify({ message: { role: 'assistant', content: w }, done: false }) + '\n');
      return res.end(JSON.stringify({ done: true }) + '\n');
    }
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}`;
const events = []; const send = (e) => events.push(e);
const reset = () => { fake.script = []; fake.requests = []; fake.gateDuringChat = []; events.length = 0; };

setSettings({ username: 'Bob', ollamaUrl: url, mode: 'lite' });
// one reviewed game so tools have something real to read
const id = importPgnText('[Date "2025.01.01"]\n[White "Bob"]\n[Black "Alice"]\n[Result "0-1"]\n[TimeControl "600"]\n\n1. e4 e5 2. Qh5 Nc6 3. Qxe5+ Nxe5 0-1\n').added[0];
await analyzeGame(id); rebuildProfile();
setSettings({ mode: 'standard' });
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const START_E4E5 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';

test.after(async () => { server.close(); engine.shutdown(); });

test('hardware advice: strong PC gets Full, small PC gets Lite, no graphics card steps Full down', () => {
  assert.equal(recommend({ cores: 12, ramGb: 32, gpu: 'NVIDIA GeForce RTX 3060' }).mode, 'full');
  assert.equal(recommend({ cores: 8, ramGb: 16, gpu: 'Intel UHD Graphics' }).mode, 'standard');
  assert.equal(recommend({ cores: 4, ramGb: 8, gpu: null }).mode, 'standard');
  assert.equal(recommend({ cores: 2, ramGb: 4, gpu: null }).mode, 'lite');
});
test('status: off in Lite mode, and reports installed / loaded model in Standard', async () => {
  setSettings({ mode: 'lite' }); assert.equal((await AI.aiStatus({ fresh: true })).enabled, false);
  setSettings({ mode: 'standard' }); const s = await AI.aiStatus({ fresh: true });
  assert.ok(s.enabled && s.running && s.hasModel && s.loaded); assert.equal(s.model, 'qwen3:1.7b');
  setSettings({ aiModelOverride: 'qwen3:4b' }); assert.equal(AI.activeModel(), 'qwen3:4b'); assert.equal((await AI.aiStatus({ fresh: true })).hasModel, false);
  setSettings({ aiModelOverride: '' });
});
test('clear messages when the AI cannot run: Lite mode, Ollama not running, model missing', async () => {
  reset(); setSettings({ mode: 'lite' }); await assert.rejects(AI.ask('hi', send), (e) => e.code === 'ai_off'); setSettings({ mode: 'standard' });
  setSettings({ ollamaUrl: 'http://127.0.0.1:1' }); await assert.rejects(AI.ask('hi', send), (e) => e.code === 'no_ollama' && /Ollama/.test(e.message)); setSettings({ ollamaUrl: url });
  fake.models = []; await assert.rejects(AI.ask('hi', send), (e) => e.code === 'no_model' && /not downloaded/.test(e.message)); fake.models = [{ name: 'qwen3:1.7b' }];
});
test('the coach uses Stockfish through a tool, sees the result, and its moves get checked', async () => {
  reset();
  fake.script = [{ tool_calls: [{ name: 'run_stockfish', args: { fen: START_E4E5 } }] }, { content: '<think>hmm</think>Develop with Nf3, then bring out Nc3. Qh5 looks fun but is risky. Qxf7 is a fantasy.' }];
  const r = await AI.ask('What should White play here?', send);
  assert.deepEqual(r.tools, ['run_stockfish']);
  assert.equal(fake.requests.length, 2);
  const toolMsg = fake.requests[1].messages.find((m) => m.role === 'tool'); assert.ok(toolMsg); const out = JSON.parse(toolMsg.content);
  assert.ok(out.best_move && out.top_lines.length >= 1, 'the model got real Stockfish output');
  assert.ok(!r.answer.includes('think'), 'thinking text is removed');
  assert.ok(events.some((e) => e.type === 'token') && events.some((e) => e.type === 'tool' && e.name === 'run_stockfish') && events.at(-1).type === 'done');
  const by = Object.fromEntries(r.checks.map((c) => [c.san, c]));
  assert.ok(by.Nf3 && ['ok', 'inexact'].includes(by.Nf3.status), JSON.stringify(by.Nf3));
  assert.equal(by.Qh5?.status === 'ok', false);                          // Stockfish does not call Qh5 best
  assert.equal(by.Qxf7?.status, 'unverified');                           // illegal here (nothing on f7 to take)
  assert.ok(r.model === 'qwen3:1.7b');
});
test('Qwen and Stockfish never overlap: the gate is held as "ai" only while generating', async () => {
  reset(); fake.script = [{ tool_calls: [{ name: 'run_stockfish', args: { fen: AFTER_E4 } }] }, { content: 'Reply with e5, the classic answer.' }];
  await AI.ask('Black to move after 1.e4?', send);
  for (const g of fake.gateDuringChat) { assert.equal(g.ai, 1); assert.equal(g.engine, 0); }
  assert.equal(gate.snapshot().ai, 0);
});
test('tool loop is capped so a confused model cannot run forever', async () => {
  reset(); fake.script = Array.from({ length: 20 }, () => ({ tool_calls: [{ name: 'read_profile', args: {} }] }));
  const r = await AI.ask('loop?', send); assert.equal(fake.requests.length, AI.MAX_TOOL_ROUNDS + 1); assert.ok(r.answer.length > 5);
});
test('answers without any tool use carry a plain warning', async () => {
  reset(); fake.script = [{ content: 'Always check your pieces are safe.' }];
  const r = await AI.ask('Any tips?', send); assert.ok(r.notes.some((n) => /without looking at your games/.test(n)));
});
test('tools read real data: search_games links the game, get_game and read_profile say when data is limited', async () => {
  const ctx = { fens: [], gameIds: new Map(), opened: new Set(), limited: [], toolsUsed: [] };
  const s = await runTool('search_games', { opponent: 'Alice' }, ctx); assert.equal(s.total_matching, 1); assert.ok(ctx.gameIds.has(id));
  const g = await runTool('get_game', { id }, ctx); assert.equal(g.opponent, 'Alice'); assert.ok(g.biggest_mistakes.length >= 1 && g.biggest_mistakes[0].fen_before); assert.ok(ctx.fens.length >= 1);
  const p = await runTool('read_profile', {}, ctx); assert.ok(ctx.limited.some((l) => /reviewed game/.test(l)), 'one game is called thin'); assert.equal(p.reviewed_games, 1);
  assert.match((await runTool('get_game', { id: 99999 }, ctx)).error, /No game/);
  const none = await runTool('search_games', { opponent: 'Nobody' }, ctx); assert.equal(none.total_matching, 0); assert.ok(ctx.limited.some((l) => /could not find/.test(l)));
});
test('only games the answer names (or the coach opened) are linked, not everything it glanced at', async () => {
  reset(); fake.script = [{ tool_calls: [{ name: 'search_games', args: { limit: 5 } }] }, { content: `You lost badly in game ${id}, so start there.` }];
  const r = await AI.ask('Which game should I look at?', send); assert.deepEqual(r.games.map((g) => g.id), [id]);
});
test('check_move: rejects illegal moves, judges legal ones with Stockfish', async () => {
  const ctx = { fens: [], gameIds: new Map(), opened: new Set(), limited: [], toolsUsed: [] };
  const bad = await runTool('check_move', { fen: START_E4E5, move: 'Qxf7' }, ctx); assert.equal(bad.legal, false); assert.ok(bad.legal_moves.length);
  const blunder = await runTool('check_move', { fen: START_E4E5, move: 'Qh5' }, ctx); assert.equal(blunder.legal, true); assert.ok(blunder.stockfish_best_move);
  const uci = await runTool('check_move', { fen: START_E4E5, move: 'g1f3' }, ctx); assert.equal(uci.legal, true); assert.equal(uci.san, 'Nf3');
  assert.match((await runTool('run_stockfish', { fen: 'nonsense' }, ctx)).error, /FEN/);
});
test('goals and lessons: remember and save_lesson write to the local database', async () => {
  const ctx = { fens: [], gameIds: new Map(), opened: new Set(), limited: [], toolsUsed: [] };
  assert.ok((await runTool('remember', { kind: 'goal', text: 'Stop hanging my queen' }, ctx)).saved);
  assert.ok((await runTool('save_lesson', { title: 'Queen safety', body: 'Check before every queen move.', game_ids: [id] }, ctx)).saved);
  assert.equal(get("SELECT source FROM memory WHERE text LIKE 'Stop hanging%'").source, 'ai');
  assert.equal((await runTool('list_lessons', {}, ctx)).lessons.length, 1);
  assert.match(AI.systemPrompt(), /Stop hanging my queen/, 'remembered goals reach the next conversation');
  assert.match((await runTool('remember', { kind: 'bogus', text: 'x' }, ctx)).error, /kind/);
});
test('the system prompt enforces the rules: tools first, finished games only, say when data is thin', () => {
  const p = AI.systemPrompt(); for (const w of [/Never invent/, /check_move/, /Only discuss finished games/, /data is limited/, /opponent threatening/]) assert.match(p, w);
});
test('Unload now frees the model, and a background review unloads it first', async () => {
  fake.loaded = true; assert.ok(await AI.unloadModel()); assert.equal(fake.loaded, false);
  reset(); fake.script = [{ content: 'ok' }]; await AI.ask('hello', send); fake.loaded = true; const before = fake.unloaded;
  await AI.prepareForEngine(); assert.equal(fake.unloaded, before + 1);
});
test('model downloads report progress and finish', async () => {
  const seen = []; await AI.pullModel('qwen3:1.7b', (p) => seen.push(p)); assert.ok(seen.some((p) => p.total === 100 && p.completed === 50)); assert.equal(fake.pulls, 1);
});
test('chat history is stored and can be cleared', () => {
  assert.ok(AI.history().length >= 4); assert.equal(AI.history().at(-1).role, 'assistant'); AI.clearHistory(); assert.equal(AI.history().length, 0);
});

// ---------- looked up before Qwen answers (named games and openings)
const lastUser = (req) => req.messages.filter((m) => m.role === 'user').at(-1).content;
test('every opening in the list is a legal move order, and its checkpoints name who is to move', async () => {
  const { OPENINGS, checkpoints, findOpenings } = await import('../server/openings.js');
  for (const o of OPENINGS) { const cps = checkpoints(o); assert.equal(cps.length, 2, o.name); assert.ok(['White', 'Black'].includes(cps[0].toMove) && cps[0].toMove !== cps[1].toMove, o.name); }
  assert.deepEqual(findOpenings('How do I play against the Caro-Kann?').map((o) => o.name), ['Caro-Kann Defense']);
  assert.deepEqual(findOpenings('Najdorf or Dragon?').map((o) => o.name), ['Najdorf Sicilian', 'Dragon Sicilian']);
  assert.equal(findOpenings('any tips?').length, 0);
});
test('an opening question gets Stockfish positions first, and counts as having used Stockfish', async () => {
  reset(); fake.script = [{ content: 'Play d4 and take space.' }];
  const r = await AI.ask('How do I play against the Caro-Kann?', send);
  const q = lastUser(fake.requests[0]);
  assert.match(q, /Caro-Kann Defense, main positions checked by Stockfish/); assert.match(q, /1\.e4 c6 \(White to move\): Stockfish's best is/);
  assert.ok(r.tools.includes('run_stockfish')); assert.ok(!r.notes.some((n) => /without looking/.test(n)));
  assert.ok(events.some((e) => e.type === 'tool' && e.name === 'run_stockfish'));
  assert.ok(r.checks.some((c) => c.san === 'd4' && c.status !== 'unverified'), 'the move it quotes is checked against those positions');
  assert.ok(!AI.history().some((m) => /Notes from the app/.test(m.content)), 'the saved chat shows only what the player typed');
});
test('a game question hands Qwen the saved review first, and links the game', async () => {
  reset(); fake.script = [{ content: `In game ${id} you gave away your queen early.` }];
  const r = await AI.ask(`Why did I lose game ${id}?`, send);
  const q = lastUser(fake.requests[0]); assert.match(q, new RegExp(`Game ${id}, already looked up`)); assert.match(q, /biggest_mistakes/);
  assert.ok(r.tools.includes('get_game')); assert.deepEqual(r.games.map((g) => g.id), [id]);
  reset(); fake.script = [{ content: 'Look at your queen moves.' }];
  await AI.ask('Look at my most recent loss. What went wrong?', send); assert.match(lastUser(fake.requests[0]), new RegExp(`Game ${id}, already looked up`));
  reset(); fake.script = [{ content: 'Sorry.' }]; await AI.ask('Why did I lose game 99999?', send); assert.doesNotMatch(lastUser(fake.requests[0]), /already looked up/);
});
test('a general question is left alone: no lookups, so the "general advice" warning stays', async () => {
  reset(); fake.script = [{ content: 'Keep your pieces safe.' }];
  const r = await AI.ask('Any tips?', send); assert.equal(lastUser(fake.requests[0]), 'Any tips?'); assert.ok(r.notes.some((n) => /without looking/.test(n)));
});
