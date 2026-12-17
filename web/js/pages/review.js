// Game review: board, evaluation, move list, coach notes, retry mode, free exploration.
import { Chess } from 'chess.js';
import { html, raw, mount, $, $$, icon, toast, modal, errorBox, fmtDate, esc, TERMINATION, TC, plural } from '../ui.js';
import { api } from '../api.js';
import { state, go, refreshStatus } from '../app.js';
import { createBoard, applyTheme, badgeShape, arrow } from '../board.js';
import { evalGraph } from '../charts.js';
import { playMove, playLater } from '../sound.js';
import { openGameDetails } from '../game-details.js';
import { LABELS, winPercent, formatScore } from '/shared/scoring.js';
import { boardMap, hangingPieces, undefendedPieces, NAMES } from '/shared/boardlogic.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const LNAME = Object.fromEntries(LABELS.map((l) => [l.key, l]));
const BAD = ['inaccuracy', 'mistake', 'blunder'];
const mvNum = (ply) => `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '…'}`;
const mqIcon = (m) => (LNAME[m.label] ? html`<i class="mq ${m.label}" title="${LNAME[m.label].name}">${m.label === 'best' ? '✓' : m.label === 'good' ? '•' : LNAME[m.label].glyph}</i>` : html`<i class="mq none"></i>`);
const qBadge = (label) => (label && label !== 'good' ? html`<span class="q ${label}" title="${LNAME[label].name}">${label === 'best' ? '✓' : LNAME[label].glyph}</span>` : '');

