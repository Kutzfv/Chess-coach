// Progress: the dashboard. Main number: blunders per game, over time.
import { html, mount, $, $$, icon, emptyState, plural, TC, fmtDate, raw } from '../ui.js';
import { api } from '../api.js';
import { lineChart, barList } from '../charts.js';

const TREND = (cur, prev, lowerIsBetter = true) => {
  if (cur == null || prev == null) return null;
  const d = cur - prev; if (Math.abs(d) < (lowerIsBetter ? 0.25 : 1)) return { word: 'about the same', cls: '' };
  const good = lowerIsBetter ? d < 0 : d > 0; return { word: `${Math.abs(d).toFixed(lowerIsBetter ? 1 : 0)} ${d < 0 ? 'lower' : 'higher'} than before`, cls: good ? 'good' : 'bad' };
};
const f1 = (v) => (v == null ? '–' : v.toFixed(1));

export default async function render(view, { query }) {
  const tc = query.tc || '';
  const D = await api.get(`/api/stats${tc ? '?tc=' + tc : ''}`);
  const filter = D.tcs.length > 1 || tc ? html`<div class="seg" role="group" aria-label="Time control"><button data-tc="" class="${tc ? '' : 'on'}">All</button>${D.tcs.map((t) => html`<button data-tc="${t}" class="${tc === t ? 'on' : ''}">${TC[t] || t}</button>`)}</div>` : '';
  const head = html`<div class="page-head"><div><h1>Progress</h1><div class="sub">How your play is changing. Every number comes from your Stockfish reviews.</div></div>${filter}</div>`;
  if (!D.totals.reviewed) {
    mount(view, html`${head}${emptyState({ art: 'chart', title: D.totals.games ? 'No reviewed games yet' : 'No games yet', body: D.totals.games ? 'Review a few games and your trends show up here. Five or more games make the charts meaningful.' : 'Import your games first, then come back to see how you are improving.', action: html`<a class="btn primary" href="#/games">Open your games</a>` })}`);
    wire(view); return;
  }
  const B = D.blunders, A = D.accuracy, trend = TREND(B.recent, B.previous);
  const hung = D.counts;
  const rtc = tc || mostCommon(D.rating.series.map((r) => r.tc));
  const rs = D.rating.series.filter((r) => r.tc === rtc);
  const lastElo = rs.length ? rs[rs.length - 1] : null;
  const few = D.totals.reviewed < 5;
  mount(view, html`${head}
    <section class="panel hero-stat">
      <div class="hs-num"><div class="muted">Blunders per game, latest ${B.recentGames} ${B.recentGames === 1 ? 'game' : 'games'}</div><div class="big num">${f1(B.recent)}</div>
        ${trend ? html`<div class="trend ${trend.cls}">${trend.cls === 'good' ? icon('check') : trend.cls === 'bad' ? icon('alert') : ''} ${trend.word}</div>` : html`<div class="dim" style="font-size:14px">${few ? 'Review more games to see a trend.' : 'Not enough older games to compare yet.'}</div>`}
        <p class="dim" style="font-size:13px;margin:10px 0 0;max-width:30ch">A blunder is a move that drops your winning chances by 15 points or more. Lower is better.</p></div>
      <div class="hs-chart"><div id="blchart"></div><div class="legend2"><span><i style="background:var(--brass)"></i>5-game average</span></div></div>
    </section>
    ${few ? html`<p class="well muted" style="margin-top:14px">${icon('info')} Based on ${plural(D.totals.reviewed, 'reviewed game')} so far. Numbers settle down after about 10.</p>` : ''}
    <div class="tiles">
      ${tile('Pieces lost per game', f1(hung.hungPerGame), `${hung.hung} in ${plural(hung.games, 'game')}: hung, moved into attack or ignored a threat`)}
      ${tile('Missed checkmates', hung.missedMates, hung.allowedMates ? `and you allowed ${hung.allowedMates} against you` : 'in all reviewed games')}
      ${tile('Free pieces missed', hung.missedCaptures, 'captures that won material')}
      ${tile('Accuracy', A.recent == null ? '–' : A.recent.toFixed(0) + '%', TREND(A.recent, A.previous, false)?.word || `latest ${B.recentGames} games`, TREND(A.recent, A.previous, false)?.cls)}
      ${lastElo ? tile('Rating', lastElo.elo, `${TC[lastElo.tc] || lastElo.tc}, ${fmtDate(lastElo.date)}`) : ''}
    </div>
    <div class="grid two" style="margin-top:22px;align-items:start">
      <section class="panel"><h2>Where your mistakes happen</h2><p class="muted" style="margin:0 0 14px;font-size:14px">Blunders per 100 of your moves, by phase of the game.</p>${raw(barList(D.phases.filter((p) => p.moves).map((p) => ({ label: p.phase[0].toUpperCase() + p.phase.slice(1), value: p.blunderPer100, max: Math.max(...D.phases.map((x) => x.blunderPer100 || 0), 1), sub: `${p.blunders} blunders, ${p.bad} slips in all, over ${p.moves} moves`, color: 'var(--mistake)' })), { fmt: (v) => v.toFixed(1) }))}</section>
      <section class="panel"><h2>Your results</h2>${results(D.results)}</section>
    </div>
    ${rs.length > 3 ? html`<section class="panel" style="margin-top:22px"><h2>Rating: ${TC[rtc] || rtc}</h2><p class="muted" style="margin:0 0 10px;font-size:14px">Your Chess.com rating after each game. Pick a time control at the top to see another.</p><div id="elochart"></div></section>` : ''}
    ${D.time ? html`<section class="panel" style="margin-top:22px"><h2>Time habits</h2><p class="muted" style="margin:0 0 14px;font-size:14px">Share of moves that were mistakes, by how long you thought. From ${plural(D.time.games, 'game')} with clock times. Hard positions take longer, so this shows habits, not blame.</p>
      <div class="grid three">${D.time.buckets.map((b) => html`<div class="well"><div class="muted" style="font-size:13px">${b.label}</div><div class="num" style="font:700 26px var(--font-display)">${b.badPct == null ? '–' : b.badPct.toFixed(0) + '%'}</div><div class="dim" style="font-size:12.5px">${plural(b.moves, 'move')}</div></div>`)}</div>
      ${D.time.trouble.lowBadPct != null ? html`<p style="margin:14px 0 0">With under 10% of your clock left, <b>${D.time.trouble.lowBadPct.toFixed(0)}%</b> of your moves were mistakes, against <b>${D.time.trouble.restBadPct.toFixed(0)}%</b> the rest of the time.</p>` : ''}</section>` : ''}
    <div class="page-head" style="margin:34px 0 14px"><div><h2>Your top ${D.weaknesses.length || ''} things to work on</h2><div class="sub">Based on how often they show up, with recent games counting more.</div></div></div>
    ${D.weaknesses.length ? html`<div class="grid three weak">${D.weaknesses.map((w, n) => html`<article class="panel weakcard"><span class="rank">${n + 1}</span><h3>${w.title}</h3><p class="muted">${w.detail}</p>
      ${w.evidence.length ? html`<div class="evlist">${w.evidence.map((e) => html`<a class="evlink" href="#/review/${e.game_id}${e.ply ? '?ply=' + e.ply : ''}">${e.label}</a>`)}</div>` : ''}
      ${w.drill ? html`<a class="btn primary sm" href="#/train?theme=${w.drill}">${icon('puzzle')} Practise this</a>` : html`<span class="dim" style="font-size:13px">No drill for this one yet. Review it in your games.</span>`}</article>`)}</div>` : html`<p class="well muted">No recurring weakness stands out yet. That is either good news or too few games to tell.</p>`}`);

  lineChart($('#blchart'), { points: B.series.map((s) => ({ x: s.date ? s.date.replace(/\./g, '-').slice(5) : '', y: s.avg5, tip: `${s.opponent ? 'vs ' + s.opponent + ', ' : ''}${s.blunders} blunder${s.blunders === 1 ? '' : 's'} that game` })), yLabel: 'blunders per game (5-game avg)', height: 230, avgLine: B.allTime });
  if (rs.length > 3) lineChart($('#elochart'), { zero: false, points: rs.map((s) => ({ x: s.date.replace(/\./g, '-').slice(2), y: s.elo, tip: `${TC[s.tc] || s.tc}` })), yLabel: 'rating', color: '#6cc4ff', height: 200, fmt: (v) => Math.round(v) });
  wire(view);
}

