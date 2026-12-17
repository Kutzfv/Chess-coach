// Settings.
import { html, mount, $, icon, toast, confirmDialog } from '../ui.js';
import { api } from '../api.js';
import { state, refreshStatus } from '../app.js';
import { THEMES, UI_THEMES, applyTheme, applyUi } from '../board.js';
import { setBackground } from '../flowfield.js';
import { play } from '../sound.js';

export default async function render(view) {
  const s = state.settings;
  const info = await api.get('/api/import/status');
  mount(view, html`
    <div class="page-head"><div><h1>Settings</h1><div class="sub">Everything stays on this computer.</div></div></div>
    <div class="stack" style="max-width:760px">
      <section class="panel stack" id="accsec"><h2>Accounts</h2>
        <p class="muted" style="margin:0">Every Chess.com username has its own games, reviews, profile and training. Add a friend, or a stronger player you want to study, and switch between them whenever you like.</p>
        <div class="acclist" id="acclist">Loading…</div>
        <form class="row accadd" id="addacc"><input class="input" id="newacc" placeholder="Add a Chess.com username" autocomplete="off" spellcheck="false" maxlength="30" aria-label="Chess.com username to add"><button class="btn primary" id="addbtn" type="submit">${icon('plus')} Add</button></form>
        <div class="errbox" id="accerr" role="alert" hidden></div>
        <p class="dim" style="margin:0;font-size:13px">Only public games are read, and the name is checked with Chess.com. Chess Coach never asks for a password.</p>
      </section>
      <section class="panel stack"><h2>Syncing</h2>
        <label class="row spread"><span>Sync new games every time the app starts</span><span class="toggle"><input type="checkbox" id="syncOnLaunch" ${s.syncOnLaunch ? 'checked' : ''}><i></i></span></label>
        <div class="well muted" style="font-size:13.5px">${icon('folder')} Games folder for <b>${s.username || 'this account'}</b>: <code>${info.gamesDir}</code><br>Drop any .pgn file in there and it is imported automatically.</div>
        </section>
      <section class="panel stack" id="modesec"><h2>Performance mode</h2><p class="muted" style="margin:0">Pick how hard Chess Coach works. You can change this any time. Stockfish always uses about half your processor cores at low priority, and the AI and Stockfish never run at the same moment.</p><div id="modes" class="stack">Checking your computer…</div></section>
      <section class="panel stack" id="aisec"><h2>Coach AI</h2><div id="aibox">Checking…</div></section>
      <section class="panel stack"><h2>App colour</h2>
        <div class="muted" style="font-size:14px">Black &amp; Gold is the standard. The others borrow a board's colours, always on a dark background.</div>
        <div class="row wrap" style="gap:10px" id="uithemes">${UI_THEMES.map((t) => html`<button class="theme-swatch ${(s.uiTheme || 'gold') === t.id ? 'on' : ''}" data-ui="${t.id}" aria-label="${t.name} app colour"><i style="background:linear-gradient(135deg, ${t.bg} 55%, ${t.accent} 55%)"></i>${t.name}</button>`)}</div>
        <label class="row spread"><span>Moving background<br><span class="dim" style="font-size:13px">Streams of wind in the app colour. They part around your cursor and scatter when you click empty space. Turn it off if your computer feels slow.</span></span><span class="toggle"><input type="checkbox" id="backgroundOn" ${s.backgroundOn !== false ? 'checked' : ''}><i></i></span></label></section>
      <section class="panel stack"><h2>Board</h2>
        <div class="row wrap" style="gap:10px" id="themes">${THEMES.map((t) => html`<button class="theme-swatch ${s.boardTheme === t.id ? 'on' : ''}" data-theme="${t.id}" aria-label="${t.name} board"><i style="background-image:conic-gradient(${t.light} 25%, ${t.dark} 0 50%, ${t.light} 0 75%, ${t.dark} 0)"></i>${t.name}</button>`)}</div>
        <label class="row spread"><span>Animate piece moves</span><span class="toggle"><input type="checkbox" id="pieceAnimation" ${s.pieceAnimation ? 'checked' : ''}><i></i></span></label>
        <label class="row spread"><span>Chess sounds (moves, captures, checks, checkmate, puzzle answers)<br><span class="dim" style="font-size:13px">Made inside the app. To use your own sounds, put files named move, capture, castle, promote, check, checkmate, correct, wrong or solved (.mp3 or .wav) in <code>${info.soundsDir}</code> and reload.</span></span><span class="toggle"><input type="checkbox" id="soundOn" ${s.soundOn ? 'checked' : ''}><i></i></span></label>
        <div class="row"><button class="btn sm" id="soundtest">Play a test</button></div></section>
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
  async function drawAccounts() {
    const { accounts } = await api.get('/api/accounts');
    const many = accounts.length > 1;
    mount($('#acclist'), html`${accounts.map((a) => html`<div class="accrow ${a.active ? 'on' : ''}">
      <span class="acc-av" aria-hidden="true">${a.username.slice(0, 1).toUpperCase() || '?'}</span>
      <span class="acc-name"><b>${a.username || 'No name yet'}</b><span class="dim">${a.games} game${a.games === 1 ? '' : 's'}, ${a.reviewed} reviewed</span></span>
      ${a.active ? html`<span class="chip win">${icon('check')} Open now</span>` : html`<button class="btn sm" data-switch="${a.id}">Switch to this</button>`}
      ${many && !a.active ? html`<button class="btn ghost sm" data-remove="${a.id}" data-name="${a.username}" aria-label="Remove ${a.username}" title="Remove this account and its data">${icon('trash')}</button>` : ''}
    </div>`)}`);
  }
  const accErr = (msg) => { const e = $('#accerr'); e.hidden = !msg; if (msg) mount(e, html`${icon('alert')}<div>${msg}</div>`); };
  drawAccounts().catch((e) => { $('#acclist').textContent = e.message; });
  $('#acclist').addEventListener('click', async (e) => {
    const sw = e.target.closest('[data-switch]'); const rm = e.target.closest('[data-remove]');
    accErr('');
    try {
      if (sw) { sw.disabled = true; await api.post('/api/accounts/' + sw.dataset.switch + '/switch'); location.hash = '#/'; location.reload(); }
      if (rm && await confirmDialog({ title: `Delete ${rm.dataset.name}'s account?`, body: `This permanently deletes every game, review, note and training record saved for ${rm.dataset.name} in Chess Coach. It cannot be undone. Nothing on Chess.com is touched, and you can add the name again later.`, confirm: 'Delete account', danger: true })) {
        await api.del('/api/accounts/' + rm.dataset.remove, { confirm: true }); toast('Account deleted.', 'ok'); drawAccounts();
      }
    } catch (err) { accErr(err.message); drawAccounts(); }
  });
  $('#addacc').addEventListener('submit', async (e) => {
    e.preventDefault(); accErr(''); const name = $('#newacc').value.trim(); if (!name) return;
    const btn = $('#addbtn'); btn.disabled = true;
    try {
      const r = await api.post('/api/accounts', { name });
      sessionStorage.setItem('cc:firstSync', r.account.username);   // after the page reloads, fetch this player's games
      location.hash = '#/games'; location.reload();
    } catch (err) { accErr(err.message); btn.disabled = false; }
  });
  $('#backgroundOn').addEventListener('change', async (e) => {   // applies at once, no Save needed
    setBackground(e.target.checked);
    state.settings = await api.post('/api/settings', { backgroundOn: e.target.checked });
  });
  $('#uithemes').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ui]'); if (!b) return;
    applyUi(b.dataset.ui);   // show it straight away
    state.settings = await api.post('/api/settings', { uiTheme: b.dataset.ui });
    document.querySelectorAll('#uithemes .theme-swatch').forEach((x) => x.classList.toggle('on', x === b));
  });
  $('#themes').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-theme]'); if (!b) return;
    state.settings = await api.post('/api/settings', { boardTheme: b.dataset.theme }); applyTheme(b.dataset.theme);
    document.querySelectorAll('.theme-swatch').forEach((x) => x.classList.toggle('on', x === b));
  });
  $('#soundtest').addEventListener('click', () => ['move', 'capture', 'castle', 'check', 'checkmate', 'wrong', 'solved'].forEach((k, i) => setTimeout(() => play(k, true), i * 800)));
  $('#save').addEventListener('click', async () => {
    state.settings = await api.post('/api/settings', { syncOnLaunch: $('#syncOnLaunch').checked, pieceAnimation: $('#pieceAnimation').checked, soundOn: $('#soundOn').checked, autoAnalyze: $('#autoAnalyze').checked, dailyGoalMinutes: Number($('#dailyGoalMinutes').value) });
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
