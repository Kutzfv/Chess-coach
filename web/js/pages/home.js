// Today: where to start.
import { html, mount, icon, emptyState, fmtDate, plural, toast } from '../ui.js';
import { api } from '../api.js';
import { state } from '../app.js';

export default async function render(view) {
  const [{ games, total }, H] = await Promise.all([api.get('/api/games?limit=6'), api.get('/api/home').catch(() => null)]);
  const hr = new Date().getHours();
  const hello = hr < 5 ? 'Still up' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  if (!total) {
    mount(view, html`<div class="page-head"><div><h1>${hello}, ${state.settings.username || 'friend'}.</h1><div class="sub">Let's get your games in so the coaching can begin.</div></div></div>
      ${emptyState({ art: 'games', title: 'Bring in your games', body: `Chess Coach will import your public Chess.com games for "${state.settings.username}", review each one with Stockfish and learn how you play.`, action: html`<a class="btn primary lg" href="#/games">${icon('sync')}Import my games</a>` })}`);
    return;
  }
  const T = H?.training, F = H?.focus, G = H?.games;
  const steps = [];
  if (G?.unreviewed && G.analyzed < total) steps.push(html`<div class="step"><span class="sn">${icon('eye')}</span><div style="flex:1"><b>${plural(G.unreviewed, 'game')} not reviewed yet</b><span class="muted">New games are reviewed automatically. Older ones wait until you open them, or you can review them all now (it runs quietly in the background).</span></div><button class="btn sm" id="revall">Review all</button></div>`);
  mount(view, html`
    <div class="page-head"><div><h1>${hello}, ${state.settings.username || 'friend'}.</h1>
      <div class="sub">Ten focused minutes beat an hour of random games. Here is where to start.</div></div></div>
    <div class="today-grid">
      <section class="panel today-main">
        <div class="row spread wrap"><h2>Today's practice</h2>${T ? html`<span class="chip brass">${icon('flame')} ${T.streak} ${T.streak === 1 ? 'day' : 'days'}</span>` : ''}</div>
        ${T ? html`<p class="muted" style="margin:0">${T.doneToday ? 'You have done enough to keep your streak today. More practice never hurts.' : T.solvedToday ? `${T.solvedToday} of ${T.goal} puzzles done to keep your streak.` : `Solve ${T.goal} puzzles to keep your streak going.`}${T.due ? ` ${plural(T.due, 'puzzle')} ready to review.` : ''}</p>
        <div class="bartrack big"><i style="width:${Math.min(100, (T.solvedToday / T.goal) * 100)}%"></i></div>
        <div class="row wrap" style="gap:10px"><a class="btn primary lg" href="#/train?theme=mix">${icon('target')} ${T.solvedToday ? 'Keep practising' : `Start the ${T.minutes}-minute session`}</a><a class="btn lg" href="#/train">All drills</a></div>` : ''}
        ${F ? html`<div class="focus well"><div class="muted" style="font-size:13px">Your main thing to work on</div><h3 style="margin:4px 0">${F.title}</h3><p class="muted" style="margin:0 0 10px">${F.detail}</p>
          <div class="row wrap" style="gap:8px">${F.drill ? html`<a class="btn sm" href="#/train?theme=${F.drill}">${icon('puzzle')} Drill this</a>` : ''}${F.evidence.map((e) => html`<a class="evlink" href="#/review/${e.game_id}${e.ply ? '?ply=' + e.ply : ''}">${e.label}</a>`)}</div></div>`
          : html`<div class="focus well"><div class="muted">Review a few more games and the coach will tell you what to work on first.</div></div>`}
        ${H?.goals?.length ? html`<div class="dim" style="font-size:13.5px">${icon('target')} Your goal: ${H.goals.map((g) => g.text).join(' · ')}</div>` : ''}
        ${steps}
      </section>
      <section class="panel"><div class="row spread" style="margin-bottom:14px"><h2>Recent games</h2><a href="#/games" class="muted">All ${total} games ${icon('arrow')}</a></div>
        <div class="stack" style="gap:2px">${games.map((g) => html`<a class="grow" style="grid-template-columns:6px 1fr auto auto;padding-right:12px" href="#/review/${g.id}">
          <span class="stripe ${g.result || 'none'}"></span><span class="who"><b>${g.opponent || g.white + ' vs ' + g.black}</b><span>${g.opening || 'Unknown opening'}</span></span>
          <span class="chip ${g.result || ''}">${g.result ? g.result[0].toUpperCase() + g.result.slice(1) : g.result_code}</span><span class="muted" style="font-size:13px">${fmtDate(g.date)}</span></a>`)}</div></section>
    </div>`);
  document.getElementById('revall')?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try { const r = await api.post('/api/analyze/unreviewed'); toast(r.queued ? `Reviewing ${plural(r.queued, 'game')} in the background. You can keep using the app.` : 'Everything is already queued.', 'ok', 6000); } catch (er) { toast(er.message, 'err'); }
  });
}
