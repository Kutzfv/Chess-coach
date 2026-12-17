// "Ask my coach": a free local AI (Qwen, through Ollama) that must use tools instead of guessing.
//  - talks to Ollama over plain HTTP on this computer (no key, no cloud)
//  - holds the 'ai' side of the gate while it generates, so Stockfish and Qwen never run at once
//  - unloads the model after a quiet minute, or on demand
//  - every move it mentions is checked for legality and against Stockfish before you see the verdict
import { Chess } from 'chess.js';
import { getSettings, run, all, get } from './db.js';
import { MODES } from './config.js';
import { gate } from './gate.js';
import { emit } from './events.js';
import { TOOLS, runTool, checkMoveWithEngine } from './aitools.js';
import { prepare } from './aiprep.js';

export const MAX_TOOL_ROUNDS = 6;
const base = () => getSettings().ollamaUrl.replace(/\/+$/, '');
export const activeModel = () => { const s = getSettings(); return s.aiModelOverride || MODES[s.mode]?.model || null; };
export const aiAvailable = () => { const s = getSettings(); return !!(s.aiEnabled && MODES[s.mode]?.ai); };

async function ollama(pathname, { method = 'GET', body, timeout = 8000 } = {}) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(base() + pathname, { method, signal: ctl.signal, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
    if (!res.ok) { const txt = await res.text().catch(() => ''); throw Object.assign(new Error(txt.slice(0, 200) || `Ollama answered ${res.status}`), { status: res.status }); }
    return res;
  } finally { clearTimeout(t); }
}

let statusCache = { at: 0, v: null };
export async function aiStatus({ fresh = false } = {}) {
  const s = getSettings(); const model = activeModel();
  const out = { enabled: aiAvailable(), mode: s.mode, model, modelSize: MODES[s.mode]?.modelSize || null, running: false, installed: [], hasModel: false, loaded: false, pull };
  if (!out.enabled) return out;
  if (!fresh && Date.now() - statusCache.at < 4000 && statusCache.v?.model === model) return { ...out, ...statusCache.v.part, pull };
  try {
    const tags = await (await ollama('/api/tags', { timeout: 2500 })).json();
    out.running = true; out.installed = (tags.models || []).map((m) => ({ name: m.name, size: m.size }));
    out.hasModel = out.installed.some((m) => m.name === model || m.name === model + ':latest' || m.name.split(':')[0] === model);
    try { const ps = await (await ollama('/api/ps', { timeout: 2500 })).json(); out.loaded = (ps.models || []).some((m) => m.name === model || m.model === model); } catch { /* older Ollama */ }
  } catch { out.running = false; }
  statusCache = { at: Date.now(), v: { model, part: { running: out.running, installed: out.installed, hasModel: out.hasModel, loaded: out.loaded } } };
  return out;
}
const bust = () => { statusCache = { at: 0, v: null }; };

let touched = false;
/** Called before a background review starts: free the model first (best effort), so the two never compete. */
export async function prepareForEngine() { if (touched) await unloadModel(); }
let pull = null;
export const pullState = () => pull;
/** Start a download in the background. The caller has already shown the size and got a yes. */
export function startPull(name) {
  if (pull && !pull.done) return pull;
  pull = { model: name, status: 'starting', completed: 0, total: 0, done: false, error: null };
  pullModel(name, (p) => { Object.assign(pull, p); emit('ai', { pull }); })
    .then(() => { pull.done = true; pull.status = 'done'; emit('ai', { pull }); })
    .catch((e) => { pull.done = true; pull.error = e.message; emit('ai', { pull }); });
  return pull;
}
export async function unloadModel() {
  const model = activeModel(); clearTimeout(idleTimer); touched = false;
  if (!model) return false;
  try { await ollama('/api/generate', { method: 'POST', body: { model, keep_alive: 0 }, timeout: 5000 }); bust(); emit('ai', { loaded: false }); return true; } catch { return false; }
}
let idleTimer = null;
const armIdle = () => { clearTimeout(idleTimer); const m = Math.max(0.5, Number(getSettings().aiIdleMinutes) || 1); idleTimer = setTimeout(() => { unloadModel(); }, m * 60000); idleTimer.unref?.(); };

/** Download a model (the caller has already shown the size and asked). Progress goes out as 'ai' events. */
export async function pullModel(name, onProgress) {
  const res = await ollama('/api/pull', { method: 'POST', body: { name, stream: true }, timeout: 6 * 3600 * 1000 });
  const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true }); let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
      let j; try { j = JSON.parse(line); } catch { continue; }
      if (j.error) throw new Error(j.error);
      onProgress?.({ status: j.status, completed: j.completed || 0, total: j.total || 0 });
    }
  }
  bust(); return true;
}