const mostCommon = (a) => { const m = {}; for (const x of a) m[x] = (m[x] || 0) + 1; return Object.entries(m).sort((x, y) => y[1] - x[1])[0]?.[0]; };
function tile(label, value, sub, cls = '') { return html`<div class="tilestat panel flat"><div class="muted">${label}</div><div class="num tv">${value}</div><div class="dim ${cls}" style="font-size:13px">${sub}</div></div>`; }
function results(R) {
  const row = (r, name) => html`<div class="resrow"><span class="rn">${name || (TC[r.key] || r.key[0].toUpperCase() + r.key.slice(1))}</span><span class="wdl" title="${r.win} won, ${r.draw} drawn, ${r.loss} lost">${r.win ? html`<i class="w" style="flex:${r.win}"></i>` : ''}${r.draw ? html`<i class="d" style="flex:${r.draw}"></i>` : ''}${r.loss ? html`<i class="l" style="flex:${r.loss}"></i>` : ''}</span><span class="dim num">${r.win}-${r.draw}-${r.loss}</span></div>`;
  const grp = (t, list, nm) => list.length ? html`<div class="resgrp"><h4>${t}</h4>${list.map((r) => row(r, nm?.(r)))}</div>` : '';
  return html`<div class="stack" style="gap:16px">${grp('By colour', R.color, (r) => (r.key === 'white' ? 'As White' : 'As Black'))}${grp('By time control', R.tc)}${grp('Openings (2+ games)', R.opening, (r) => r.key)}<div class="dim" style="font-size:12.5px">Won – drawn – lost</div></div>`;
}
function wire(view) { $$('[data-tc]', view).forEach((b) => b.addEventListener('click', () => { location.hash = b.dataset.tc ? `#/progress?tc=${b.dataset.tc}` : '#/progress'; })); }
