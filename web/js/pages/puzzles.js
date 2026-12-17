// Endless puzzles: pick a difficulty band, solve, and the next puzzle is already waiting.
// Unlimited tries. Hint = the idea, then which piece to move. "Show me" plays out the answer.
import { html, mount, $, icon, toast } from '../ui.js';
import { api } from '../api.js';
import { state } from '../app.js';
import { createBoard, applyTheme } from '../board.js';
import { play, playMove, playLater } from '../sound.js';
import { BANDS } from '/shared/puzzlebands.js';
import { Chess } from 'chess.js';

const uci = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default function render(view, bandKey) {
  applyTheme(state.settings.boardTheme);
  const band = BANDS.find((b) => b.key === bandKey);
  const title = band ? `Puzzles ${band.label}` : 'Puzzles: any difficulty';
  mount(view, html`
    <div class="page-head"><div><a class="muted" href="#/train">← Training</a><h1>${title}</h1></div>
      <div class="row wrap" style="gap:6px">${BANDS.map((b) => html`<a class="chip ${b.key === bandKey ? 'brass' : ''}" href="#/train?band=${b.key}">${b.label}</a>`)}<a class="chip ${band ? '' : 'brass'}" href="#/train?band=any">Any</a></div></div>
    <div class="train-grid">
      <div class="train-board"><div class="board-frame"><div id="tboard"></div></div></div>
      <div class="panel stack" id="tpanel" aria-live="polite"></div>
    </div>`);

  let alive = true, P = null, queued = null, chess = null, step = 0, hintLevel = 0, hintTexts = [], lastMove = null, busy = false, over = false;
  let solved = 0, row = 0, run = 0;
  const fetchNext = () => api.post('/api/puzzles/next', { band: band ? band.key : 'any' });
  const side = () => P.orientation;
  const board = createBoard($('#tboard'), { orientation: 'white', animation: state.settings.pieceAnimation, onMove: (m) => attempt(m.from + m.to + (m.promotion || '')) });
  const keyNext = (e) => { if ((e.key === 'Enter' || e.key === ' ') && over && !/^(INPUT|TEXTAREA|BUTTON)$/.test(e.target.tagName)) { e.preventDefault(); next(); } };
  document.addEventListener('keydown', keyNext);

  const stats = () => html`<span class="dim">${solved} solved${row > 1 ? ` · ${row} in a row` : ''}</span>`;
  const reset = (animate = false) => board.show(chess.fen(), { orientation: side(), interactive: over ? false : side(), lastMove: lastMove || undefined, animate });

  function panel(inner) { mount($('#tpanel'), html`<div class="row spread"><span class="chip">Difficulty ${P.rating}</span>${stats()}</div>${inner}`); }
  function playing(msg) {
    const colour = side() === 'white' ? 'White' : 'Black';
    panel(html`
      ${msg ? html`<div class="verdict ${msg.kind}">${icon(msg.kind === 'ok' ? 'check' : 'alert')}<b>${msg.text}</b></div>` : html`<h2 class="prompt">${colour} to move${P.steps > 1 ? `. Find the best move (${step + 1} of ${P.steps}).` : '. Find the best move.'}</h2>`}
      ${msg?.sub ? html`<p class="muted">${msg.sub}</p>` : ''}
      ${hintTexts.length ? html`<div class="well hint">${hintTexts.map((t) => html`<p>${t}</p>`)}</div>` : ''}
      <div class="row" style="gap:8px"><button class="btn ghost sm" id="hint" ${hintLevel >= 2 ? 'disabled' : ''}>${icon('bulb')} Hint</button><button class="btn ghost sm" id="giveup">Show me</button></div>`);
  }

  async function load() {
    over = false; busy = false; step = 0; hintLevel = 0; hintTexts = []; run++; solution = null;
    const ready = queued || fetchNext(); queued = null;               // a failed prefetch must not be reused
    try { P = await ready; } catch (e) {
      if (alive) { toast(e.message, 'err'); mount($('#tpanel'), html`<p>${e.message}</p><button class="btn primary" id="retry">Try again</button>`); }
      return;
    }
    if (!alive) return;
    queued = fetchNext(); queued.catch(() => {});                    // get the next one ready while you think
    chess = new Chess(P.fen); lastMove = P.lastMove;
    board.show(P.fen, { orientation: side(), interactive: side(), lastMove, animate: false });
    playing();
  }

  async function attempt(move) {
    if (busy || over) return; busy = true;
    let r; try { r = await api.post('/api/puzzles/check', { id: P.id, step, move }); } catch (e) { busy = false; toast(e.message, 'err'); reset(); return; }
    if (!alive) return;
    if (!r.correct) { row = 0; play('wrong'); reset(); busy = false; playing({ kind: 'bad', text: 'Not quite', sub: 'That is not the best move here. Try again, as many times as you like.' }); return; }
    const mv = chess.move(uci(move)); lastMove = [mv.from, mv.to];
    board.show(chess.fen(), { orientation: side(), interactive: false, lastMove, animate: true });
    playMove(mv.san);
    if (r.reply) {
      playLater('correct', 150);
      await sleep(450); if (!alive) return;
      const rp = chess.move(uci(r.reply.uci)); lastMove = [rp.from, rp.to];
      board.show(chess.fen(), { orientation: side(), interactive: side(), lastMove, animate: true });
      playMove(rp.san);
      step++; hintLevel = 0; hintTexts = []; busy = false; playing({ kind: 'ok', text: 'Correct!', sub: `${r.reply.san} was the reply. Keep going.` });
    } else { solved++; row++; playLater('solved', 300); finish({ kind: 'ok', text: 'Solved!', sub: r.tags?.length ? `Ideas in this puzzle: ${r.tags.join(', ')}.` : '' }); }
  }

  function finish(msg) {
    over = true; busy = false; reset();
    panel(html`<div class="verdict ${msg.kind}">${icon(msg.kind === 'ok' ? 'check' : 'alert')}<b>${msg.text}</b></div>${msg.sub ? html`<p class="muted">${msg.sub}</p>` : ''}
      <div class="row" style="gap:10px"><button class="btn primary lg" id="next" autofocus>Next puzzle</button><span class="dim" style="font-size:13px">or press Enter</span></div>`);
    $('#next')?.focus();
  }

  async function next() { if (!over) return; await load(); }

  async function hint() {
    if (over || busy || hintLevel >= 2) return;
    let r; try { r = await api.post('/api/puzzles/hint', { id: P.id, step, level: hintLevel + 1 }); } catch (e) { toast(e.message, 'err'); return; }
    hintLevel++; hintTexts.push(r.text);
    if (r.last) { hintTexts.push('No more hints. Make your move, or press "Show me".'); }
    playing();
  }

  async function giveUp() {
    if (over || busy) return; busy = true;
    let r; try { r = await api.post('/api/puzzles/solution', { id: P.id, step }); } catch (e) { busy = false; toast(e.message, 'err'); return; }
    row = 0; over = true; solution = { fen: chess.fen(), last: lastMove, moves: r.moves };
    panel(html`<div class="verdict bad">${icon('alert')}<b>Here is the answer</b></div><p>${r.moves.map((m, i) => (i % 2 === 0 ? 'You: ' : 'Reply: ') + m.san).join(' → ')}</p>${r.tags?.length ? html`<p class="muted">Ideas: ${r.tags.join(', ')}.</p>` : ''}
      <div class="row" style="gap:10px"><button class="btn primary lg" id="next">Next puzzle</button><button class="btn" id="watch">${icon('retry')} Watch it again</button></div>`);
    $('#next')?.focus();
    busy = false; watch();
  }
  let solution = null;
  async function watch() {                                    // plays the answer on the board; stops if you move on
    if (!solution || busy) return; busy = true; const mine = run;
    const c = new Chess(solution.fen); board.show(solution.fen, { orientation: side(), interactive: false, lastMove: solution.last || undefined, animate: false });
    for (const m of solution.moves) { await sleep(900); if (!alive || mine !== run) return; const mv = c.move(uci(m.uci)); board.show(c.fen(), { orientation: side(), interactive: false, lastMove: [mv.from, mv.to], animate: true }); playMove(mv.san); }
    busy = false;
  }

  // #view is shared by every page, so this listener must be removed when the page is left.
  const onClick = (e) => {
    if (!alive) return;
    const t = e.target;
    if (t.closest('#retry')) return load();
    if (!P) return;
    if (t.closest('#next')) return next();
    if (t.closest('#hint')) return hint();
    if (t.closest('#giveup')) return giveUp();
    if (t.closest('#watch')) return watch();
  };
  view.addEventListener('click', onClick);
  load();
  return { unmount() { alive = false; view.removeEventListener('click', onClick); document.removeEventListener('keydown', keyNext); board?.destroy(); } };
}
