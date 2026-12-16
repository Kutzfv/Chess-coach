// Settings.
import { html, mount, $, icon, toast } from '../ui.js';
import { api } from '../api.js';
import { state } from '../app.js';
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
      <section class="panel stack"><h2>Board</h2>
        <div class="row wrap" style="gap:10px" id="themes">${THEMES.map((t) => html`<button class="theme-swatch ${s.boardTheme === t.id ? 'on' : ''}" data-theme="${t.id}" aria-label="${t.name} board"><i style="background-image:conic-gradient(${t.light} 25%, ${t.dark} 0 50%, ${t.light} 0 75%, ${t.dark} 0)"></i>${t.name}</button>`)}</div>
        <label class="row spread"><span>Animate piece moves</span><span class="toggle"><input type="checkbox" id="pieceAnimation" ${s.pieceAnimation ? 'checked' : ''}><i></i></span></label></section>
      <section class="panel stack"><h2>Reviews and practice</h2>
        <label class="row spread"><span>Review new games automatically after a sync<br><span class="dim" style="font-size:13px">Stockfish works quietly in the background, using about half your CPU cores.</span></span><span class="toggle"><input type="checkbox" id="autoAnalyze" ${s.autoAnalyze ? 'checked' : ''}><i></i></span></label>
        <label class="field">Daily practice goal<select class="input" id="dailyGoalMinutes">${[5, 10, 15, 20].map((m) => html`<option value="${m}" ${s.dailyGoalMinutes === m ? 'selected' : ''}>${m} minutes</option>`)}</select></label></section>
      <div class="row"><button class="btn primary" id="save">Save settings</button></div>
    </div>`);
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
