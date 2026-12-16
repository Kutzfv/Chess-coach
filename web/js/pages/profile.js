// "What I know about you": the player profile. Everything here can be confirmed, corrected, hidden or deleted.
import { html, mount, $, $$, icon, toast, modal, confirmDialog, emptyState, plural } from '../ui.js';
import { api } from '../api.js';

const TREND = { improving: ['chip win', 'Improving'], steady: ['chip', 'Steady'], worsening: ['chip loss', 'Needs attention'] };
const levelOf = (c) => (c >= 0.75 ? 'High' : c >= 0.45 ? 'Medium' : 'Low');
const gameLink = (e) => html`<a class="evlink" href="#/review/${e.game_id}${e.ply ? '?ply=' + e.ply : ''}">${e.label || 'Game ' + e.game_id}</a>`;

function meter(c) { return html`<span class="conf" title="How sure the coach is: ${levelOf(c)} (${Math.round(c * 100)}%)"><span class="confbar"><i style="width:${Math.max(6, Math.round(c * 100))}%"></i></span>${levelOf(c)} confidence</span>`; }

function item(it) {
  const t = TREND[it.trend];
  return html`<article class="pitem ${it.status}" data-id="${it.id}">
    <div class="pmain">
      <div class="row wrap" style="gap:8px"><h3>${it.title}</h3>${t ? html`<span class="${t[0]}">${t[1]}</span>` : ''}${it.status === 'confirmed' ? html`<span class="chip brass">${icon('check')} Confirmed</span>` : ''}${it.status === 'edited' ? html`<span class="chip lilac">Edited by you</span>` : ''}</div>
      <p class="muted">${it.detail}</p>
      ${it.user_note ? html`<p class="usernote">${icon('note')} <span>${it.user_note}</span></p>` : ''}
      ${it.data?.drill ? html`<a class="btn sm" href="#/train?drill=${it.data.drill}">${icon('puzzle')} Practice this</a>` : ''}
      ${it.evidence?.length ? html`<details><summary>${plural(it.evidence.length, 'game')} that show this</summary><div class="evlist">${it.evidence.map(gameLink)}</div></details>` : ''}
    </div>
    <div class="pside">${meter(it.confidence)}
      <div class="row" style="gap:4px"><button class="btn sm ghost" data-act="confirm" title="Yes, this is right">${icon('check')}</button><button class="btn sm ghost" data-act="note" title="Add your own note">${icon('note')}</button><button class="btn sm ghost" data-act="hide" title="Hide: this is wrong">${icon('eye')}</button><button class="btn sm ghost" data-act="delete" title="Delete for good">${icon('trash')}</button></div></div>
  </article>`;
}
function section(title, sub, list, emptyMsg) {
  return html`<section class="psec"><div class="psec-head"><h2>${title}</h2>${sub ? html`<span class="dim">${sub}</span>` : ''}</div>${list.length ? html`<div class="stack">${list.map(item)}</div>` : html`<p class="dim empty-line">${emptyMsg}</p>`}</section>`;
}
const MEM = { goal: ['Goals', 'A goal you set, like "stop hanging my queen".'], preference: ['Preferences', 'How you like to be coached.'], note: ['Notes', ''], advice: ['Past advice', 'What the coach told you to practise after each review.'] };

export default async function render(view) {
  const P = await api.get('/api/profile');
  const S = P.sections;
  const shown = Object.values(S).flat().length;
  if (!P.games) {
    mount(view, html`<div class="page-head"><div><h1>Profile</h1><div class="sub">What the coach has learned about how you play.</div></div></div>
      ${emptyState({ art: 'info', title: 'Nothing to learn from yet', body: 'Review a few of your games and the coach starts noticing patterns. After about five reviewed games the first reliable habits show up.', action: html`<a class="btn primary" href="#/games">Open your games</a>` })}
      ${memoryBlock(P)}${dataBlock()}`);
    wire(view); return;
  }
  mount(view, html`
    <div class="page-head"><div><h1>Profile</h1><div class="sub">Built from ${plural(P.games, 'reviewed game')}. Newer games count more. A pattern is only called a habit after it shows up in at least ${P.minHabitGames} different games. Everything here is yours to correct.</div></div>
      <button class="btn" id="rebuild">${icon('retry')} Recalculate</button></div>
    <div class="profile-grid">
      <div class="stack" style="gap:30px">
        ${section('What to work on', 'Recurring mistakes, most frequent first', S.weaknesses, 'No recurring mistake yet. That is a good sign, or there are too few games to tell.')}
        ${S.signals.length ? section('Early signals', 'Too few games to be called habits', S.signals, '') : ''}
        ${section('What you do well', '', S.strengths, 'Strengths appear once there is enough evidence.')}
        ${S.trends.length ? section('Progress', '', S.trends, '') : ''}
        ${S.pieces.length ? section('Pieces', '', S.pieces, '') : ''}
        ${S.openings.length ? section('Openings you play', 'At least 3 games each', S.openings, '') : ''}
        ${S.habits.length ? section('Time, endgames and puzzles', '', S.habits, '') : ''}
        ${P.hidden.length ? html`<section class="psec"><div class="psec-head"><h2>Hidden by you</h2></div><div class="stack">${P.hidden.map((h) => html`<div class="row spread well"><span class="muted">${h.title}</span><button class="btn sm" data-restore="${h.id}">Show again</button></div>`)}</div></section>` : ''}
      </div>
      <aside class="stack" style="gap:22px">${memoryBlock(P)}${dataBlock()}</aside>
    </div>`);
  wire(view);
}