export default async function render(view, { params, query = {} }) {
  const id = Number(params[0]);
  let R; // review payload
  try { R = await api.get(`/api/games/${id}/review`); } catch (e) { mount(view, errorBox('Could not open this game', e.message)); return; }
  applyTheme(state.settings.boardTheme);

  // ------------------------------------------------------------------ state
  let moves = R.moves, n = moves.length, g = R.game;
  let idx = 0, tab = 'moves', arrowsOn = true, threatsOn = false;
  let rvFilter = 'all';   // Game review tab: 'all' | 'good' | 'bad'
  let branch = null;      // free exploration: { base, moves:[{san,uci,fenBefore,fenAfter}], pos }
  let retry = null;       // { ply, tries, hint, state: 'ask'|'good'|'best'|'shown' }
  let live = null;        // { fen, lines, depth, busy }
  let liveToken = 0, hoverArrow = null;
  const mine = g.my_color || 'white';
  let orientation = g.my_color || 'white';
  const startFen = R.startFen || START;
  const fenAt = (k) => (k === 0 ? startFen : moves[k - 1].fen_after);
  const curFen = () => (branch ? (branch.pos === 0 ? fenAt(branch.base) : branch.moves[branch.pos - 1].fenAfter) : fenAt(idx));
  const evalAt = (k) => (!R.analyzed || !n ? null : k === 0 ? moves[0].eval_before : moves[k - 1].eval_after);
  const winAt = (k) => R.summary?.winSeries?.[k] ?? 50;

  // ------------------------------------------------------------------ layout
  const resTxt = g.result ? { win: 'You won', loss: 'You lost', draw: 'Draw' }[g.result] : g.result_code;
  mount(view, html`
    <div id="banner"></div>
    <div class="rv-main">
      <div class="boardcol">
        <div class="pstrip" id="strip-top"></div>
        <div class="boardrow"><div class="evalbar" id="evalbar" aria-hidden="true"><i class="ev-fill"></i><span class="ev-mid"></span><b class="ev-label"></b></div>
          <div class="board-frame"><div id="board"></div></div></div>
        <div class="pstrip" id="strip-bot"></div>
        <div class="controls"><button class="chip on" id="t-arrows" aria-pressed="true">${icon('arrow')}Best move</button><button class="chip" id="t-threats" aria-pressed="false">${icon('shield')}Threats</button><button class="btn icon sm" id="flip" aria-label="Flip board" title="Flip board (F)">${icon('flip')}</button></div>
        <div id="legend" class="legend" hidden><span><i style="background:#ff6b6b"></i>Your piece can be taken</span><span><i style="background:#5fd7a3"></i>You could take this</span><span><i style="background:#f1d06a"></i>Nobody guards it</span></div>
      </div>
      <div class="sidecol"><div class="rvpanel panel">
        <div class="rvp-head">
          <a class="btn icon ghost" href="#/games" aria-label="Back to Games" title="Back to Games">${icon('left')}</a>
          <div class="rvp-title">${icon('trophy')}<b>Game review</b></div>
          <div class="rvp-tools">
            <button class="btn icon sm ghost" id="howlabels" aria-label="How are moves labelled?" title="How are moves labelled?">${icon('info')}</button>
            <button class="btn icon sm ghost" id="details" aria-label="Tags and notes" title="Tags & notes">${icon('note')}</button>
            <button class="btn icon sm ghost" id="fav" aria-label="Favorite" aria-pressed="${!!g.favorite}" title="Favorite">${icon('star', g.favorite ? 'fill' : '')}</button>
            ${g.url ? html`<a class="btn icon sm ghost" href="${g.url}" target="_blank" rel="noopener" aria-label="Open on Chess.com" title="Open on Chess.com">${icon('arrow')}</a>` : ''}
          </div>
        </div>
        <div class="rvp-sub muted" title="${g.opponent ? `vs ${g.opponent}` : `${g.white} vs ${g.black}`} · ${fmtDate(g.date)} · ${g.opening || 'Unknown opening'}"><span class="chip ${g.result || ''}">${resTxt}</span> ${g.opponent ? `vs ${g.opponent}` : `${g.white} vs ${g.black}`} · ${fmtDate(g.date)} · ${g.opening || 'Unknown opening'}</div>
        <div class="coachwrap"><span class="coach-av" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 21h12v-2.200H6zM7.200 17.500h9.600L15.800 9H18V5.500h-2.200V7.500h-1.800V5.500h-2V7.500H10.200V5.500H8V7.500H6V9h2.200z"/></svg></span><div class="coach" id="coach"></div></div>
        <button class="btn primary lg nextbtn" id="nextbtn" data-nav="next">Next${icon('right')}</button>
        <div class="seg" role="tablist"><button data-tab="moves" class="on" role="tab">Moves</button><button data-tab="review" role="tab">Summary</button><button data-tab="lines" role="tab">Engine lines</button></div>
        <div id="tabbody"></div>
        <div id="graph" class="rvgraph"></div>
        <div class="rvnav"><button class="btn icon" data-nav="first" aria-label="First move" title="First (Home)">${icon('first')}</button><button class="btn icon" data-nav="prev" aria-label="Previous move" title="Previous (←)">${icon('left')}</button><button class="btn icon" data-nav="next" aria-label="Next move" title="Next (→)">${icon('right')}</button><button class="btn icon" data-nav="last" aria-label="Last move" title="Last (End)">${icon('last')}</button></div>
      </div></div>
    </div>`);

  const board = createBoard($('#board'), { orientation, animation: state.settings.pieceAnimation, onMove: onBoardMove });
  let graph = null;
  let lastKey;            // which position was last shown, so a sound plays only when the position really changes

  // ------------------------------------------------------------------ helpers
  function clockAt(color) { for (let k = Math.min(idx, n); k > 0; k--) { const m = moves[k - 1]; if (m.color === color && m.clock != null) return m.clock; } return null; }
  const fmtClock = (s) => (s == null ? '' : s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}${s < 20 ? '.' + Math.floor((s % 1) * 10) : ''}`);

  function strip(color) {
    const name = color === 'white' ? g.white : g.black, elo = color === 'white' ? g.white_elo : g.black_elo;
    const acc = R.summary?.accuracy?.[color]; const cnt = R.summary?.counts?.[color] || {};
    const isMe = g.my_color === color; const clock = clockAt(color);
    return html`<div class="pname"><span class="side-dot ${color}"></span><b>${name}</b>${isMe ? html`<span class="chip brass">You</span>` : ''}<span class="muted num">${elo || ''}</span></div>
      <div class="row" style="gap:10px">${acc != null ? html`<span class="chip" title="Accuracy for the whole game">${acc.toFixed(0)}% accuracy</span>` : ''}${cnt.blunder ? html`<span class="chip loss" title="Blunders">${plural(cnt.blunder, 'blunder')}</span>` : ''}${clock != null ? html`<span class="clock num">${fmtClock(clock)}</span>` : ''}</div>`;
  }

  function setEvalBar(winWhite, scoreText) {
    const bar = $('#evalbar'); const w = Math.max(2, Math.min(98, winWhite));
    bar.style.setProperty('--w', w + '%'); bar.classList.toggle('flipped', orientation === 'black');
    // Chess.com style: the number sits on whoever is ahead (at their end of the bar), with no sign, and is
    // light on the dark half and dark on the light half so it can always be read.
    const lbl = $('.ev-label', bar); lbl.textContent = scoreText.replace(/^[+\-−]/, '');
    const whiteAhead = winWhite >= 50, whiteAtBottom = orientation !== 'black';
    const atBottom = whiteAhead === whiteAtBottom;   // white ahead and white at the bottom, or black ahead and black at the bottom
    lbl.classList.toggle('at-bottom', atBottom); lbl.classList.toggle('at-top', !atBottom);
    lbl.classList.toggle('on-light', whiteAhead); lbl.classList.toggle('on-dark', !whiteAhead);
    bar.setAttribute('data-score', scoreText);
  }

  function shapesFor() {
    const sh = [];
    const fen = curFen();
    if (!branch && idx > 0 && !retry) {
      const m = moves[idx - 1];
      const b = badgeShape(m.uci.slice(2, 4), m.label === 'good' ? null : m.label); if (b) sh.push(b);
      if (arrowsOn && BAD.includes(m.label) && m.best_uci) sh.push(arrow(m.best_uci));
    }
    if (branch && arrowsOn && live?.fen === fen && live.lines?.[0]?.pv?.[0]) sh.push(arrow(live.lines[0].pv[0]));
    if (retry?.hint >= 2 && retry.state === 'ask') { const m = moves[retry.ply - 1]; sh.push({ orig: m.best_uci.slice(0, 2), brush: 'yellow' }); }
    if (retry && (retry.state === 'shown') ) { const m = moves[retry.ply - 1]; sh.push(arrow(m.best_uci)); }
    if (hoverArrow) sh.push(arrow(hoverArrow, 'line'));
    if (threatsOn) {
      const map = boardMap(fen); const me = g.my_color ? g.my_color[0] : 'w'; const op = me === 'w' ? 'b' : 'w';
      hangingPieces(map, me).forEach((p) => sh.push({ orig: p.square, brush: 'red' }));
      hangingPieces(map, op).forEach((p) => sh.push({ orig: p.square, brush: 'green' }));
      [...undefendedPieces(map, me), ...undefendedPieces(map, op)].filter((p) => !p.attacked).forEach((p) => sh.push({ orig: p.square, brush: 'yellow' }));
    }
    return sh;
  }

  // ------------------------------------------------------------------ rendering
  function update({ animate = true, sound = true } = {}) {
    const fen = curFen();
    const key = branch ? `b${branch.pos}:${branch.moves[branch.pos - 1]?.uci || ''}` : `m${idx}`;
    if (sound && lastKey !== undefined && key !== lastKey) { const m = branch ? branch.moves[branch.pos - 1] : idx > 0 ? moves[idx - 1] : null; if (m) playMove(m.san); }
    lastKey = key;
    let last;
    if (branch) { const m = branch.pos ? branch.moves[branch.pos - 1] : null; last = m ? [m.uci.slice(0, 2), m.uci.slice(2, 4)] : undefined; }
    else if (idx > 0) last = [moves[idx - 1].uci.slice(0, 2), moves[idx - 1].uci.slice(2, 4)];
    const interactive = retry?.state === 'ask' ? mine : branch || true ? 'both' : false;
    board.show(fen, { lastMove: last, orientation, interactive: n ? interactive : false, shapes: shapesFor(), animate: animate && state.settings.pieceAnimation });
    const top = orientation === 'white' ? 'black' : 'white', bot = orientation;
    mount($('#strip-top'), strip(top)); mount($('#strip-bot'), strip(bot));
    // eval bar
    if (branch || (live && live.fen === fen && !R.analyzed)) {
      const l = live?.fen === fen ? live.lines?.[0] : null;
      l ? setEvalBar(winPercent(l.score), formatScore(l.score)) : setEvalBar(50, '…');
    } else { const e = evalAt(idx); e ? setEvalBar(winAt(idx), formatScore(e)) : setEvalBar(50, ''); }
    $$('[data-nav]').forEach((b) => { b.disabled = !!retry || (b.dataset.nav === 'first' || b.dataset.nav === 'prev' ? (branch ? branch.pos === 0 : idx === 0) : branch ? branch.pos === branch.moves.length : idx === n); });
    graph?.redraw();
    renderCoach(); renderTab();
    $$('.mv.cur').forEach((e) => e.classList.remove('cur'));
    if (!branch && idx > 0) $(`.mv[data-ply="${idx}"]`)?.classList.add('cur');
    const curEl = $('#tabbody .mv.cur, #tabbody .rvrow.cur');
    if (curEl) { const box = $('#tabbody'), r = curEl.getBoundingClientRect(), bx = box.getBoundingClientRect(); if (r.top < bx.top || r.bottom > bx.bottom) box.scrollTop += (r.top + r.bottom - bx.top - bx.bottom) / 2; }
    const nb = $('#nextbtn'); if (nb) nb.hidden = !!retry;
  }

  function renderCoach() {
    const el = $('#coach');
    if (!n) { mount(el, html`<h3>This game can't be shown</h3><p class="muted">The moves could not be read.</p>`); return; }
    if (retry) return mount(el, retryHtml());
    if (branch) {
      const l = live?.fen === curFen() ? live : null;
      mount(el, html`<div class="row spread"><h3>${icon('eye')} Exploring</h3><button class="btn sm" id="backtogame">${icon('retry')}Back to the game</button></div>
        <p class="muted" style="margin:10px 0 0">You are trying your own moves. Stockfish checks every position${l ? '' : ' (thinking…)'}.</p>
        ${l?.lines?.[0] ? html`<div class="well" style="margin-top:12px"><b>${formatScore(l.lines[0].score)}</b> <span class="muted">best here: <b class="ivory">${l.lines[0].san?.[0] || ''}</b></span></div>` : ''}`);
      return;
    }
    if (!R.analyzed) { mount(el, html`<h3>Ready to review</h3><p class="muted">${R.progress ? 'Stockfish is reviewing this game…' : 'Stockfish has not looked at this game yet. Reviewing usually takes under a minute.'}</p>${R.progress ? '' : html`<button class="btn primary" id="startreview">${icon('bolt')}Review with Stockfish</button>`}`); return; }
    if (idx === 0) { mount(el, html`<h3>Let's look at this game</h3><p class="muted" style="margin:6px 0 12px">Step through with the <span class="kbd">←</span> <span class="kbd">→</span> keys, or click the graph. I will explain your mistakes as we reach them.</p>${checklistHtml()}`); return; }
    const m = moves[idx - 1]; const mineMove = !g.my_color || m.color === g.my_color; const L = LNAME[m.label]; const ex = m.explain;
    const who = mineMove ? (g.my_color ? 'You played' : `${m.color === 'white' ? 'White' : 'Black'} played`) : `${g.opponent || 'Opponent'} played`;
    mount(el, html`
      <div class="coach-head"><div><div class="muted" style="font-size:13px">${who}</div><div class="coach-move"><span class="num">${mvNum(m.ply)}</span> ${m.san}</div></div>
        <div class="coach-right"><div class="label-pill ${m.label}">${qBadge(m.label) || html`<span class="q good">·</span>`}<span>${L.name}</span></div>${evalAt(idx) ? html`<span class="scorebadge" title="Stockfish's score after this move">${formatScore(evalAt(idx))}</span>` : ''}</div></div>
      ${BAD.includes(m.label) ? html`<div class="losschip">Your winning chances dropped from <b>${Math.round(m.win_before)}%</b> to <b>${Math.round(m.win_after)}%</b></div>` : ''}
      ${ex ? html`
        <h3 class="ex-head">${ex.headline}</h3>
        ${(ex.body || []).map((p) => html`<p>${p}</p>`)}
        ${ex.why ? html`<p class="why"><b>Why the other move works:</b> ${ex.why}</p>` : ''}
        ${ex.rule ? html`<div class="rule">${icon('bulb')}<span>${ex.rule}</span></div>` : ''}
        ${ex.simple ? html`<div class="well simple"><b>A simpler good move:</b> <button class="linkbtn" data-play="${ex.simple.uci}">${ex.simple.san}</button> <span class="muted">${ex.simple.why || ''}</span></div>` : ''}`
        : BAD.includes(m.label) ? html`<p>Stockfish preferred <b>${m.best_san}</b> here. I can't explain the reason in words for this position, so look at the better line below.</p>`
        : m.label === 'best' ? html`<p class="muted">That's the engine's top choice. Nicely done.</p>` : html`<p class="muted">A solid move that keeps your position healthy.</p>`}
      ${BAD.includes(m.label) && m.best_san ? html`<div class="row wrap" style="margin-top:14px;gap:8px">
        <button class="btn sm" data-play="${m.best_uci}" data-from-before="1">${icon('play')}Play ${m.best_san}</button>
        ${m.lines?.[0]?.san?.length > 1 ? html`<button class="btn sm" id="showline">Show the line</button>` : ''}
        ${mineMove && g.my_color ? html`<button class="btn sm primary" id="tryit">${icon('retry')}Try it yourself</button>` : ''}</div>` : ''}
      ${m.spent != null ? html`<div class="dim" style="margin-top:12px;font-size:12.5px">${icon('clock')} Took ${m.spent < 1 ? 'under a second' : Math.round(m.spent) + ' seconds'}${m.clock != null ? ` · ${fmtClock(m.clock)} left` : ''}</div>` : ''}`);
  }

  const checklistHtml = () => html`<details class="checklist"><summary>Before every move, ask…</summary><ol><li>What is my opponent threatening?</li><li>Are any of my pieces undefended?</li><li>What checks, captures and threats do I have?</li><li>Is my move safe?</li></ol></details>`;

  function retryHtml() {
    const m = moves[retry.ply - 1];
    const ex = m.explain;
    if (retry.state === 'ask') return html`<div class="row spread"><h3>${icon('retry')} Your turn</h3><button class="btn ghost sm" id="endretry">Stop</button></div>
      <p style="margin:8px 0">In the game you played <b>${m.san}</b> here (${LNAME[m.label].name.toLowerCase()}). <b>Can you find a better move?</b> Drag a piece on the board.</p>
      ${retry.tries ? html`<div class="losschip warn">Not quite. ${retry.msg || ''} Try again.</div>` : ''}
      ${retry.hint >= 1 ? html`<div class="well" style="margin:10px 0">${icon('bulb')} ${ex?.hint?.[0] || 'Look for a piece that is attacked, a check, or a capture. Are any of your pieces undefended?'}</div>` : ''}
      <div class="row wrap" style="gap:8px;margin-top:10px">${retry.hint < 2 ? html`<button class="btn sm" id="hint">${icon('bulb')}Hint</button>` : ''}<button class="btn sm ghost" id="showans">Show the answer</button></div>
      ${checklistHtml()}`;
    const good = retry.state === 'good' || retry.state === 'best';
    return html`<h3>${good ? html`${icon('check')} ${retry.state === 'best' ? 'That is the best move!' : 'Good move!'}` : 'The better move was ' + m.best_san}</h3>
      ${good ? html`<p class="muted">${retry.msg || ''}</p>` : ''}${ex?.why ? html`<p class="why"><b>Why it works:</b> ${ex.why}</p>` : ''}${ex?.rule ? html`<div class="rule">${icon('bulb')}<span>${ex.rule}</span></div>` : ''}
      <div class="row wrap" style="gap:8px;margin-top:14px"><button class="btn primary" id="nextretry">${nextMistake(retry.ply) ? 'Next mistake' : 'Back to review'}</button><button class="btn" id="endretry">Back to the game</button></div>`;
  }
  const myMistakes = () => moves.filter((m) => BAD.includes(m.label) && (!g.my_color || m.color === g.my_color) && m.best_uci);
  const nextMistake = (ply) => myMistakes().find((m) => m.ply > ply);

  function renderTab() {
    const el = $('#tabbody');
    $$('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    if (tab === 'moves') {
      if (!n) return mount(el, html`<p class="muted">No moves.</p>`);
      const rows = [];
      for (let i = 0; i < n; i += 2) rows.push([moves[i], moves[i + 1]]);
      mount(el, html`<div class="movelist" role="table" aria-label="Move list">${rows.map(([w, b], r) => html`<div class="mrow" role="row"><span class="mnum">${r + 1}</span>${[w, b].map((m) => m ? html`<button class="mv ${!branch && idx === m.ply ? 'cur' : ''}" data-ply="${m.ply}" role="cell">${mqIcon(m)}<span>${m.san}</span></button>` : html`<span></span>`)}</div>`)}</div>
        ${R.analyzed ? html`<div class="legend2">${['best', 'good', 'inaccuracy', 'mistake', 'blunder'].map((k) => html`<span><i class="mq ${k}">${k === 'best' ? '✓' : k === 'good' ? '•' : LNAME[k].glyph}</i>${LNAME[k].name}</span>`)}</div>` : ''}`);
    } else if (tab === 'lines') {
      const fen = curFen(); const stored = !branch && idx < n ? moves[idx].lines : [];
      const lines = live?.fen === fen && live.lines?.length ? live.lines : stored;
      mount(el, html`<div class="row spread" style="margin-bottom:10px"><span class="muted" style="font-size:13px">${live?.fen === fen ? `Depth ${live.depth}` : stored.length ? `Depth ${stored[0].depth || ''} from the review` : ''}</span><button class="btn sm" id="deeper" ${live?.busy ? 'disabled' : ''}>${live?.busy ? html`<span class="spinner"></span>Thinking…` : html`${icon('bolt')}Analyse this position`}</button></div>
        ${lines.length ? html`<div class="lines">${lines.map((l, i) => html`<div class="eline"><span class="escore ${l.score.value * (l.score.type === 'mate' ? 1 : 1) > 0 ? 'w' : 'b'}">${formatScore(l.score)}</span><div class="emoves">${(l.san || []).slice(0, 9).map((s, k) => html`<button data-line="${i}" data-k="${k}" title="Play this line up to here">${(k === 0 ? moveNo(fen, 0) : '') + (k > 0 && (turnAfter(fen, k) === 'w') ? moveNo(fen, k) : '')}${s}</button>`)}</div></div>`)}</div>` : html`<p class="muted">Press <b>Analyse this position</b> to see Stockfish's best lines here. Click any move to play it out on the board.</p>`}`);
    } else {
      mount(el, summaryHtml());
    }
  }
  const turnAfter = (fen, k) => { const c = new Chess(fen); return ((c.turn() === 'w') === (k % 2 === 0)) ? 'w' : 'b'; };
  const moveNo = (fen, k) => { const c = new Chess(fen); const t = c.turn(); const num = Number(fen.split(' ')[5] || 1) + Math.floor((k + (t === 'b' ? 1 : 0)) / 2); const white = ((t === 'w') === (k % 2 === 0)); return white ? `${num}. ` : (k === 0 ? `${num}… ` : ''); };

  // Every one of your moves with its rating, good ones included. Click a row to jump to it.
  function movesReviewHtml() {
    const mineMoves = moves.filter((m) => !g.my_color || m.color === g.my_color);
    const isGood = (m) => m.label === 'best' || m.label === 'good';
    const shown = mineMoves.filter((m) => (rvFilter === 'good' ? isGood(m) : rvFilter === 'bad' ? BAD.includes(m.label) : true));
    const chip = (k, text, count) => html`<button class="chip ${rvFilter === k ? 'on' : ''}" data-rvf="${k}" aria-pressed="${rvFilter === k}">${text}<b class="num">${count}</b></button>`;
    return html`<div><h4 style="margin-bottom:8px">${g.my_color ? 'Your moves, one by one' : 'Every move'}</h4>
      <div class="rvfilters">${chip('all', 'All', mineMoves.length)}${chip('good', 'Good moves', mineMoves.filter(isGood).length)}${chip('bad', 'Mistakes', mineMoves.filter((m) => BAD.includes(m.label)).length)}</div>
      <div class="rvlist">${shown.length ? shown.map((m) => html`<button class="rvrow ${m.label} ${!branch && idx === m.ply ? 'cur' : ''}" data-jump="${m.ply}"><span class="rvnum">${mvNum(m.ply)}</span><b>${m.san}</b>${qBadge(m.label) || html`<span class="q good">·</span>`}<span class="rvtxt"><b>${LNAME[m.label].name}</b>${m.label !== 'best' && m.best_san ? html` · best was ${m.best_san}` : ''}</span><span class="rvwin" title="Your winning chances before and after this move">${Math.round(m.win_before)}% → ${Math.round(m.win_after)}%</span></button>`) : html`<p class="muted" style="padding:8px 4px">None in this game.</p>`}</div></div>`;
  }

  function summaryHtml() {
    if (!R.analyzed) return html`<p class="muted">The review summary appears here once Stockfish has looked at the game.</p>`;
    const S = R.summary, me = g.my_color; const cnt = me ? S.counts[me] : null;
    const L = S.lessons;
    return html`<div class="stack" style="gap:16px">
      <div class="accrow">${['white', 'black'].map((c) => html`<div class="accbox ${me === c ? 'me' : ''}"><div class="num display accnum">${S.accuracy[c] != null ? S.accuracy[c].toFixed(0) : '–'}<small>%</small></div><div class="muted">${c === 'white' ? g.white : g.black}${me === c ? ' (you)' : ''}</div></div>`)}</div>
      <div class="countrow">${['best', 'good', 'inaccuracy', 'mistake', 'blunder'].map((k) => html`<div><span class="q ${k}">${k === 'best' ? '✓' : LNAME[k].glyph || '·'}</span><b class="num">${(me ? S.counts[me] : S.counts.white)[k] || 0}</b><span class="muted">${LNAME[k].name}</span></div>`)}</div>
      ${movesReviewHtml()}
      ${S.turningPoints.length ? html`<div><h4 style="margin-bottom:8px">Biggest turning points</h4><div class="stack" style="gap:6px">${S.turningPoints.map((t, i) => html`<button class="tp" data-jump="${t.ply}"><span class="tpnum">${i + 1}</span><span><b>${mvNum(t.ply)} ${t.san}</b> <span class="muted">${t.color === 'white' ? 'White' : 'Black'} · ${t.from}% → ${t.to}% for White</span></span>${qBadge(t.label)}</button>`)}</div></div>` : html`<p class="muted">No big swings in this game. It stayed fairly even.</p>`}
      ${L ? html`<div class="lessons">
        ${L.did_well ? html`<div class="lesson good"><span class="lt">${icon('trophy')} One thing you did well</span><p>${L.did_well}</p></div>` : ''}
        ${L.lessons?.length ? html`<div class="lesson"><span class="lt">${icon('bulb')} Main lessons</span><ul>${L.lessons.map((x) => html`<li>${x}</li>`)}</ul></div>` : ''}
        ${L.practice ? html`<div class="lesson practice"><span class="lt">${icon('target')} One thing to practice</span><p>${L.practice}</p></div>` : ''}</div>` : ''}
      ${myMistakes().length ? html`<button class="btn primary" id="retryall">${icon('retry')}Retry my ${plural(myMistakes().length, 'mistake')}</button>` : html`<p class="muted">No mistakes to retry. Clean game!</p>`}
      <div class="dim" style="font-size:12.5px">Reviewed in ${S.engine.mode} mode · Stockfish depth ${S.engine.depth}</div></div>`;
  }

  function renderBanner() {
    const el = $('#banner'); const p = R.progress;
    if (!R.analyzed && p) {
      const pct = p.state === 'running' ? Math.round((p.done / p.total) * 100) : 0;
      mount(el, html`<div class="banner"><span class="spinner"></span><div style="flex:1"><b>${p.state === 'running' ? 'Stockfish is reviewing this game' : p.state === 'queued' ? `Waiting in line (${p.position} before this one)` : 'The review hit a problem'}</b><div class="progress" style="margin-top:8px"><i style="width:${pct}%"></i></div></div><span class="muted num">${p.state === 'running' ? pct + '%' : ''}</span></div>`);
      if (p.state === 'error') mount(el, errorBox('The review could not finish', p.message));
    } else el.innerHTML = '';
  }

  // ------------------------------------------------------------------ actions
  function goto(k, { animate = true, sound = true } = {}) { branch = null; live = null; hoverArrow = null; idx = Math.max(0, Math.min(n, k)); update({ animate, sound }); }
  function step(d) { if (retry) return; if (branch) { branch.pos = Math.max(0, Math.min(branch.moves.length, branch.pos + d)); requestLive(); update(); } else goto(idx + d); }

  function startBranch(from, extra) { branch = { base: from ?? idx, moves: [], pos: 0 }; if (extra) pushBranch(extra); }
  function pushBranch(mv) {
    const c = new Chess(curFen()); let played;
    try { played = c.move(mv); } catch { return false; }
    branch.moves = branch.moves.slice(0, branch.pos); branch.moves.push({ san: played.san, uci: played.from + played.to + (played.promotion || ''), fenBefore: curFenRaw(), fenAfter: c.fen() }); branch.pos = branch.moves.length; return true;
  }
  const curFenRaw = () => (branch.pos === 0 ? fenAt(branch.base) : branch.moves[branch.pos - 1].fenAfter);

  function onBoardMove(mv) {
    if (retry?.state === 'ask') return evaluateRetry(mv);
    if (!branch) {
      // stepping along the real game by playing its next move keeps you on the mainline
      const next = moves[idx];
      if (next && next.uci === mv.from + mv.to + (mv.promotion || '')) return goto(idx + 1);
      startBranch(idx);
    }
    pushBranch(mv); requestLive(); update();
  }

  async function requestLive(force = false) {
    const fen = curFen(); if (!force && !branch) return;
    const token = ++liveToken; live = { fen, lines: [], depth: 0, busy: true }; if (tab === 'lines') renderTab();
    try {
      const r = await api.post('/api/engine/analyse', { fen, multipv: 3, movetime: force ? 4000 : 1500 });
      if (token !== liveToken || r.stopped) return;
      live = { fen, lines: r.lines, depth: r.depth, busy: false, terminal: r.terminal };
    } catch (e) { if (token === liveToken) { live = { fen, lines: [], busy: false }; toast(e.message, 'err', 6000); } }
    if (token === liveToken) update({ animate: false });
  }

  async function evaluateRetry(mv) {
    const m = moves[retry.ply - 1]; const c = new Chess(m.fen_before); let played;
    try { played = c.move(mv); } catch { return; }
    const uci = played.from + played.to + (played.promotion || '');
    board.show(c.fen(), { lastMove: [played.from, played.to], orientation, interactive: false, shapes: [] });
    playMove(played.san);
    const altOk = (m.lines || []).find((l) => l.pv?.[0] === uci);
    let verdict = null;
    if (uci === m.best_uci) verdict = { state: 'best', msg: 'You found what Stockfish would play.' };
    else if (uci === m.uci) verdict = { state: 'fail', msg: 'That is the move from the game.' };
    else {
      let loss;
      if (altOk) loss = Math.max(0, m.win_before - (m.color === 'white' ? winPercent(altOk.score) : 100 - winPercent(altOk.score)));
      else {
        try {
          const r = await api.post('/api/engine/analyse', { fen: c.fen(), multipv: 1, movetime: 1500 });
          const sc = r.terminal ? (c.isCheckmate() ? { type: 'cp', value: m.color === 'white' ? 1000 : -1000 } : { type: 'cp', value: 0 }) : r.lines[0].score;
          const win = m.color === 'white' ? winPercent(sc) : 100 - winPercent(sc); loss = Math.max(0, m.win_before - win);
        } catch (e) { toast(e.message, 'err'); retry.state = 'ask'; update(); return; }
      }
      verdict = loss < 5 ? { state: 'good', msg: `Stockfish agrees: ${played.san} is almost as good as ${m.best_san}.` } : { state: 'fail', msg: `${played.san} lets your winning chances fall by about ${Math.round(loss)} points.` };
    }
    playLater(verdict.state === 'fail' ? 'wrong' : 'correct', 200);
    if (verdict.state === 'fail') {
      retry.tries++; retry.msg = verdict.msg; renderCoach(); setTimeout(() => { if (retry?.state === 'ask') update({ animate: true }); }, 1100);
    } else { retry.state = verdict.state; retry.msg = verdict.msg; board.setShapes([badgeShape(played.to, 'best')].filter(Boolean)); renderCoach(); fetch('/api/training/retry-result', { method: 'POST', headers: { 'X-ChessCoach': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ gameId: id, ply: retry.ply, ok: true, tries: retry.tries + 1 }) }).catch(() => {}); }
  }
  const startRetry = (ply) => { branch = null; live = null; retry = { ply, tries: 0, hint: 0, state: 'ask' }; idx = ply - 1; update({ animate: false, sound: false }); };
  const endRetry = () => { const p = retry?.ply; retry = null; goto(p ?? idx, { animate: false, sound: false }); };

  // ------------------------------------------------------------------ events
  const onClick = (e) => {
    const t = e.target;
    const nav = t.closest('[data-nav]'); if (nav) { const d = nav.dataset.nav; return d === 'first' ? (branch ? ((branch.pos = 0), update()) : goto(0)) : d === 'last' ? (branch ? ((branch.pos = branch.moves.length), update()) : goto(n)) : step(d === 'prev' ? -1 : 1); }
    const tabb = t.closest('[data-tab]'); if (tabb) { tab = tabb.dataset.tab; renderTab(); if (tab === 'lines' && !live) { /* stored lines shown */ } return; }
    const mv = t.closest('.mv'); if (mv) { if (retry) return; return goto(Number(mv.dataset.ply)); }
    const rvf = t.closest('[data-rvf]'); if (rvf) { rvFilter = rvf.dataset.rvf; return renderTab(); }
    const jump = t.closest('[data-jump]'); if (jump) return goto(Number(jump.dataset.jump));
    const play = t.closest('[data-play]');
    if (play) { const uci = play.dataset.play; const base = play.dataset.fromBefore ? idx - 1 : idx; if (play.dataset.fromBefore) { idx = base; } branch = null; startBranch(idx); pushBranch({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); requestLive(); return update(); }
    if (t.closest('#showline')) { const m = moves[idx - 1]; const l = m.lines[0]; idx -= 1; startBranch(idx); for (const u of l.pv.slice(0, 8)) if (!pushBranch({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] })) break; branch.pos = 1; requestLive(); tab = 'lines'; return update(); }
    const line = t.closest('[data-line]'); if (line) { const l = (live?.fen === curFen() && live.lines.length ? live.lines : moves[idx]?.lines || [])[Number(line.dataset.line)]; const k = Number(line.dataset.k); const baseIdx = branch ? branch.base : idx; const keep = branch ? branch.moves.slice(0, branch.pos) : []; const bb = branch ? { base: branch.base, moves: keep, pos: keep.length } : { base: idx, moves: [], pos: 0 }; branch = bb; for (const u of l.pv.slice(0, k + 1)) pushBranch({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); void baseIdx; requestLive(); return update(); }
    if (t.closest('#backtogame')) return goto(branch.base);
    if (t.closest('#tryit')) return startRetry(idx);
    if (t.closest('#retryall')) { const f = myMistakes()[0]; return f && startRetry(f.ply); }
    if (t.closest('#hint')) { retry.hint++; return update({ animate: false }); }
    if (t.closest('#showans')) { retry.state = 'shown'; return update({ animate: false }); }
    if (t.closest('#nextretry')) { const nx = nextMistake(retry.ply); if (nx) return startRetry(nx.ply); retry = null; return goto(0); }
    if (t.closest('#endretry')) return endRetry();
    if (t.closest('#startreview')) return startReview();
    if (t.closest('#deeper')) return requestLive(true);
    if (t.closest('#flip')) { orientation = orientation === 'white' ? 'black' : 'white'; return update({ animate: false }); }
    if (t.closest('#t-arrows')) { arrowsOn = !arrowsOn; t.closest('#t-arrows').classList.toggle('on', arrowsOn); return update({ animate: false }); }
    if (t.closest('#t-threats')) { threatsOn = !threatsOn; const b = t.closest('#t-threats'); b.classList.toggle('on', threatsOn); b.setAttribute('aria-pressed', threatsOn); $('#legend').hidden = !threatsOn; return update({ animate: false }); }
    if (t.closest('#howlabels')) return howLabels();
    if (t.closest('#details')) return openGameDetails(id, async () => { R = await api.get(`/api/games/${id}/review`).catch(() => R); g = R.game; });
    if (t.closest('#fav')) { const b = t.closest('#fav'); g.favorite = g.favorite ? 0 : 1; api.patch(`/api/games/${id}`, { favorite: !!g.favorite }); b.querySelector('svg').classList.toggle('fill', !!g.favorite); }
  };
  const onOver = (e) => { const ln = e.target.closest('[data-line]'); if (ln) { const l = (live?.fen === curFen() && live.lines.length ? live.lines : moves[idx]?.lines || [])[Number(ln.dataset.line)]; hoverArrow = l?.pv?.[0] || null; board.setShapes(shapesFor()); } };
  const onOut = (e) => { if (e.target.closest('[data-line]') && hoverArrow) { hoverArrow = null; board.setShapes(shapesFor()); } };
  const onKey = (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); } else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    else if (e.key === 'Home') { e.preventDefault(); goto(0); } else if (e.key === 'End') { e.preventDefault(); goto(n); }
    else if (e.key.toLowerCase() === 'f') { orientation = orientation === 'white' ? 'black' : 'white'; update({ animate: false }); }
    else if (e.key === 'Escape') { if (retry) endRetry(); else if (branch) goto(branch.base); }
  };
  view.addEventListener('click', onClick); view.addEventListener('mouseover', onOver); view.addEventListener('mouseout', onOut); document.addEventListener('keydown', onKey);

  async function startReview() { try { await api.post(`/api/games/${id}/analyze`, { force: false }); R.progress = { state: 'queued', position: 1 }; renderBanner(); renderCoach(); refreshStatus(); } catch (e) { toast(e.message, 'err'); } }
  function howLabels() {
    const S = R.summary?.engine;
    modal(html`<h2>How moves are labelled</h2>
      <p class="muted">Stockfish looks at the position before your move and after it. The label depends on how much your <b>chance of winning</b> dropped. This uses the same maths as Lichess.</p>
      <div class="stack" style="gap:10px;margin:14px 0">${[...LABELS].reverse().map((l) => html`<div class="row" style="gap:12px"><span class="q ${l.key}" style="min-width:30px">${l.key === 'best' ? '✓' : l.glyph || '·'}</span><div><b>${l.name}</b> <span class="dim">${l.key === 'best' ? 'the engine\'s top move, or less than 0.5 points lost' : l.key === 'good' ? 'less than 5 points lost' : `${l.min} or more points lost`}</span><div class="muted" style="font-size:13.5px">${l.blurb}</div></div></div>`)}</div>
      <p class="muted" style="font-size:13.5px">"Points" are percentage points of winning chance, so −10 means going from 60% to 50%. Engine scores are turned into winning chances with <code>50 + 50·(2 / (1 + e<sup>−0.00368·centipawns</sup>) − 1)</code>. Accuracy is the average of a score for every move, where 100 is a perfect move.</p>
      ${S ? html`<p class="dim" style="font-size:13px">This review: ${S.mode} mode, Stockfish depth ${S.depth}.</p>` : ''}
      <div class="actions"><button class="btn primary" data-close>Got it</button></div>`);
  }

  // live updates while the review is running
  const onAnalysis = async (e) => {
    const d = e.detail; if (d.gameId !== id) return;
    if (d.stage === 'finished') { R = await api.get(`/api/games/${id}/review`); moves = R.moves; n = moves.length; g = R.game; graphInit(); goto(0, { animate: false }); renderBanner(); }
    else if (d.stage === 'error') { R.progress = { state: 'error', message: d.message }; renderBanner(); }
    else { R.progress = { state: 'running', done: d.done ?? 0, total: d.total ?? 1 }; renderBanner(); }
  };
  window.addEventListener('cc:analysis', onAnalysis);

  function graphInit() {
    graph?.destroy(); $('#graph').innerHTML = '';
    if (R.analyzed) graph = evalGraph($('#graph'), { series: R.summary.winSeries, moves, mine: g.my_color, turning: R.summary.turningPoints.map((t) => t.ply), onSeek: (k) => goto(k, { animate: false }), getCurrent: () => (branch ? branch.base : idx), compact: true });
    else $('#graph').innerHTML = '<p class="muted" style="margin:8px 0;font-size:13px">The swing graph appears after the review.</p>';
  }

  graphInit(); renderBanner();
  { const p = Number(query.ply); if (Number.isInteger(p) && p > 0 && p <= n) idx = p; }
  update({ animate: false });
  if (!R.analyzed && !R.progress && n) startReview(); // open an unreviewed game: start reviewing it right away
  return { unmount() { document.removeEventListener('keydown', onKey); window.removeEventListener('cc:analysis', onAnalysis); graph?.destroy(); board.destroy(); } };
}
