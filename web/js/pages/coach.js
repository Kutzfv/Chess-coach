// Ask My Coach: a chat with the free local AI. It reads your games through tools and Stockfish checks every move it mentions.
import { html, mount, $, $$, icon, esc, raw, toast, confirmDialog, plural } from '../ui.js';
import { api } from '../api.js';
import { state, refreshStatus } from '../app.js';

const TOOL_TEXT = { search_games: 'Looked through your games', get_game: 'Opened a game review', read_profile: 'Read your profile', list_lessons: 'Checked saved lessons', run_stockfish: 'Asked Stockfish', check_move: 'Checked a move with Stockfish', remember: 'Saved a note to remember', save_lesson: 'Saved a lesson' };
const STARTERS = ['What am I doing wrong most often?', 'Look at my most recent loss. What went wrong?', 'What should I practise today?', 'How have I improved lately?'];
const gb = (n) => (n ? (n / 1e9).toFixed(1) + ' GB' : '');

/** Small, safe formatter: paragraphs, bullets, **bold**. */
function fmt(text) {
  const lines = String(text || '').split(/\n/); const out = []; let list = null;
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\bgame (\d+)\b/gi, (m, n) => `<a href="#/review/${n}">game ${n}</a>`);
  for (const l of lines) {
    const b = /^\s*(?:[-*•]|\d+[.)])\s+(.*)/.exec(l);
    if (b) { (list ||= []).push(`<li>${inline(b[1])}</li>`); continue; }
    if (list) { out.push(`<ul>${list.join('')}</ul>`); list = null; }
    if (l.trim()) out.push(`<p>${inline(l)}</p>`);
  }
  if (list) out.push(`<ul>${list.join('')}</ul>`);
  return raw(out.join(''));
}

const hero = (compact) => html`<div class="coach-hero${compact ? ' compact' : ''}">${compact ? '' : html`<span class="coach-av" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 21h12v-2.200H6zM7.200 17.500h9.600L15.800 9H18V5.500h-2.200V7.500h-1.800V5.500h-2V7.500H10.200V5.500H8V7.500H6V9h2.200z"/></svg></span>`}<h1>Ask my coach</h1><p class="sub">A free AI that runs on this computer. It reads your reviewed games and asks Stockfish, and it should never guess.</p></div>`;

export default async function render(view) {
  const ai = (await api.get('/api/status')).ai;
  const head = hero(false);
  if (!ai.enabled) {
    const lite = ai.mode === 'lite';
    mount(view, html`<div class="coach-page center-all">${head}<div class="panel stack coach-card"><h2>${lite ? 'Ask my coach is off in Lite mode' : 'Ask my coach is switched off'}</h2><p class="muted">${lite ? 'Lite mode keeps your PC fast by leaving the AI out. Game reviews, the profile, training and the dashboard all work fully without it. If your computer can handle it, Standard mode adds a small AI model (about 1.4 GB) so you can ask questions in plain English.' : 'The AI helper is turned off in your settings. Game reviews, the profile, training and the dashboard all work fully without it. Turn it on under Coach AI in Settings to ask questions in plain English.'}</p><div class="row"><a class="btn primary" href="#/settings">${lite ? 'Choose a mode in Settings' : 'Open Settings'}</a></div></div></div>`);
    return;
  }
  if (!ai.running) {
    mount(view, html`<div class="coach-page center-all">${head}<div class="panel stack coach-card"><h2>The AI helper is not running</h2><p class="muted">Chess Coach uses <b>Ollama</b>, a free program that runs the AI on your own computer. Nothing is sent to the internet.</p>
      <ol class="muted steps-list"><li>Install Ollama from <a href="https://ollama.com/download" target="_blank" rel="noopener">ollama.com/download</a> (free).</li><li>Open it once. Look for the llama icon near your clock.</li><li>Come back here and press the button.</li></ol>
      <div class="row"><button class="btn primary" id="recheck">${icon('retry')} Check again</button></div></div></div>`);
    $('#recheck').addEventListener('click', () => render(view)); return;
  }
  if (!ai.hasModel) return downloadView(view, head, ai);
  return chatView(view, head, ai);
}

