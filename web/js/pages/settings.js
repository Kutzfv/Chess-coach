// Settings.
import { html, mount, $, icon, toast } from '../ui.js';
import { api } from '../api.js';
import { state, refreshStatus } from '../app.js';
import { THEMES, applyTheme } from '../board.js';

export default async function render(view) {
  const s = state.settings;
  const info = await api.get('/api/import/status');
  mount(view, html`
    <div class="page-head"><div><h1>Settings</h1><div class="sub">Everything stays on this computer.</div></div></div>
    <div class="stack" style="max-width:760px">
      <section class="panel stack"><h2>Chess.com</h2>
        <label class="field">Your Chess.com username<input class="input" id="username" value="${s.username}" autocomplete="off" spellcheck="false"></label>
        <p class="dim" style="margin:0">Only your public games are read. Chess Coach never asks for your password.</p>
        <label class="row spread"><span>Sync new games every time the app starts</span><span class="toggle"><input type="checkbox" id="syncOnLaunch" ${s.syncOnLaunch ? 'checked' : ''}><i></i></span></label>
        <div class="well muted" style="font-size:13.5px">${icon('folder')} Games folder: <code>${info.gamesDir}</code><br>Drop any .pgn file in there and it is imported automatically.</div>
        </section>
      <section class="panel stack" id="modesec"><h2>Performance mode</h2><p class="muted" style="margin:0">Pick how hard Chess Coach works. You can change this any time. Stockfish always uses about half your processor cores at low priority, and the AI and Stockfish never run at the same moment.</p><div id="modes" class="stack">Checking your computer…</div></section>
      <section class="panel stack" id="aisec"><h2>Coach AI</h2><div id="aibox">Checking…</div></section>
      <section class="panel stack"><h2>Board</h2>
        <div class="row wrap" style="gap:10px" id="themes">${THEMES.map((t) => html`<button class="theme-swatch ${s.boardTheme === t.id ? 'on' : ''}" data-theme="${t.id}" aria-label="${t.name} board"><i style="background-image:conic-gradient(${t.light} 25%, ${t.dark} 0 50%, ${t.light} 0 75%, ${t.dark} 0)"></i>${t.name}</button>`)}</div>
        <label class="row spread"><span>Animate piece moves</span><span class="toggle"><input type="checkbox" id="pieceAnimation" ${s.pieceAnimation ? 'checked' : ''}><i></i></span></label></section>
      <section class="panel stack"><h2>Reviews and practice</h2>
        <label class="row spread"><span>Review new games automatically after a sync<br><span class="dim" style="font-size:13px">Stockfish works quietly in the background, using about half your CPU cores.</span></span><span class="toggle"><input type="checkbox" id="autoAnalyze" ${s.autoAnalyze ? 'checked' : ''}><i></i></span></label>
        <label class="field">Daily practice goal<select class="input" id="dailyGoalMinutes">${[5, 10, 15, 20].map((m) => html`<option value="${m}" ${s.dailyGoalMinutes === m ? 'selected' : ''}>${m} minutes</option>`)}</select></label></section>
      <section class="panel stack"><h2>Chrome extension</h2>
        <p class="muted" style="margin:0">Adds a "Review this game" button to finished games on Chess.com. It talks only to this app on your computer.</p>
        <ol class="muted" style="margin:0;padding-left:20px;display:grid;gap:6px;font-size:14.5px"><li>In Chrome, open <code>chrome://extensions</code> and switch on <b>Developer mode</b> (top right).</li><li>Press <b>Load unpacked</b> and choose this folder:<br><code>${info.extensionDir}</code></li><li>Open a finished game on Chess.com and look for the gold button at the bottom right.</li></ol>
        <p class="dim" style="margin:0;font-size:13px">The extension has an optional switch (click its icon) to review automatically when your game ends. Chess Coach never helps during a live game: a game is only accepted once Chess.com has saved it as finished.</p></section>
      <div class="row"><button class="btn primary" id="save">Save settings</button></div>
    </div>`);
  const hw = await api.get('/api/hardware').catch(() => null);
  async function drawModes() { if (hw) await modeCards($('#modes'), { hw, current: state.settings.mode, onPick: async (m) => { state.settings = await api.post('/api/settings', { mode: m }); toast(`${hw.modes.find((x) => x.key === m).label} mode on. New reviews use it.`, 'ok'); drawModes(); drawAi(); refreshStatus(); } }); else $('#modes').textContent = 'Could not check your computer.'; }
  async function drawAi() {
    const a = await api.get('/api/ai/status'); const box = $('#aibox');
    if (!a.enabled) { mount(box, html`<p class="muted" style="margin:0">The AI chat is off in Lite mode. Pick Standard or Full above to use it. Everything else works without it.</p>`); return; }
    mount(box, html`<div class="stack">
      <div class="row spread"><span><b>Ollama</b> <span class="muted">(runs the AI on your computer)</span></span><span class="chip ${a.running ? 'win' : 'loss'}">${a.running ? 'Running' : 'Not running'}</span></div>
      <div class="row spread"><span><b>${a.model}</b> <span class="muted">${a.modelSize ? '(about ' + a.modelSize + ')' : ''}</span></span><span class="chip ${a.hasModel ? 'win' : ''}">${a.hasModel ? (a.loaded ? 'Downloaded, awake' : 'Downloaded') : 'Not downloaded'}</span></div>
      ${a.running ? html`<label class="field">Use a different model (optional)<select class="input" id="modelsel"><option value="">Recommended: ${a.model && !state.settings.aiModelOverride ? a.model : modeModel(hw, state.settings.mode) || ''}</option>${a.installed.map((m) => html`<option value="${m.name}" ${state.settings.aiModelOverride === m.name ? 'selected' : ''}>${m.name}</option>`)}</select></label>` : html`<p class="muted" style="margin:0">Install <a href="https://ollama.com/download" target="_blank" rel="noopener">Ollama</a> (free), open it once, then come back.</p>`}
      <div class="row wrap" style="gap:8px">${a.running && !a.hasModel ? html`<a class="btn primary" href="#/coach">${icon('download')} Download the model</a>` : ''}${a.loaded ? html`<button class="btn" id="unloadnow">Unload AI now</button>` : ''}<button class="btn ghost" id="recheckai">Check again</button></div></div>`);
    $('#modelsel')?.addEventListener('change', async (e) => { state.settings = await api.post('/api/settings', { aiModelOverride: e.target.value }); drawAi(); });
    $('#unloadnow')?.addEventListener('click', async () => { await api.post('/api/ai/unload'); toast('AI model unloaded.', 'ok'); drawAi(); refreshStatus(); });
    $('#recheckai')?.addEventListener('click', drawAi);
  }
  drawModes(); drawAi();
  $('#themes').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-theme]'); if (!b) return;
    state.settings = await api.post('/api/settings', { boardTheme: b.dataset.theme }); applyTheme(b.dataset.theme);
    document.querySelectorAll('.theme-swatch').forEach((x) => x.classList.toggle('on', x === b));
  });
  $('#save').addEventListener('click', async () => {
    state.settings = await api.post('/api/settings', { username: $('#username').value.trim(), syncOnLaunch: $('#syncOnLaunch').checked, pieceAnimation: $('#pieceAnimation').checked, autoAnalyze: $('#autoAnalyze').checked, dailyGoalMinutes: Number($('#dailyGoalMinutes').value) });
    toast('Settings saved.', 'ok');
  });
}