// ---------------------------------------------------------------- the coach's brief
/** Describes the active account's level from their own games, so the same prompt suits a beginner or a stronger player you are studying. */
function level() {
  const r = get('SELECT ROUND(AVG(my_elo)) AS r FROM (SELECT my_elo FROM games WHERE my_elo IS NOT NULL ORDER BY date DESC, id DESC LIMIT 10)')?.r;
  if (!r) return 'a newer player';
  return `${r < 900 ? 'a beginner' : 'an improving player'} (recent games rated about ${r})`;
}
export function systemPrompt() {
  const s = getSettings(); const goals = all("SELECT text FROM memory WHERE kind IN ('goal','preference') ORDER BY pinned DESC, id DESC LIMIT 8").map((m) => '- ' + m.text);
  return `You are the personal chess coach inside the Chess Coach app. You are talking to ${s.username || 'this player'}, ${level()} who plays on Chess.com.
Be warm, encouraging, plain and short. No jargon. Prefer 3 to 6 short sentences, or a short list.

HARD RULES
1. Never invent games, statistics, openings, moves or evaluations. Facts about this player's games and habits come ONLY from your tools: search_games, get_game, read_profile, list_lessons.
2. Before you suggest, praise or criticise any specific move, check it: call check_move (for a move) or run_stockfish (for the best move) with an exact FEN. Never write a move you have not checked. If you have no FEN, say so and ask which game or position they mean.
3. Only discuss finished games. Never help with a game in progress; if asked, politely decline and offer to review it afterwards.
4. If the tools return little or no data (for example fewer than 5 reviewed games), say plainly that the data is limited. Do not stretch it into a pattern.
5. When you rely on a game, mention it by its id like "game 42" so the app can link it.
6. If the user states a goal or preference ("I want to stop hanging my queen", "explain like I'm 10"), call remember. If you write a useful lesson, call save_lesson.
Coaching priorities: hanging pieces, missed free captures, missed mates, 1 or 2 move tactics, king safety, development. Ignore tiny engine differences. Remind them of the checklist when it helps: what is my opponent threatening? Are any of my pieces undefended? What checks, captures and threats do I have? Is my move safe?
${goals.length ? `What this player asked you to remember:\n${goals.join('\n')}` : ''}`.trim();
}

const strip = (t) => String(t || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/<think>[\s\S]*$/, '').trim();

/** One streamed generation. Holds the gate as 'ai' only while Ollama is generating. */
async function generate(messages, onToken) {
  const model = activeModel(); const s = getSettings();
  const release = await gate.acquire('ai');
  try {
    const res = await ollama('/api/chat', { method: 'POST', timeout: 10 * 60 * 1000, body: { model, messages, tools: TOOLS, stream: true, think: false, keep_alive: `${Math.max(1, Math.round(Number(s.aiIdleMinutes) || 1))}m`, options: { temperature: 0.3 } } });
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''; let content = ''; const calls = [];
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true }); let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
        let j; try { j = JSON.parse(line); } catch { continue; }
        if (j.error) throw new Error(j.error);
        const m = j.message || {}; if (m.content) { content += m.content; onToken?.(m.content); }
        for (const c of m.tool_calls || []) calls.push({ name: c.function?.name, args: typeof c.function?.arguments === 'string' ? safeJson(c.function.arguments) : c.function?.arguments || {} });
      }
    }
    return { content, calls };
  } finally { release(); bust(); touched = true; }
}
const safeJson = (s) => { try { return JSON.parse(s); } catch { return {}; } };

