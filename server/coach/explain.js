// Plain-English explanations WITHOUT any AI.
// Every claim is anchored in evidence: either the board (a piece really is
// undefended) or a Stockfish line (the engine really wins material/mate this way).
// If no reason can be verified, we say so and show the better line instead of inventing one.
import { Chess } from 'chess.js';
import { boardMap, hangingPieces, freeCaptures, forkTargets, pinsAgainst, lineMaterial, attackersOf, see, kingFacts, NAMES, VAL } from '../../shared/boardlogic.js';
import { uciLineToSan } from '../engine.js';

const BAD = ['inaccuracy', 'mistake', 'blunder'];
const pick = (arr, seed) => arr[Math.abs(seed) % arr.length];
const A = (t) => (t === 'a' ? 'an' : 'a');
const nm = (t) => NAMES[t];
const verbose = (fen, uci) => { try { const c = new Chess(fen); return c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return null; } };
const moverScore = (score, color) => (color === 'white' ? score.value : -score.value);
const wholeLine = (san, from = 0) => san.slice(from, from + 6).join(' ');

/** Which training drill matches a theme. */
export const THEME_DRILL = {
  hung_piece: 'hanging', moved_into_attack: 'hanging', ignored_threat: 'hanging', exposed_piece: 'hanging', bad_capture: 'hanging',
  missed_capture: 'hanging', missed_mate: 'mate1', allowed_mate: 'safe', missed_fork: 'fork', allowed_fork: 'fork',
  missed_pin: 'pin', walked_into_pin: 'pin', unsafe_king: 'safe', missed_tactic: 'fork', opening_principle: null, unclear: null,
};
export const THEME_TITLE = {
  hung_piece: 'Leaving pieces hanging', moved_into_attack: 'Moving pieces into attack', ignored_threat: 'Missing your opponent\'s threats', exposed_piece: 'Leaving pieces unprotected',
  bad_capture: 'Grabbing material that costs more', missed_capture: 'Missing free captures', missed_mate: 'Missing checkmates', allowed_mate: 'Allowing checkmate',
  missed_fork: 'Missing forks', allowed_fork: 'Walking into forks', missed_pin: 'Missing pins', walked_into_pin: 'Walking into pins', unsafe_king: 'Unsafe king moves',
  missed_tactic: 'Missing short tactics', opening_principle: 'Opening principles', unclear: 'Positional slips',
};
const RULE = {
  hung: ['Before you move, ask: "Is the square I am moving to safe? What attacks it and what protects it?"', 'Safety check: look at every enemy piece and ask "can it take what I just moved?"', 'A piece nobody protects is a free gift. Count attackers and defenders before you move.'],
  threat: ['Each turn, first ask: "What is my opponent threatening?" Their last move often attacks something.', 'Look at the square your opponent just moved to. What does that piece attack now?'],
  capture: ['Before moving, look at your captures. Is any enemy piece undefended? Free pieces win games.', 'Checks, captures, threats, in that order: look at every capture before you decide.'],
  mate: ['Always look for checks first. Some checks end the game on the spot.', 'Ask "can I give check?" every move. Check each one: can the king escape?'],
  fork: ['A fork attacks two things at once. Knights are the best forkers: look for squares that hit two pieces.', 'Look for one move that attacks two things at once. The opponent can only save one.'],
  pin: ['A pinned piece can\'t move without exposing something bigger behind it. Aim at pinned pieces.', 'Look along lines: when a piece stands in front of the king or queen, it is stuck.'],
  king: ['Keep your king tucked away and castle early. Moving the king by hand usually walks into trouble.', 'Ask: "Does this move make my king safer or less safe?"'],
  open: ['In the opening: develop knights and bishops, fight for the center, castle, and avoid moving the same piece twice.', 'Move each piece once to a good square, then castle. Don\'t bring the queen out early.'],
  safe: ['Is my move safe? Check what your opponent can do right after it.'],
};

function summarizeLine(san) { return san.length ? wholeLine(san) : ''; }

