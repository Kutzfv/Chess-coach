// First launch: username, then a hardware check and a mode choice.
import { html, mount, $, icon, toast } from '../ui.js';
import { api } from '../api.js';
import { state, go } from '../app.js';
import { modeCards } from './settings.js';

export default async function render(view) {
  let mode = state.settings.mode;
  mount(view, html`
    <div style="max-width:720px;margin:5vh auto 0" class="stack">
      <h1>Welcome. Let's find your games.</h1>
      <p class="muted">Chess Coach reviews your finished games with Stockfish, remembers how you play, and turns your mistakes into training. Everything stays on this computer. It never asks for your Chess.com password.</p>
      <label class="field">Your Chess.com username<input class="input" id="u" value="${state.settings.username}" autocomplete="off" spellcheck="false"></label>
      <section class="panel stack"><h2>How hard should it work?</h2><div id="modes">Checking your computer…</div></section>
      <div class="row"><button class="btn primary lg" id="go">Import my games ${icon('arrow')}</button></div>
    </div>`);
  const hw = await api.get('/api/hardware').catch(() => null);
  if (hw) { if (!state.settings.modeChosen) mode = hw.recommended; const draw = () => modeCards($('#modes'), { hw, current: mode, onPick: (m) => { mode = m; draw(); } }); draw(); }
  else $('#modes').textContent = 'Could not check your computer. Full mode is selected; you can change it in Settings.';
  $('#go').addEventListener('click', async () => {
    state.settings = await api.post('/api/settings', { username: $('#u').value.trim(), onboarded: true, mode });
    go('#/games');
    api.post('/api/import/chesscom').then((r) => toast(`Added ${r.added} games.`, 'ok')).catch((e) => toast(e.message, 'err', 7000));
  });
}