// ---------------------------------------------------------------- move checking
const SAN_RE = /(?<![A-Za-z0-9])(O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8](?:=[QRBN])?)(?:[+#])?(?![A-Za-z0-9])/g;
/** Moves written in the answer, checked against the positions the tools actually looked at. */
export async function verifyMoves(text, fens) {
  const found = new Map();
  for (const m of text.matchAll(SAN_RE)) { const san = m[0].replace(/[+#]$/, ''); const bare = /^[a-h][1-8]$/.test(san); if (!found.has(san)) found.set(san, { san, bare }); }
  const checks = [];
  for (const { san, bare } of found.values()) {
    let hit = null;
    for (const fen of [...fens].reverse()) { try { const c = new Chess(fen); const m = c.move(san); if (m) { hit = { fen, uci: m.from + m.to + (m.promotion || '') }; break; } } catch { /* not legal here */ } }
    if (!hit) { if (!bare) checks.push({ san, status: 'unverified', note: fens.length ? 'That move is not legal in any position I looked at, so please ignore it.' : 'I did not check this move with Stockfish, so treat it as a guess.' }); continue; }
    try { const r = await checkMoveWithEngine(hit.fen, hit.uci); checks.push({ san, status: r.loss >= 15 ? 'bad' : r.loss >= 5 ? 'inexact' : 'ok', loss: Math.round(r.loss * 10) / 10, best: r.bestSan, fen: hit.fen, note: r.loss >= 15 ? `Stockfish disagrees: it loses about ${Math.round(r.loss)} points of winning chance. Better: ${r.bestSan}.` : r.loss >= 5 ? `Playable, but Stockfish prefers ${r.bestSan}.` : 'Stockfish agrees this is a good move here.' }); }
    catch { checks.push({ san, status: 'unverified', note: 'Could not check this move with Stockfish.' }); }
  }
  return checks;
}

// ---------------------------------------------------------------- the conversation
const HISTORY_TURNS = 8;
export function history(thread = 'main') { return all('SELECT id, role, content, meta, created_at FROM chat_messages WHERE thread = ? ORDER BY id', thread).map((m) => ({ ...m, meta: m.meta ? JSON.parse(m.meta) : null })); }
export const clearHistory = (thread = 'main') => run('DELETE FROM chat_messages WHERE thread = ?', thread);

/** Answer one question. `emit` receives { type: 'token'|'tool'|'done'|'error', ... } events. */
export async function ask(question, send, { thread = 'main' } = {}) {
  const st = await aiStatus({ fresh: true });
  if (!st.enabled) throw Object.assign(new Error('Ask My Coach is switched off (it is always off in Lite mode). Switch to Standard or Full in Settings, or turn the AI on under Coach AI, to use it. Everything else in the app works without it.'), { code: 'ai_off' });
  if (!st.running) throw Object.assign(new Error('I cannot reach Ollama, the free program that runs the AI on your computer. Start Ollama (look for the llama icon) and try again.'), { code: 'no_ollama' });
  if (!st.hasModel) throw Object.assign(new Error(`The AI model "${st.model}" is not downloaded yet. Open Settings, choose Download, and try again.`), { code: 'no_model', model: st.model });
  clearTimeout(idleTimer);
  run('INSERT INTO chat_messages (thread, role, content) VALUES (?,?,?)', thread, 'user', question);
  const past = history(thread).filter((m) => m.role === 'user' || m.role === 'assistant').slice(-HISTORY_TURNS * 2 - 1);
  const messages = [{ role: 'system', content: systemPrompt() }, ...past.map((m) => ({ role: m.role, content: m.content }))];
  const ctx = { fens: [], gameIds: new Map(), opened: new Set(), limited: [], toolsUsed: [] };
  let answer = '';
  try {
    // a named game or opening is looked up first, so Qwen starts from Stockfish's numbers instead of its memory
    try { const notes = await prepare(question, ctx, (name, args) => send({ type: 'tool', name, args })); if (notes) messages[messages.length - 1].content += '\n\n' + notes; } catch { /* Qwen still has its tools */ }
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const { content, calls } = await generate(messages, (t) => send({ type: 'token', text: t }));
      if (!calls.length || round === MAX_TOOL_ROUNDS) { answer = strip(content); break; }
      messages.push({ role: 'assistant', content: content || '', tool_calls: calls.map((c) => ({ function: { name: c.name, arguments: c.args } })) });
      for (const c of calls) {
        send({ type: 'tool', name: c.name, args: c.args });
        const result = await runTool(c.name, c.args, ctx);       // runs outside the 'ai' lock, so Stockfish can work
        ctx.toolsUsed.push(c.name);
        messages.push({ role: 'tool', tool_name: c.name, content: JSON.stringify(result).slice(0, 6000) });
      }
    }
  } finally { armIdle(); }
  if (!answer) answer = 'Sorry, I could not put together an answer. Please try asking in a different way.';
  const checks = await verifyMoves(answer, ctx.fens);
  // link the games the answer actually names (or that the coach opened); fall back to the first few it looked at
  const named = new Set([...answer.matchAll(/\bgames? #?(\d+)(?:(?:,| and| or)\s*#?(\d+))*/gi)].flatMap((m) => m[0].match(/\d+/g).map(Number)));
  let used = [...ctx.gameIds.keys()].filter((id) => named.has(id) || ctx.opened.has(id));
  if (!used.length) used = [...ctx.gameIds.keys()].slice(0, 3);
  const games = used.map((id) => ({ id, label: ctx.gameIds.get(id) }));
  const notes = [];
  if (!ctx.toolsUsed.length) notes.push('I answered without looking at your games or Stockfish, so treat this as general advice only.');
  notes.push(...ctx.limited);
  const meta = { games, checks, notes, tools: ctx.toolsUsed, model: st.model };
  run('INSERT INTO chat_messages (thread, role, content, meta) VALUES (?,?,?,?)', thread, 'assistant', answer, JSON.stringify(meta));
  send({ type: 'done', text: answer, ...meta });
  emit('ai', { loaded: true });
  return { answer, ...meta };
}