export async function modeCards(host, { hw, current, onPick }) {
  const modes = hw.modes;
  mount(host, html`<div class="hwline dim" style="font-size:13.5px">${icon('cpu')} Your computer: ${hw.cores} cores, ${hw.ramGb} GB memory${hw.gpu ? ', ' + hw.gpu : ''}.</div>
    <div class="modecards" role="radiogroup" aria-label="Performance mode">${modes.map((m) => html`<button class="modecard ${current === m.key ? 'on' : ''}" role="radio" aria-checked="${current === m.key}" data-mode="${m.key}">
      <div class="row spread"><b>${m.label}</b>${hw.recommended === m.key ? html`<span class="chip brass">Recommended for you</span>` : ''}${m.key === 'full' && hw.recommended !== 'full' ? html`<span class="chip">Default setting</span>` : ''}</div>
      <span class="muted">${m.blurb}</span><span class="dim" style="font-size:13px">${m.ai ? `AI model: ${m.model} (${m.modelSize} download)` : 'No AI model needed'}</span></button>`)}</div>
    <p class="muted" style="margin:0;font-size:14px">${hw.why}</p>`);
  host.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => onPick(b.dataset.mode)));
}
const modeModel = (hw, m) => hw?.modes.find((x) => x.key === m)?.model;
