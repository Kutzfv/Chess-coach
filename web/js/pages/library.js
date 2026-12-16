// Games library: search, filter, sort, favourites, tags & notes, import.
import { html, mount, $, $$, icon, toast, modal, emptyState, errorBox, fmtDate, plural, TERMINATION, TC, debounce, esc } from '../ui.js';
import { api } from '../api.js';
import { openGameDetails } from '../game-details.js';
import { state, refreshStatus } from '../app.js';

const DEFAULTS = { q: '', result: '', color: '', tc: '', favorite: '', from: '', to: '', opening: '', ratingMin: '', ratingMax: '', oppMin: '', oppMax: '', accMin: '', accMax: '', tag: '', termination: '', analyzed: '', sort: 'date', dir: 'desc' };
const saved = () => { try { return { ...DEFAULTS, ...JSON.parse(sessionStorage.getItem('cc-filters') || '{}') }; } catch { return { ...DEFAULTS }; } };

export default async function render(view) {
  let f = saved();
  let showMore = false, facets = null, data = null, limit = 50, syncing = false;

  const chipset = (key, opts) => html`<div class="row wrap" style="gap:6px">${opts.map(([v, label]) => {
    const on = f[key].split(',').filter(Boolean).includes(v);
    return html`<button class="chip ${on ? 'on' : ''}" data-chip="${key}" data-v="${v}" aria-pressed="${on}">${label}</button>`;
  })}</div>`;

  const sortBtn = (key, label) => html`<button data-sort="${key}" class="${f.sort === key ? 'sorted' : ''}" title="Sort by ${label}">${label}${f.sort === key ? icon(f.dir === 'asc' ? 'up' : 'down') : ''}</button>`;

  function rowHtml(g) {
    const res = g.result;
    return html`<a class="grow" href="#/review/${g.id}" data-id="${g.id}">
      <span class="stripe ${res || 'none'}"></span>
      <span class="side-dot ${g.my_color || 'none'}" title="${g.my_color ? 'You played ' + g.my_color : 'Side unknown'}"></span>
      <span class="who"><b>${g.opponent || `${g.white} vs ${g.black}`}</b><span class="num">${g.my_elo ? g.my_elo : '?'} vs ${g.opp_elo ?? '?'}${g.tags.length ? ' · ' : ''}${g.tags.slice(0, 2).map((t) => '#' + t).join(' ')}</span></span>
      <span class="op"><b>${g.opening || 'Unknown opening'}</b><span>${g.eco || ''}${g.notes ? ' · has notes' : ''}</span></span>
      <span>${res ? html`<span class="chip ${res}">${res === 'win' ? 'Win' : res === 'loss' ? 'Loss' : 'Draw'}</span>` : html`<span class="chip">${g.result_code}</span>`}<div class="dim" style="font-size:12px;margin-top:3px">${TERMINATION[g.termination] || ''}</div></span>
      <span><span class="chip">${TC[g.tc_class] || '–'}</span></span>
      <span class="acc">${g.analyzed && g.accuracy != null ? html`${g.accuracy.toFixed(0)}<small>%</small>` : html`<span class="dim" style="font-weight:500;font-size:13px;white-space:nowrap">Not yet</span>`}</span>
      <span class="acc ${g.blunders ? 'qc-blunder' : ''}">${g.analyzed ? g.blunders ?? 0 : html`<span class="dim">–</span>`}</span>
      <span class="muted num" style="font-size:13.5px">${fmtDate(g.date)}</span>
      <span class="row" style="gap:0"><button class="star ${g.favorite ? 'on' : ''}" data-fav="${g.id}" aria-label="${g.favorite ? 'Remove from favorites' : 'Add to favorites'}" title="Favorite">${icon('star')}</button></span>
    </a>`;
  }

  function draw() {
    const active = JSON.stringify({ ...f, sort: 0, dir: 0 }) !== JSON.stringify({ ...DEFAULTS, sort: 0, dir: 0 });
    const t = facets?.total ?? 0;
    mount(view, html`
      <div class="page-head">
        <div><h1>Games</h1><div class="sub">${t ? html`${plural(t, 'game')} saved on this computer · ${facets.analyzed} reviewed` : 'Everything you play, ready to be reviewed.'}</div></div>
        <div class="page-actions">
          <button class="btn" id="add">${icon('plus')}Add games</button>
          <button class="btn primary" id="sync" ${syncing ? 'disabled' : ''}>${icon('sync', syncing ? 'spin' : '')}<span id="synclabel">${syncing ? 'Syncing…' : 'Sync Chess.com'}</span></button>
        </div>
      </div>
      <div class="filterbar">
        <div class="filter-row">
          <div class="search">${icon('search')}<input class="input" id="q" type="search" placeholder="Search opponent, opening or notes" value="${f.q}" aria-label="Search games"></div>
          ${chipset('result', [['win', 'Wins'], ['loss', 'Losses'], ['draw', 'Draws']])}
          ${chipset('color', [['white', 'White'], ['black', 'Black']])}
          ${chipset('tc', [['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapid'], ['daily', 'Daily']])}
          <button class="chip ${f.favorite ? 'on' : ''}" data-toggle="favorite">${icon('star')} Favorites</button>
          <button class="chip ${showMore ? 'on' : ''}" id="more">More filters</button>
          ${active ? html`<button class="btn ghost sm" id="clear">${icon('x')}Clear</button>` : ''}
        </div>
        ${showMore ? html`<div class="more-filters">
          <label class="field">From<input class="input" type="date" data-f="from" value="${f.from}"></label>
          <label class="field">To<input class="input" type="date" data-f="to" value="${f.to}"></label>
          <label class="field">Opening<select class="input" data-f="opening"><option value="">Any opening</option>${(facets?.openings || []).map((o) => html`<option value="${o.opening}" ${f.opening === o.opening ? 'selected' : ''}>${o.opening} (${o.n})</option>`)}</select></label>
          <label class="field">My rating<span class="range"><input class="input" type="number" placeholder="min" data-f="ratingMin" value="${f.ratingMin}">–<input class="input" type="number" placeholder="max" data-f="ratingMax" value="${f.ratingMax}"></span></label>
          <label class="field">Opponent rating<span class="range"><input class="input" type="number" placeholder="min" data-f="oppMin" value="${f.oppMin}">–<input class="input" type="number" placeholder="max" data-f="oppMax" value="${f.oppMax}"></span></label>
          <label class="field">Accuracy %<span class="range"><input class="input" type="number" placeholder="min" data-f="accMin" value="${f.accMin}">–<input class="input" type="number" placeholder="max" data-f="accMax" value="${f.accMax}"></span></label>
          <label class="field">How it ended<select class="input" data-f="termination"><option value="">Any</option>${Object.entries(TERMINATION).map(([k, v]) => html`<option value="${k}" ${f.termination === k ? 'selected' : ''}>${v}</option>`)}</select></label>
          <label class="field">Tag<select class="input" data-f="tag"><option value="">Any tag</option>${(facets?.tags || []).map((o) => html`<option ${f.tag === o.tag ? 'selected' : ''} value="${o.tag}">#${o.tag} (${o.n})</option>`)}</select></label>
          <label class="field">Review status<select class="input" data-f="analyzed"><option value="">All</option><option value="1" ${f.analyzed === '1' ? 'selected' : ''}>Reviewed</option><option value="0" ${f.analyzed === '0' ? 'selected' : ''}>Not reviewed yet</option></select></label>
        </div>` : ''}
      </div>
      <div id="list">${listHtml()}</div>`);
  }

  function listHtml() {
    if (!data) return html`<div class="stack">${[1, 2, 3, 4, 5].map(() => html`<div class="skeleton" style="height:64px"></div>`)}</div>`;
    if (data.error) return errorBox('Could not load your games', data.error);
    if (!data.games.length) {
      return facets?.total
        ? emptyState({ art: 'search', title: 'No games match these filters', body: 'Try removing a filter or searching for something else.', action: html`<button class="btn" id="clear2">Clear filters</button>` })
        : emptyState({ art: 'games', title: 'No games yet', body: `Sync your Chess.com games for "${state.settings.username}", or paste a PGN. You can also drop .pgn files here, or copy them into the games folder.`, action: html`<div class="row"><button class="btn primary" id="sync2">${icon('sync')}Sync Chess.com</button><button class="btn" id="add2">${icon('plus')}Paste a game</button></div>` });
    }
    return html`<div class="gtable">
      <div class="ghead"><span></span><span>${sortBtn('color', 'Side')}</span><span>${sortBtn('opponent', 'Opponent')}</span><span>${sortBtn('opening', 'Opening')}</span><span>${sortBtn('result', 'Result')}</span><span>${sortBtn('time', 'Time')}</span><span>${sortBtn('accuracy', 'Accuracy')}</span><span>${sortBtn('blunders', 'Blunders')}</span><span>${sortBtn('date', 'Date')}</span><span></span></div>
      ${data.games.map(rowHtml)}
    </div>
    ${data.total > data.games.length ? html`<div class="row" style="justify-content:center;margin-top:22px"><button class="btn" id="loadmore">Show more (${data.total - data.games.length} left)</button></div>` : ''}`;
  }

  async function load(keepScroll = true) {
    sessionStorage.setItem('cc-filters', JSON.stringify(f));
    try {
      const [d, fc] = await Promise.all([api.get('/api/games' + api.qs({ ...f, limit })), api.get('/api/library/facets')]);
      data = d; facets = fc;
    } catch (e) { data = { error: e.message }; }
    const y = window.scrollY; const keepFocus = document.activeElement?.id;
    draw(); if (keepScroll) window.scrollTo(0, y);
    if (keepFocus === 'q') { const q = $('#q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  }

  function addGamesModal(initialText = '') {
    const m = modal(html`<h2>Add games</h2><p class="muted">Paste PGN text or choose .pgn files. Only finished games are accepted. They are saved in your games folder.</p>
      <div class="stack">
        <textarea class="input" id="pgn" style="min-height:170px" placeholder='[Event "Live Chess"]&#10;[White "..."]&#10;&#10;1. e4 e5 2. Nf3 ...' autofocus>${initialText}</textarea>
        <div class="dropzone" id="drop">${icon('upload')}<div style="margin-top:6px">Drop .pgn files here, or <u>browse</u></div><input type="file" id="files" accept=".pgn,.txt,text/plain" multiple hidden></div>
        <div id="addresult"></div>
      </div>
      <div class="actions"><button class="btn ghost" data-close>Close</button><button class="btn primary" id="doadd">Add games</button></div>`);
    const drop = $('#drop', m.el), files = $('#files', m.el);
    drop.addEventListener('click', () => files.click());
    files.addEventListener('change', async () => { for (const file of files.files) await submit(await file.text(), 'upload'); });
    ['dragover', 'dragenter'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', async (e) => { for (const file of e.dataTransfer.files) await submit(await file.text(), 'upload'); });
    $('#doadd', m.el).addEventListener('click', () => submit($('#pgn', m.el).value, 'paste'));
    async function submit(text, source) {
      const out = $('#addresult', m.el);
      try {
        const r = await api.post('/api/import/pgn', { pgn: text, source });
        out.innerHTML = html`<div class="well" style="border-color:${r.added.length ? 'rgba(95,215,163,.4)' : 'var(--line)'}"><b>${plural(r.added.length, 'game')} added</b>${r.duplicates ? ` · ${r.duplicates} already saved` : ''}${r.rejected.map((x) => html`<div class="muted" style="margin-top:6px">${icon('alert')} ${x.label ? x.label + ': ' : ''}${x.reason}</div>`)}</div>`.toString();
        if (r.added.length) { toast(`Added ${plural(r.added.length, 'game')}.`, 'ok'); load(); refreshStatus(); }
      } catch (e) { out.innerHTML = errorBox('Could not add games', e.message).toString(); }
    }
  }

  async function sync() {
    syncing = true; draw();
    try {
      const r = await api.post('/api/import/chesscom');
      toast(r.added ? `Added ${plural(r.added, 'new game')} from Chess.com.` : 'Already up to date. No new games.', 'ok');
      if (r.rejected) toast(`${plural(r.rejected, 'game')} couldn't be read and were skipped.`, 'info');
    } catch (e) { toast(e.message, 'err', 7000); }
    syncing = false; load(); refreshStatus();
  }

  // ---- events (delegated, set up once)
  const onClick = async (e) => {
    const t = e.target;
    const fav = t.closest('[data-fav]');
    if (fav) { e.preventDefault(); e.stopPropagation(); const id = fav.dataset.fav; const g = data.games.find((x) => x.id == id); await api.patch(`/api/games/${id}`, { favorite: !g.favorite }); g.favorite = g.favorite ? 0 : 1; fav.classList.toggle('on', !!g.favorite); return; }
    const chip = t.closest('[data-chip]');
    if (chip) { const k = chip.dataset.chip, v = chip.dataset.v; const cur = f[k].split(',').filter(Boolean); f[k] = (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]).join(','); limit = 50; return load(); }
    const tog = t.closest('[data-toggle]');
    if (tog) { f.favorite = f.favorite ? '' : '1'; return load(); }
    const so = t.closest('[data-sort]');
    if (so) { const k = so.dataset.sort; if (f.sort === k) f.dir = f.dir === 'asc' ? 'desc' : 'asc'; else { f.sort = k; f.dir = ['opponent', 'opening', 'color'].includes(k) ? 'asc' : 'desc'; } return load(); }
    if (t.closest('#more')) { showMore = !showMore; return draw(); }
    if (t.closest('#clear') || t.closest('#clear2')) { f = { ...DEFAULTS }; return load(); }
    if (t.closest('#sync') || t.closest('#sync2')) return sync();
    if (t.closest('#add') || t.closest('#add2')) return addGamesModal();
    if (t.closest('#loadmore')) { limit += 100; return load(); }
  };
  const onInput = debounce((e) => {
    if (e.target.id === 'q') { f.q = e.target.value; limit = 50; load(); }
  }, 220);
  const onChange = (e) => { const k = e.target.dataset?.f; if (k) { f[k] = e.target.value; limit = 50; load(); } };
  const onContext = (e) => { const row = e.target.closest('.grow'); if (row) { e.preventDefault(); openGameDetails(row.dataset.id, load); } };
  const onDrop = async (e) => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); let text = ''; for (const file of e.dataTransfer.files) text += '\n\n' + await file.text(); addGamesModal(text.trim()); };
  const onDragOver = (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); };
  const onSync = (e) => { const d = e.detail; const l = $('#synclabel'); if (l && d.stage === 'month') l.textContent = `Syncing ${d.month} (${d.index}/${d.total})…`; };
  const onLibrary = () => load();

  view.addEventListener('click', onClick); view.addEventListener('input', onInput); view.addEventListener('change', onChange); view.addEventListener('contextmenu', onContext);
  window.addEventListener('drop', onDrop); window.addEventListener('dragover', onDragOver); window.addEventListener('cc:sync', onSync); window.addEventListener('cc:library', onLibrary);
  draw(); await load(false);
  return { unmount() { window.removeEventListener('drop', onDrop); window.removeEventListener('dragover', onDragOver); window.removeEventListener('cc:sync', onSync); window.removeEventListener('cc:library', onLibrary); } };
}