/** Build an explanation for one row (a move that lost winning chances). */
function explainRow(r, ctx) {
  const seed = ctx.game.id * 31 + r.ply;
  const color = r.color[0], oppC = color === 'w' ? 'b' : 'w';
  const chessB = new Chess(r.fenBefore);
  const mapB = boardMap(chessB);
  const played = verbose(r.fenBefore, r.uci);
  const best = r.bestUci ? verbose(r.fenBefore, r.bestUci) : null;
  if (!played || !best) return null;
  const chessA = new Chess(r.fenAfter);
  const mapA = boardMap(chessA);
  const bestLines = r.linesBefore || [];
  const bestSan = uciLineToSan(r.fenBefore, bestLines[0]?.pv || [r.bestUci], 8);
  const refSan = uciLineToSan(r.fenAfter, r.pvAfter || [], 6);
  const sc = moverScore(r.evalBefore, r.color);
  const moverHadMate = r.evalBefore.type === 'mate' && sc > 0;
  const moverGetsMated = r.evalAfter.type === 'mate' && moverScore(r.evalAfter, r.color) < 0;
  const ex = { theme: 'unclear', severity: r.label, body: [], bestLine: bestSan, evidence: {} };
  const bestPhrase = `${best.san}`;
  const pv = r.pvAfter || [];
  let refut = pv.length ? lineMaterial(r.fenAfter, pv, 4) : { gain: 0, settled: true };
  if (refut.gain < 2 && r.winLoss >= 10 && pv.length > 4) refut = lineMaterial(r.fenAfter, pv, 6); // look a little deeper for slower tactics
  const firstRef = pv[0] ? verbose(r.fenAfter, pv[0]) : null;
  const bestMat = lineMaterial(r.fenBefore, bestLines[0]?.pv || [r.bestUci], 4);

  // 1) a forced mate was available
  if (moverHadMate && Math.abs(r.evalBefore.value) <= 5) {
    const n = Math.abs(r.evalBefore.value);
    ex.theme = 'missed_mate'; ex.evidence = { mateIn: n };
    ex.headline = n === 1 ? 'You missed checkmate in one' : `You missed a forced checkmate in ${n}`;
    ex.body = [n === 1 ? pick([`${bestPhrase} would have ended the game right here.`, `There was a checkmate on the board: ${bestPhrase}.`], seed) : pick([`Stockfish sees a forced checkmate in ${n}, starting with ${bestPhrase}.`, `${bestPhrase} starts a forced checkmate in ${n} moves.`], seed)];
    ex.why = `The line is: ${summarizeLine(bestSan)}.`;
    ex.rule = pick(RULE.mate, seed); ex.hint = ['Look for a check. Can any check leave the king with no escape?'];
  }
  // 2) the move allowed a forced mate
  else if (moverGetsMated && Math.abs(r.evalAfter.value) <= 4) {
    const n = Math.abs(r.evalAfter.value);
    ex.theme = 'allowed_mate'; ex.evidence = { mateIn: n };
    const kf = kingFacts(r.fenAfter, color);
    ex.headline = n === 1 ? 'This move allows checkmate in one' : `This move allows a forced checkmate in ${n}`;
    ex.body = [`After ${r.san}, ${refSan.length ? `${refSan[0]} starts a forced checkmate` : 'your opponent has a forced checkmate'}${refSan.length ? ` (${summarizeLine(refSan)})` : ''}.`];
    if (kf.onHomeRank && kf.shield >= 2) ex.body.push('Your king is boxed in by its own pawns, so a rook or queen on the back row can finish the game ("back-rank mate").');
    ex.why = `${bestPhrase} keeps you safe.`; ex.rule = pick(RULE.safe, seed); ex.hint = ['Before you move, check every check your opponent could give next.'];
  }
  // 3) material is lost in the engine's reply
  else if (refut.gain >= 2 && firstRef) {
    const cap = firstRef.captured;
    const capSq = firstRef.to;
    const fk = !cap ? forkTargets(chessA, firstRef) : null;
    if (cap && capSq === played.to) {
      const moved = nm(played.piece);
      const hang = hangingPieces(mapA, color).find((h) => h.square === played.to);
      ex.theme = played.captured ? 'bad_capture' : 'moved_into_attack';
      ex.evidence = { piece: played.piece, square: played.to, attacker: firstRef.from, undefended: hang?.undefended ?? null };
      if (played.captured) {
        ex.headline = `Taking the ${nm(played.captured)} cost you more than it gained`;
        ex.body = [`After ${r.san}, ${A(moved[0])} ${moved} on ${played.to} can be taken by ${firstRef.san}${hang?.undefended ? ', and nothing protects it' : ''}. You win a ${nm(played.captured)} but lose a ${moved}.`];
      } else {
        ex.headline = hang?.undefended ? `Your ${moved} on ${played.to} is hanging` : `Your ${moved} can be captured on ${played.to}`;
        ex.body = [pick([
          `After ${r.san}, your opponent can simply play ${firstRef.san} and win your ${moved}${hang?.undefended ? ' because nothing protects it' : ''}.`,
          `${A(moved[0]).toUpperCase()} ${moved} moved to ${played.to}, where it can be captured by ${firstRef.san}${hang?.undefended ? ' with no recapture' : ''}.`,
          `Moving the ${moved} to ${played.to} puts it where ${firstRef.san} takes it${hang?.undefended ? ' for free' : ' and wins material'}.`], seed)];
      }
      ex.why = `${bestPhrase} doesn't lose anything${bestMat.gain >= 1 ? ' and wins material' : ''}.`;
      ex.rule = pick(RULE.hung, seed); ex.hint = ['Check the square you are moving to: can an enemy piece capture there?'];
    } else if (cap) {
      const piece = firstRef.captured; const wasHang = hangingPieces(mapB, color).some((h) => h.square === capSq);
      ex.theme = wasHang ? 'ignored_threat' : 'exposed_piece';
      ex.evidence = { piece, square: capSq, attacker: firstRef.from };
      ex.headline = wasHang ? `You left your ${nm(piece)} on ${capSq} hanging` : `This move left your ${nm(piece)} on ${capSq} unprotected`;
      ex.body = [wasHang
        ? pick([`Your ${nm(piece)} on ${capSq} was already under attack. ${r.san} didn't deal with it, so ${firstRef.san} wins it.`, `Your opponent was threatening your ${nm(piece)} on ${capSq}, and ${r.san} ignored the threat: ${firstRef.san} follows.`], seed)
        : `After ${r.san}, your ${nm(piece)} on ${capSq} can be captured by ${firstRef.san}. Your move took away its protection or opened a line to it.`];
      ex.why = `${bestPhrase} ${wasHang ? 'saves the piece or fights back' : 'keeps everything protected'}.`;
      ex.rule = pick(wasHang ? RULE.threat : RULE.hung, seed); ex.hint = ['What is your opponent threatening right now? Check each of your pieces: is it attacked and not defended?'];
    } else if (fk) {
      ex.theme = 'allowed_fork'; ex.evidence = { piece: fk.piece, square: fk.square };
      ex.headline = `Your opponent can fork you with ${firstRef.san}`;
      ex.body = [`After ${r.san}, ${firstRef.san} attacks ${fk.targets.map((t) => `your ${nm(t.type)} on ${t.square}`).join(' and ')} at the same time. You can only save one.`];
      ex.why = `${bestPhrase} avoids the fork.`; ex.rule = pick(RULE.fork, seed); ex.hint = ['Does your opponent have a move that attacks two of your pieces at once?'];
    }
  }
  // 4) the best move would have won material, but we didn't play it
  if (ex.theme === 'unclear' && bestMat.gain >= 2) {
    const free = freeCaptures(chessB);
    const fk = forkTargets(chessB, best);
    const pinsAfter = (() => { const c = new Chess(r.fenBefore); try { c.move(best.san); } catch { return []; } return pinsAgainst(boardMap(c), oppC); })();
    if (best.captured && (free.some((f) => f.from === best.from && f.to === best.to) || free[0])) {
      const f = free.find((x) => x.from === best.from && x.to === best.to) || free[0];
      const hang = mapB[f.to] && attackersOf(mapB, f.to, oppC).length === 0;
      ex.theme = 'missed_capture'; ex.evidence = { piece: f.captured, square: f.to };
      ex.headline = hang ? `You could have won a free ${nm(f.captured)}` : `You could have won material with ${f.san}`;
      ex.body = [hang ? pick([`The ${nm(f.captured)} on ${f.to} wasn't protected: ${f.san} just takes it.`, `${f.san} wins a ${nm(f.captured)} for free. Nothing protects it.`], seed) : `${f.san} wins a ${nm(f.captured)} and comes out ahead after the trades.`];
      ex.why = `Stockfish's line: ${summarizeLine(bestSan)}.`; ex.rule = pick(RULE.capture, seed); ex.hint = ['Do you have any captures? Is one of your opponent\'s pieces not protected?'];
    } else if (fk && fk.safe) {
      ex.theme = 'missed_fork'; ex.evidence = { piece: fk.piece, square: fk.square };
      ex.headline = `You missed a fork with ${best.san}`;
      ex.body = [`${best.san} attacks ${fk.targets.map((t) => `the ${nm(t.type)} on ${t.square}`).join(' and ')} at once. Your opponent can only save one.`];
      ex.why = `Stockfish's line: ${summarizeLine(bestSan)}.`; ex.rule = pick(RULE.fork, seed); ex.hint = ['Is there a square where one piece would attack two enemy pieces?'];
    } else if (pinsAfter.some((p) => p.pinner === best.to)) {
      const p = pinsAfter.find((x) => x.pinner === best.to);
      ex.theme = 'missed_pin'; ex.evidence = { piece: p.pinnedType, square: p.pinned };
      ex.headline = `You missed a pin with ${best.san}`;
      ex.body = [`${best.san} pins the ${nm(p.pinnedType)} on ${p.pinned} to the ${nm(p.toType)} behind it, so it can't move without losing something bigger.`];
      ex.why = `Stockfish's line: ${summarizeLine(bestSan)}.`; ex.rule = pick(RULE.pin, seed); ex.hint = ['Look along the lines: is any enemy piece standing in front of something more valuable?'];
    } else {
      ex.theme = 'missed_tactic'; ex.evidence = { gain: bestMat.gain };
      ex.headline = 'There was a tactic winning material here';
      ex.body = [`Stockfish found a short sequence that wins material: ${summarizeLine(bestSan)}.`];
      ex.why = 'Looking at your checks and captures first would have led you there.'; ex.rule = pick(RULE.capture, seed); ex.hint = ['Look at all your checks, captures and threats before choosing a quiet move.'];
    }
  }
  // 5) king safety
  if (ex.theme === 'unclear' && played.piece === 'k' && !/O-O/.test(played.san) && r.phase !== 'endgame') {
    ex.theme = 'unsafe_king'; ex.evidence = { square: played.to };
    ex.headline = 'Moving the king by hand left it exposed';
    ex.body = [`${r.san} walked the king out. Castling would have tucked it away instead. ${bestPhrase} was safer.`];
    ex.why = `Stockfish prefers ${bestPhrase}.`; ex.rule = pick(RULE.king, seed); ex.hint = ['Is your king safer or less safe after this move?'];
  }
  // 6) opening principles (only checkable facts, only in the opening)
  if (ex.theme === 'unclear' && r.phase === 'opening') {
    const facts = openingFacts(r, ctx);
    if (facts) { ex.theme = 'opening_principle'; ex.headline = facts.headline; ex.body = [facts.text, `Stockfish preferred ${bestPhrase}.`]; ex.rule = pick(RULE.open, seed); ex.hint = ['Which pieces are still at home? Can you develop one or castle?']; }
  }
  // 7) nothing verifiable: be honest
  if (ex.theme === 'unclear') {
    const ev = (sc) => { const v = moverScore(sc, r.color); return sc.type === 'mate' ? (v > 0 ? 'a forced win' : 'a forced loss') : (v >= 0 ? '+' : '−') + (Math.abs(v) / 100).toFixed(1); };
    ex.headline = 'A stronger move was available';
    ex.body = [`Stockfish prefers ${bestPhrase} here. I can't name a single simple reason I'd stand behind, so have a look at the better line to see the idea.`, `From your side, Stockfish's score went from ${ev(r.evalBefore)} to ${ev(r.evalAfter)}.`];
    ex.why = bestSan.length > 1 ? `The engine's line: ${summarizeLine(bestSan)}.` : null; ex.rule = null; ex.hint = ['Think about piece activity: can a piece go somewhere more useful or more central?'];
  }
  ex.simple = simpleAlternative(r, played, best, mapB, chessB);
  return ex;
}

