// Settings.
import { html, mount, $, icon, toast } from '../ui.js';
import { api } from '../api.js';
import { state } from '../app.js';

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
        <div class="row"><button class="btn primary" id="save">Save</button></div>
      </section>
    </div>`);
  $('#save').addEventListener('click', async () => {
    state.settings = await api.post('/api/settings', { username: $('#username').value.trim(), syncOnLaunch: $('#syncOnLaunch').checked });
    toast('Settings saved.', 'ok');
  });
}