function downloadView(view, head, ai) {
  const pulling = ai.pull && !ai.pull.done;
  mount(view, html`<div class="coach-page center-all">${head}<div class="panel stack coach-card"><h2>One download first</h2>
    <p class="muted">The AI model <b>${ai.model}</b> is not on your computer yet. It is a one-time download of about <b>${ai.modelSize || 'a few GB'}</b>. It is free, and it is stored on your computer only.</p>
    ${ai.pull?.error ? html`<div class="errbox" role="alert">${icon('alert')}<div><b>The download stopped</b>${ai.pull.error}</div></div>` : ''}
    <div id="pullbox">${pulling ? progress(ai.pull) : html`<div class="row"><button class="btn primary" id="dl">${icon('download')} Download ${ai.modelSize || 'model'}</button><a class="btn ghost" href="#/settings">Pick another model</a></div>`}</div></div></div>`);
  const onAi = (e) => { const p = e.detail.pull; if (!p) return; if (p.done && !p.error) { window.removeEventListener('cc:ai', onAi); toast('Model downloaded.', 'ok'); render(view); } else if (p.error) { window.removeEventListener('cc:ai', onAi); render(view); } else mount($('#pullbox'), progress(p)); };
  window.addEventListener('cc:ai', onAi);
  $('#dl')?.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: `Download ${ai.model}?`, body: `This downloads about ${ai.modelSize || 'a few GB'} from the internet, one time. It may take several minutes.`, confirm: 'Download' }))) return;
    try { await api.post('/api/ai/pull', { model: ai.model, confirm: true }); mount($('#pullbox'), progress({ status: 'starting' })); } catch (e) { toast(e.message, 'err'); }
  });
  return { unmount: () => window.removeEventListener('cc:ai', onAi) };
}
const progress = (p) => { const pc = p.total ? Math.round((p.completed / p.total) * 100) : 0; return html`<div class="stack" style="gap:8px"><div class="bartrack big"><i style="width:${pc}%"></i></div><span class="muted">${p.status || 'Working'}${p.total ? ` · ${pc}% (${gb(p.completed)} of ${gb(p.total)})` : ''}</span></div>`; };