function openingFacts(r, ctx) {
  const c = r.color[0]; const mv = ctx.rows.filter((x) => x.color === r.color && x.ply < r.ply);
  const chess = new Chess(r.fenBefore); const map = boardMap(chess);
  const played = verbose(r.fenBefore, r.uci); if (!played) return null;
  if (played.piece === 'q' && mv.length <= 5) { const minorsHome = Object.values(map).filter((p) => p.color === c && (p.type === 'n' || p.type === 'b') && p.square[1] === (c === 'w' ? '1' : '8')).length; if (minorsHome >= 2) return { headline: 'The queen came out too early', text: `With ${minorsHome} minor pieces still at home, ${r.san} brings the queen out where it can be chased around.` }; }
  const prevSame = mv.filter((x) => x.uci.slice(2, 4) === played.from).length;
  if (prevSame >= 1 && played.piece !== 'p' && played.piece !== 'k' && !played.captured) return { headline: `Moving the same ${nm(played.piece)} again`, text: `This ${nm(played.piece)} already moved earlier, while other pieces are still at home.` };
  if (played.piece === 'n' && /^[ah]$/.test(played.to[0]) && !played.captured) return { headline: 'A knight on the edge is a weak knight', text: `A knight on ${played.to} attacks fewer squares than in the center.` };
  return null;
}

