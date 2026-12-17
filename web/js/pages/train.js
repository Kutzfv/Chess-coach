// Training: a daily ten-minute session plus themed drills. Answers are checked by the server.
import { html, mount, $, $$, icon, toast, emptyState, plural } from '../ui.js';
import { api } from '../api.js';
import { state, go } from '../app.js';
import { createBoard, applyTheme, arrow } from '../board.js';
import { Chess } from 'chess.js';
import { BANDS } from '/shared/puzzlebands.js';
import { play, playMove, playLater } from '../sound.js';

const whyLabel = { review: 'Coming back', new: 'New', extra: 'Extra' };

export default async function render(view, { query }) {
  applyTheme(state.settings.boardTheme);
  if (query.band) return (await import('./puzzles.js')).default(view, query.band === 'any' ? null : query.band);
  if (query.theme || query.drill) return session(view, query.theme || query.drill);
  return hub(view);
}

async function hub(view) {
  const S = await api.get('/api/training/summary');
  const pct = Math.min(100, Math.round((S.today.solved / S.goalSolved) * 100));
  const totalPuz = S.themes.reduce((a, t) => a + t.total, 0) + S.blunders.total;
  mount(view, html`
    <div class="page-head"><div><h1>Train</h1><div class="sub">Short, regular practice works best. A session takes about ${S.goalMinutes} minutes.</div></div></div>
    <div class="train-hero panel">
      <div class="hero-main">
        <div class="streak"><span class="flame">${icon('flame')}</span><div><b class="num">${S.streak}</b><span>${S.streak === 1 ? 'day' : 'days'} in a row</span></div></div>
        <div class="stack" style="gap:6px"><div class="row spread"><span class="muted">Today: ${S.today.solved} of ${S.goalSolved} puzzles to keep your streak</span><span class="dim">${S.doneToday ? 'Done for today' : ''}</span></div>
          <div class="bartrack big"><i style="width:${pct}%"></i></div>
          <span class="dim" style="font-size:13px">${S.due ? plural(S.due, 'puzzle') + ' ready to review. ' : ''}${S.best > S.streak ? `Your best streak is ${S.best}.` : ''}</span></div>
      </div>
      <a class="btn primary lg" href="#/train?theme=mix">${icon('target')} ${S.today.solved ? 'Keep practicing' : `Start today's ${S.goalMinutes}-minute session`}</a>
    </div>
    <section class="panel" style="margin-top:18px"><div class="row spread wrap"><div><h2>Endless puzzles</h2><p class="muted" style="margin:4px 0 0">Pick a difficulty and keep going: as many tries, hints and fresh puzzles as you like. From the free Lichess puzzle collection.</p></div><a class="btn" href="#/train?band=any">${icon('target')} Surprise me</a></div>
      <div class="row wrap" style="gap:8px;margin-top:14px">${BANDS.map((b) => html`<a class="btn" href="#/train?band=${b.key}" title="${b.blurb}">${b.label}</a>`)}</div></section>
    ${S.blunders.total ? html`<section class="panel row spread wrap" style="margin-top:18px"><div><h2>From your own games</h2><p class="muted" style="margin:4px 0 0">${plural(S.blunders.total, 'position')} where you went wrong, ready to try again. ${S.blunders.mastered} mastered.</p></div><a class="btn" href="#/train?theme=blunder">${icon('retry')} Practice my mistakes</a></section>` : ''}
    <div class="page-head" style="margin:30px 0 14px"><div><h2>Drills</h2><div class="sub">${totalPuz} positions checked by Stockfish. New levels unlock as you improve.</div></div></div>
    <div class="grid three drills">${S.themes.map((t) => html`<a class="drill panel" href="#/train?theme=${t.key}">
      <div class="row spread"><h3>${t.title}</h3><span class="chip ${t.level > 1 ? 'brass' : ''}" title="Harder puzzles unlock after every 6 correct answers">Level ${t.level}</span></div>
      <p class="muted">${t.blurb}</p>
      <div class="bartrack"><i style="width:${Math.round((t.seen / Math.max(1, t.total)) * 100)}%"></i></div>
      <div class="dim" style="font-size:13px">${t.seen} of ${t.total} tried${t.attempts ? ` · ${Math.round((t.correct / t.attempts) * 100)}% right` : ''}</div></a>`)}</div>`);
}

async function session(view, theme) {
  const S = await api.get(`/api/training/session?theme=${encodeURIComponent(theme)}`);
  if (!S.puzzles.length) {
    mount(view, html`<div class="page-head"><h1>Train</h1></div>${emptyState({ art: 'puzzle', title: 'Nothing to practice here yet', body: theme === 'blunder' ? 'Mistakes from your reviewed games turn into puzzles automatically. Review a few games first.' : 'You have finished everything available at your current level. Come back tomorrow for reviews.', action: html`<a class="btn primary" href="#/train">Back to training</a>` })}`);
    return;
  }
  const P = S.puzzles; let i = 0, right = 0, t0 = 0, hints = 0, board = null, answered = false, timer = null; const missed = [];
  const title = theme === 'mix' ? `Today's session` : theme === 'blunder' ? 'Your mistakes' : P[0].title;
  mount(view, html`
    <div class="page-head"><div><a class="muted" href="#/train">← Training</a><h1>${title}</h1></div><div class="dots" id="dots" aria-label="Progress"></div></div>
    <div class="train-grid">
      <div class="train-board"><div class="board-frame"><div id="tboard"></div></div></div>
      <div class="panel stack" id="tpanel" aria-live="polite"></div>
    </div>`);
  board = createBoard($('#tboard'), { orientation: 'white', animation: state.settings.pieceAnimation, onMove });
  const keyNext = (e) => { if ((e.key === 'Enter' || e.key === ' ') && answered && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName) && e.target.tagName !== 'BUTTON') { e.preventDefault(); next(); } };
  document.addEventListener('keydown', keyNext);

  const dots = () => mount($('#dots'), html`${P.map((p, k) => html`<i class="${k < i ? (p._ok ? 'ok' : 'bad') : k === i ? 'cur' : ''}"></i>`)}`);
  function show() {
    const p = P[i]; answered = false; hints = 0; t0 = Date.now(); dots();
    const turn = new Chess(p.fen).turn() === 'w' ? 'white' : 'black';
    const shapes = p.kind === 'choose' && p.move ? [arrow(p.move, 'line')] : [];
    board.show(p.fen, { orientation: turn, interactive: p.kind === 'move' ? turn : false, shapes, animate: false });
    const tag = p.source === 'blunder' ? 'From your games' : (p.title || '');
    mount($('#tpanel'), html`
      <div class="row spread"><span class="chip ${p.source === 'blunder' ? 'lilac' : ''}">${tag}</span><span class="dim">${i + 1} of ${P.length}${p.why && whyLabel[p.why] ? ' · ' + whyLabel[p.why] : ''}</span></div>
      <h2 class="prompt">${p.prompt}</h2>
      ${p.kind === 'choose' ? html`<div class="row" style="gap:10px"><button class="btn lg" data-choice="safe">${icon('shield')} Safe</button><button class="btn lg" data-choice="unsafe">${icon('alert')} Not safe</button></div>` : html`<p class="muted">Move a piece on the board.</p>`}
      <div id="hintbox"></div>
      <div class="row" style="gap:8px"><button class="btn ghost sm" id="hint">${icon('bulb')} Hint</button><button class="btn ghost sm" id="giveup">Show me</button></div>
      <details class="checklist"><summary>The four questions</summary><ol><li>What is my opponent threatening?</li><li>Are any of my pieces undefended?</li><li>What checks, captures and threats do I have?</li><li>Is my move safe?</li></ol></details>`);
  }
  async function submit(answer) {
    if (answered) return; answered = true;
    const p = P[i]; let r;
    try { r = await api.post('/api/training/answer', { puzzleId: p.id, answer, seconds: (Date.now() - t0) / 1000, hintsUsed: hints }); }
    catch (e) { answered = false; toast(e.message, 'err'); return; }
    p._ok = r.correct; if (r.correct) right++; else missed.push(p);
    if (r.correct) playLater('correct', p.kind === 'move' && answer ? 150 : 0); else if (answer) play('wrong');   // "Show me" is not a mistake, so no buzz
    const turn = new Chess(p.fen).turn() === 'w' ? 'white' : 'black';
    const sol = r.solution[0];
    if (r.correct && p.kind === 'move' && answer) { // show the position after the move you played
      const c = new Chess(p.fen); const mv = c.move({ from: answer.slice(0, 2), to: answer.slice(2, 4), promotion: answer[4] });
      board.show(c.fen(), { orientation: turn, lastMove: [mv.from, mv.to], interactive: false, shapes: [], animate: false });
      playMove(mv.san);
    } else board.show(p.fen, { orientation: turn, interactive: false, shapes: p.kind === 'choose' ? (p.move ? [arrow(p.move, 'line')] : []) : [arrow(sol, 'best')], animate: false });
    const first = answer && p.kind === 'move' ? answer : null;
    const lastP = i === P.length - 1;
    mount($('#tpanel'), html`
      <div class="verdict ${r.correct ? 'ok' : 'bad'}">${icon(r.correct ? 'check' : 'alert')}<b>${r.correct ? (hints ? 'Correct, with a hint' : 'Correct!') : answer ? 'Not quite' : 'Here is the answer'}</b></div>
      ${p.kind === 'choose' ? html`<p>${r.solution[0] === 'safe' ? 'This move is safe.' : 'This move is not safe.'}</p>` : html`<p class="muted">Best: <b class="ivory">${r.solutionSan.slice(0, 2).join(' or ')}</b>${r.played ? html` · you played ${r.played} in the game` : ''}</p>`}
      <p>${r.explain || ''}</p>
      ${r.simple ? html`<div class="well simple"><b>An easier good move:</b> ${r.simple.san}. ${r.simple.why}</div>` : ''}
      ${r.rule ? html`<p class="rule">${icon('bulb')} ${r.rule}</p>` : ''}
      <div class="row wrap" style="gap:8px">${r.line?.length > 1 && p.kind === 'move' ? html`<button class="btn sm" id="watch">${icon('retry')} Watch the line</button>` : ''}${r.gameId ? html`<a class="btn sm" href="#/review/${r.gameId}?ply=${r.ply}">${icon('arrow')} Open the game</a>` : ''}</div>
      <div class="row" style="gap:10px;margin-top:4px"><button class="btn primary lg" id="next" autofocus>${lastP ? 'Finish' : 'Next puzzle'}</button><span class="dim" style="font-size:13px">${r.correct ? `Comes back ${r.box >= 5 ? 'in a month' : r.due && r.box ? 'later' : 'soon'}` : 'Comes back again soon'}</span></div>`);
    dots(); $('#next')?.focus();
    $('#watch')?.addEventListener('click', () => playLine(p.fen, r.line, turn));
  }
  async function playLine(fen, ucis, turn) {
    const c = new Chess(fen); board.show(fen, { orientation: turn, interactive: false, animate: false });
    for (const u of ucis.slice(0, 6)) { await new Promise((r) => (timer = setTimeout(r, 900))); if (!$('#tboard')) return; let m; try { m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { return; } board.show(c.fen(), { lastMove: [m.from, m.to], orientation: turn, interactive: false, animate: true }); playMove(m.san); }
  }
  function onMove({ from, to, promotion }) { if (!answered && P[i].kind === 'move') submit(from + to + (promotion || '')); }
  function next() { if (i >= P.length - 1) return finish(); i++; show(); }
  async function finish() {
    document.removeEventListener('keydown', keyNext); i = P.length; dots();
    const T = await api.get('/api/training/summary');
    mount($('#tpanel'), html`<h2>${right === P.length ? 'Perfect session!' : right >= P.length / 2 ? 'Nice work.' : 'Good practice.'}</h2>
      <p class="muted">You solved ${right} of ${P.length}. ${missed.length ? 'The ones you missed will come back soon, that is how they stick.' : 'Everything came back right.'}</p>
      <div class="streak"><span class="flame">${icon('flame')}</span><div><b class="num">${T.streak}</b><span>${T.streak === 1 ? 'day' : 'days'} in a row</span></div></div>
      <div class="row wrap" style="gap:8px"><a class="btn primary" href="#/train">Back to training</a><a class="btn" href="#/progress">See my progress</a></div>`);
    board.show('8/8/8/8/8/8/8/8 w - - 0 1', { interactive: false, animate: false });
    $('#tboard').style.opacity = '.25';
  }
  const onClick = (e) => {
    const t = e.target;
    if (t.closest('[data-choice]')) return submit(t.closest('[data-choice]').dataset.choice);
    if (t.closest('#next')) return next();
    if (t.closest('#giveup')) return submit('');
    if (t.closest('#hint')) {
      const hs = P[i].hint?.length ? P[i].hint : ['Check what your opponent is threatening.']; const turn = new Chess(P[i].fen).turn() === 'w' ? 'white' : 'black';
      hints = Math.min(hints + 1, hs.length + 1);
      if (hints <= hs.length) $('#hintbox').innerHTML = `<div class="well hint">${hs.slice(0, hints).map((h) => `<p>${h.replace(/</g, '&lt;')}</p>`).join('')}</div>`;
      else toast('No more hints. Try your best move, or press "Show me".', 'info');
      void turn;
    }
  };
  view.addEventListener('click', onClick);   // #view is shared by every page: remove this when the page is left
  show();
  return { unmount() { view.removeEventListener('click', onClick); document.removeEventListener('keydown', keyNext); clearTimeout(timer); board?.destroy(); } };
}
