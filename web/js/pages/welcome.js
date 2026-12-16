// First launch.
import { html, mount, $, icon, toast } from '../ui.js';
import { api } from '../api.js';
import { state, go } from '../app.js';

export default async function render(view) {
  mount(view, html`
    <div style="max-width:620px;margin:6vh auto 0" class="stack">
      <h1>Welcome. Let's find your games.</h1>
      <p class="muted">Chess Coach reviews your finished games with Stockfish, remembers how you play, and turns your mistakes into training. Everything stays on this computer.</p>
      <label class="field">Your Chess.com username<input class="input" id="u" value="${state.settings.username}" autocomplete="off" spellcheck="false"></label>
      <div class="row"><button class="btn primary lg" id="go">Import my games ${icon('arrow')}</button></div>
    </div>`);
  $('#go').addEventListener('click', async () => {
    state.settings = await api.post('/api/settings', { username: $('#u').value.trim(), onboarded: true });
    go('#/games');
    api.post('/api/import/chesscom').then((r) => toast(`Added ${r.added} games.`, 'ok')).catch((e) => toast(e.message, 'err', 7000));
  });
}