/** A simple, safe, Stockfish-approved alternative when the best move is hard to find. */
function simpleAlternative(r, played, best, mapB, chessB) {
  const isSimple = (mv) => mv.captured || mv.san.includes('+') || /O-O/.test(mv.san) || (r.phase === 'opening' && (mv.piece === 'n' || mv.piece === 'b') && mv.from[1] === (mv.color === 'w' ? '1' : '8'));
  if (isSimple(best)) return null;
  const bestWin = r.winBefore;
  for (const l of r.linesBefore.slice(1)) {
    const mv = verbose(r.fenBefore, l.pv[0]); if (!mv || mv.san === played.san) continue;
    const win = r.color === 'white' ? winFrom(l.score) : 100 - winFrom(l.score);
    if (bestWin - win > 5 || !isSimple(mv)) continue;
    const after = boardMap(mv.after);
    if (hangingPieces(after, r.color[0]).some((h) => h.square === mv.to)) continue;
    return { uci: l.pv[0], san: mv.san, why: `Stockfish rates it almost as good as ${best.san}, and it's easy to see why it works.` };
  }
  return null;
}
import { winPercent } from '../../shared/scoring.js';
const winFrom = (score) => winPercent(score);

/** Explain every bad move by the player (or both sides if the player is unknown). */
export function explainMoves({ game, parsed, rows, mine }) {
  const ctx = { game, rows };
  const byPly = {};
  for (const r of rows) {
    const mineMove = !mine || r.color === mine;
    if (!BAD.includes(r.label)) continue;
    try {
      if (mineMove) { const e = explainRow(r, ctx); if (e) byPly[r.ply] = e; }
      else {
        const bm = r.bestUci ? verbose(r.fenBefore, r.bestUci) : null;
        byPly[r.ply] = { theme: 'opponent_slip', severity: r.label, headline: 'Your opponent slipped here', body: [`${r.san} wasn't their best. ${bm ? `Stockfish preferred ${bm.san}.` : ''} Did you spot the chance? Check your next move for something to attack.`] };
      }
    } catch (e) { console.warn('explain failed for ply', r.ply, e.stack.split('\n').slice(0,3).join(' | ')); }
  }
  // praise: free pieces taken / mates delivered by the player
  for (const r of rows) {
    if ((mine && r.color !== mine) || BAD.includes(r.label) || byPly[r.ply]) continue;
    const v = verbose(r.fenBefore, r.uci); if (!v) continue;
    if (v.san.endsWith('#')) byPly[r.ply] = { theme: 'praise_mate', headline: 'Checkmate!', body: ['You finished the game with a checkmate. Great job spotting it.'] };
    else if (v.captured && r.label === 'best' && VAL[v.captured] >= 3 && attackersOf(boardMap(r.fenBefore), v.to, r.color === 'white' ? 'b' : 'w').length === 0) byPly[r.ply] = { theme: 'praise_free', evidence: { piece: v.captured }, headline: `You took a free ${nm(v.captured)}`, body: [`You noticed the ${nm(v.captured)} on ${v.to} wasn't protected and took it. That's exactly the habit to keep.`] };
  }
  return { byPly, lessons: buildLessons({ game, rows, mine, byPly }) };
}