function memoryBlock(P) {
  const by = (k) => P.memory.filter((m) => m.kind === k);
  return html`<section class="panel stack" id="memory"><h2>What the coach remembers</h2>
    ${['goal', 'preference', 'note', 'advice'].map((k) => (by(k).length || k === 'goal') ? html`<div><div class="mem-title">${MEM[k][0]}</div>
      ${by(k).length ? html`<ul class="memlist">${by(k).slice(0, k === 'advice' ? 5 : 20).map((m) => html`<li data-mid="${m.id}"><span>${m.text}</span>${k === 'advice' ? '' : html`<button class="btn sm ghost" data-memdel="${m.id}" title="Forget this">${icon('trash')}</button>`}</li>`)}</ul>` : html`<p class="dim empty-line">${MEM[k][1]}</p>`}</div>` : '')}
    <form id="memform" class="stack" style="gap:8px"><input class="input" id="memtext" placeholder="e.g. Stop hanging my queen" maxlength="300" required aria-label="What should the coach remember?"><div class="row" style="gap:8px"><select class="input" id="memkind" aria-label="Kind"><option value="goal">Goal</option><option value="preference">Preference</option><option value="note">Note</option></select><button class="btn primary" type="submit">Remember this</button></div></form></section>`;
}
function dataBlock() {
  return html`<section class="panel stack"><h2>Your data</h2>
    <p class="muted" style="margin:0;font-size:14px">Stored only on this computer. Nothing is uploaded anywhere.</p>
    <button class="btn" id="backup">${icon('shield')} Make a backup copy</button>
    <a class="btn" href="/api/data/export" download>${icon('download')} Export profile (JSON)</a>
    <a class="btn" href="/api/data/export?pgn=1" download>${icon('download')} Export with all game text</a>
    <hr class="sep"><button class="btn danger" id="wipeprofile">${icon('trash')} Delete what the coach learned</button>
    <button class="btn danger" id="wipeall">${icon('trash')} Delete everything</button></section>`;
}

function wire(view) {
  const reload = () => render(view);
  $('#rebuild', view)?.addEventListener('click', async (e) => { e.currentTarget.disabled = true; await api.post('/api/profile/rebuild'); toast('Profile recalculated.', 'ok'); reload(); });
  $$('.pitem', view).forEach((el) => el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return; const id = el.dataset.id;
    if (b.dataset.act === 'confirm') { await api.patch(`/api/profile/items/${id}`, { status: 'confirmed' }); toast('Marked as right.', 'ok'); reload(); }
    if (b.dataset.act === 'hide') { await api.patch(`/api/profile/items/${id}`, { status: 'dismissed' }); toast('Hidden. You can show it again at the bottom.', 'info'); reload(); }
    if (b.dataset.act === 'delete') { if (await confirmDialog({ title: 'Delete this?', body: 'The coach will not bring it back, even if more games show it.', confirm: 'Delete', danger: true })) { await api.del(`/api/profile/items/${id}`); reload(); } }
    if (b.dataset.act === 'note') {
      const m = modal(html`<h2>Your note</h2><p class="muted">Add your own view. Your note is kept even when the profile is recalculated.</p><textarea class="input" id="nt" rows="3" maxlength="500" autofocus></textarea><div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="svnt">Save</button></div>`);
      $('#svnt', m.el).addEventListener('click', async () => { await api.patch(`/api/profile/items/${id}`, { user_note: $('#nt', m.el).value }); m.close(); reload(); });
    }
  }));
  $$('[data-restore]', view).forEach((b) => b.addEventListener('click', async () => { await api.patch(`/api/profile/items/${b.dataset.restore}`, { status: 'auto' }); reload(); }));
  $('#memform', view)?.addEventListener('submit', async (e) => { e.preventDefault(); try { await api.post('/api/memory', { kind: $('#memkind').value, text: $('#memtext').value }); reload(); } catch (er) { toast(er.message, 'err'); } });
  $$('[data-memdel]', view).forEach((b) => b.addEventListener('click', async () => { await api.del(`/api/memory/${b.dataset.memdel}`); reload(); }));
  $('#backup', view)?.addEventListener('click', async () => { try { const r = await api.post('/api/data/backup'); toast(`Backup saved: ${r.name} (in the backups folder).`, 'ok', 7000); } catch (e) { toast(e.message, 'err'); } });
  $('#wipeprofile', view)?.addEventListener('click', async () => { if (await confirmDialog({ title: 'Delete what the coach learned?', body: 'Your games and reviews stay. The profile, goals, notes and past advice are erased. Reviewing games again rebuilds the profile.', confirm: 'Delete profile', danger: true })) { await api.post('/api/data/wipe-profile'); toast('Profile deleted.', 'ok'); reload(); } });
  $('#wipeall', view)?.addEventListener('click', async () => {
    const m = modal(html`<h2>Delete everything?</h2><p class="muted">This erases every imported game, review, puzzle result and the profile from this computer. It cannot be undone. Type <b>DELETE</b> to confirm.</p><input class="input" id="cf" autofocus autocomplete="off"><div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn danger" id="go">Delete everything</button></div>`);
    $('#go', m.el).addEventListener('click', async () => { try { await api.post('/api/data/wipe-everything', { confirm: $('#cf', m.el).value.trim() }); m.close(); toast('Everything deleted.', 'ok'); location.hash = '#/'; } catch (e) { toast(e.message, 'err'); } });
  });
}