async function chatView(view, head, ai) {
  const { messages } = await api.get('/api/coach/history');
  mount(view, html`<div class="coach-page">${hero(true)}
    <div class="chat">
      <div class="chat-log" id="log" role="log" aria-live="polite"></div>
      <form class="chat-form" id="form"><textarea class="input" id="q" rows="1" maxlength="2000" placeholder="Ask about your games, your habits, or a position…" aria-label="Your question"></textarea><button class="btn primary" id="send" type="submit">${icon('arrow')} Ask</button></form>
      <div class="chat-foot"><span>Model: ${ai.model}. ${ai.loaded ? 'Awake now. It goes to sleep after a quiet minute.' : 'Asleep. The first answer takes a little longer.'}</span><span class="row" style="gap:6px"><button class="btn ghost sm" id="unload">Unload AI now</button><button class="btn ghost sm" id="clear">Clear chat</button></span></div>
    </div></div>`);
  const log = $('#log'); let busy = false; let ctl = null;
  const bubble = (m) => html`<div class="msg ${m.role}"><div class="who">${m.role === 'user' ? 'You' : 'Coach'}</div><div class="body">${fmt(m.content)}</div>${m.meta ? extras(m.meta) : ''}</div>`;
  const draw = () => {
    mount(log, messages.length ? html`${messages.map(bubble)}` : html`<div class="chat-empty"><div class="art">${icon('coach')}</div><h3>Ask me anything about your chess</h3><p class="muted">I look at your reviewed games and Stockfish before I answer. If there is not enough data I will say so.</p><div class="chips">${STARTERS.map((s) => html`<button class="chip" data-starter="${s}">${s}</button>`)}</div></div>`);
    log.scrollTop = messages.length ? log.scrollHeight : 0;   // an empty chat shows its intro from the top
  };
  draw();
  async function send(text) {
    if (busy || !text.trim()) return; busy = true; $('#send').disabled = true;
    messages.push({ role: 'user', content: text }); draw();
    const el = document.createElement('div'); el.className = 'msg assistant live'; el.innerHTML = '<div class="who">Coach</div><div class="steps"></div><div class="body"><span class="thinking"><i></i><i></i><i></i></span></div>'; log.append(el); log.scrollTop = log.scrollHeight;
    let acc = ''; ctl = new AbortController();
    try {
      const res = await fetch('/api/coach/chat', { method: 'POST', signal: ctl.signal, headers: { 'X-ChessCoach': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ message: text }) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'The coach could not answer.');
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { done, value } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue; const ev = JSON.parse(line);
          if (ev.type === 'token') { acc += ev.text; el.querySelector('.body').innerHTML = fmt(acc.replace(/<think>[\s\S]*?(<\/think>|$)/g, '')).toString(); }
          else if (ev.type === 'tool') { acc = ''; el.querySelector('.steps').insertAdjacentHTML('beforeend', `<span class="chip lilac">${esc(TOOL_TEXT[ev.name] || ev.name)}</span>`); el.querySelector('.body').innerHTML = '<span class="thinking"><i></i><i></i><i></i></span>'; }
          else if (ev.type === 'error') throw Object.assign(new Error(ev.message), { code: ev.code });
          else if (ev.type === 'done') { messages.push({ role: 'assistant', content: ev.text, meta: { games: ev.games, checks: ev.checks, notes: ev.notes, tools: ev.tools } }); }
          log.scrollTop = log.scrollHeight;
        }
      }
    } catch (e) {
      if (e.name !== 'AbortError') { el.remove(); messages.push({ role: 'assistant', content: e.message, meta: { notes: [] } }); if (e.code === 'no_model' || e.code === 'no_ollama') { toast(e.message, 'err', 6000); render(view); return; } }
    }
    busy = false; ctl = null; $('#send').disabled = false; draw(); refreshStatus();
  }
  $('#form').addEventListener('submit', (e) => { e.preventDefault(); const q = $('#q'); const t = q.value; q.value = ''; q.style.height = ''; send(t); });
  $('#q').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#form').requestSubmit(); } });
  $('#q').addEventListener('input', (e) => { e.target.style.height = 'auto'; e.target.style.height = Math.min(160, e.target.scrollHeight) + 'px'; });
  log.addEventListener('click', (e) => { const s = e.target.closest('[data-starter]'); if (s) send(s.dataset.starter); });
  $('#unload').addEventListener('click', async () => { await api.post('/api/ai/unload'); toast('AI model unloaded.', 'ok'); refreshStatus(); });
  $('#clear').addEventListener('click', async () => { if (await confirmDialog({ title: 'Clear this chat?', body: 'The conversation is deleted. Your goals, lessons and profile stay.', confirm: 'Clear chat' })) { await api.del('/api/coach/history'); messages.length = 0; draw(); } });
  $('#q').focus();
  return { unmount: () => ctl?.abort() };
}

function extras(m) {
  const checks = (m.checks || []).filter((c) => c.status !== 'ok' || true);
  const ICON = { ok: 'check', inexact: 'info', bad: 'alert', unverified: 'alert' };
  return html`${checks.length ? html`<div class="checks" aria-label="Move checks by Stockfish">${checks.map((c) => html`<div class="check ${c.status}">${icon(ICON[c.status])}<span><b>${c.san}</b> ${c.note}</span></div>`)}</div>` : ''}
    ${m.notes?.length ? html`<div class="notes">${icon('info')}<span>${m.notes.join(' ')}</span></div>` : ''}
    ${m.games?.length ? html`<div class="evlist"><span class="dim" style="font-size:12.5px;align-self:center">Games used:</span>${m.games.map((g) => html`<a class="evlink" href="#/review/${g.id}">game ${g.id} ${g.label}</a>`)}</div>` : ''}`;
}