function buildLessons({ game, rows, mine, byPly }) {
  const my = rows.filter((r) => !mine || r.color === mine);
  const bad = my.filter((r) => BAD.includes(r.label));
  const themes = {};
  for (const r of bad) { const e = byPly[r.ply]; if (e && e.theme !== 'unclear' && e.theme !== 'opponent_slip') (themes[e.theme] ||= []).push(r.ply); }
  const lessons = [];
  const ranked = Object.entries(themes).sort((a, b) => b[1].length - a[1].length || a[1][0] - b[1][0]);
  for (const [t, plies] of ranked.slice(0, 3)) lessons.push(`${THEME_TITLE[t]}: ${plies.length === 1 ? `move ${Math.ceil(plies[0] / 2)}` : `moves ${plies.map((p) => Math.ceil(p / 2)).join(', ')}`}.`);
  const unclear = bad.filter((r) => byPly[r.ply]?.theme === 'unclear').length;
  if (unclear && lessons.length < 3) lessons.push(`${unclear} ${unclear === 1 ? 'move was' : 'moves were'} weaker than Stockfish's choice for reasons that are hard to put into one rule. Look at the better lines.`);
  if (!bad.length) lessons.push('No inaccuracies, mistakes or blunders. Nothing to fix in this game.');

  // one thing done well, always a true statement
  const praise = my.map((r) => byPly[r.ply]).filter((e) => e?.theme?.startsWith('praise'));
  let streak = 0, best = 0; for (const r of my) { if (BAD.includes(r.label)) streak = 0; else best = Math.max(best, ++streak); }
  const opening = my.filter((r) => r.phase === 'opening'); const openAcc = opening.length >= 5 ? opening.reduce((a, r) => a + r.accuracy, 0) / opening.length : null;
  const bestCount = my.filter((r) => r.label === 'best').length;
  let did_well;
  if (praise.some((e) => e.theme === 'praise_mate')) did_well = 'You delivered checkmate. Spotting a mate under pressure is a real skill.';
  else if (praise.length) did_well = `${praise[0].headline}. You looked at the whole board instead of just your own pieces.`;
  else if (!bad.length) did_well = 'A clean game: no inaccuracies at all.';
  else if (best >= 8) did_well = `You played ${best} moves in a row without a slip. Keeping that focus for the whole game is the goal.`;
  else if (openAcc != null && openAcc >= 90) did_well = `Your opening was accurate (${openAcc.toFixed(0)}%). You got a healthy position out of the first moves.`;
  else did_well = `You found the engine's top move ${bestCount} ${bestCount === 1 ? 'time' : 'times'} (out of ${my.length} moves).`;

  let practice;
  if (ranked.length) { const t = ranked[0][0]; const d = THEME_DRILL[t]; practice = `${THEME_TITLE[t]}. ${pick(RULE[{ hung_piece: 'hung', moved_into_attack: 'hung', bad_capture: 'hung', exposed_piece: 'hung', ignored_threat: 'threat', missed_capture: 'capture', missed_tactic: 'capture', missed_mate: 'mate', allowed_mate: 'safe', missed_fork: 'fork', allowed_fork: 'fork', missed_pin: 'pin', walked_into_pin: 'pin', unsafe_king: 'king', opening_principle: 'open' }[t] || 'safe'], game.id)}${d ? ' A drill for this is waiting in Train.' : ''}`; }
  else if (bad.length) practice = 'Before every move, take a breath and ask the four checklist questions. Your slips this game were subtle ones, so slowing down is the best fix.';
  else practice = 'Keep doing what you are doing. Try a slightly stronger opponent to keep improving.';
  return { did_well, lessons, practice, themes: Object.fromEntries(Object.entries(themes).map(([k, v]) => [k, v])) };
}
