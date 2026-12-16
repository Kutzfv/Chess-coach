// Today: where to start.
import { html, mount, icon, emptyState, fmtDate, plural, TERMINATION } from '../ui.js';
import { api } from '../api.js';
import { state } from '../app.js';

export default async function render(view) {
  const [{ games, total }, facets, home] = await Promise.all([api.get('/api/games?limit=6'), api.get('/api/library/facets'), api.get('/api/home').catch(() => null)]);
  const hr = new Date().getHours();
  const hello = hr < 5 ? 'Still up' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  mount(view, html`
    <div class="page-head"><div><h1>${hello}, ${state.settings.username || 'friend'}.</h1>
      <div class="sub">${total ? 'Ten focused minutes beat an hour of random games. Here is where to start.' : 'Let\'s get your games in so the coaching can begin.'}</div></div></div>
    ${!total ? emptyState({ art: 'games', title: 'Bring in your games', body: `Chess Coach will import your public Chess.com games for "${state.settings.username}", review each one with Stockfish and learn how you play.`, action: html`<a class="btn primary lg" href="#/games">${icon('sync')}Import my games</a>` }) : html`
    <div class="grid two" id="homegrid">
      <section class="panel"><div class="row spread" style="margin-bottom:14px"><h2>Recent games</h2><a href="#/games" class="muted">All ${total} games ${icon('arrow')}</a></div>
        <div class="stack" style="gap:2px">${games.map((g) => html`<a class="grow" style="grid-template-columns:6px 1fr auto auto;padding-right:12px" href="#/review/${g.id}">
          <span class="stripe ${g.result || 'none'}"></span><span class="who"><b>${g.opponent || g.white + ' vs ' + g.black}</b><span>${g.opening || 'Unknown opening'}</span></span>
          <span class="chip ${g.result || ''}">${g.result ? g.result[0].toUpperCase() + g.result.slice(1) : g.result_code}</span><span class="muted" style="font-size:13px">${fmtDate(g.date)}</span></a>`)}</div></section>
      <section class="panel stack" id="today"><h2>Today</h2><p class="muted">${facets.analyzed} of ${total} games reviewed.</p></section>
    </div>`}`);
}
