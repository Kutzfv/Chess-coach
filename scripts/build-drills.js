// Builds static-data/drills.json: generic training positions (nothing personal).
//   node scripts/build-drills.js            (takes a few minutes; Stockfish checks every position)
// Positions come from random games that start with a common opening. Cheap board-logic detectors
// find candidates, then Stockfish decides what the correct answers are. "Mate in one" is exact
// (chess.js says the move is checkmate), and basic checkmates are verified by Stockfish mate scores.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Chess } from 'chess.js';

process.env.CHESSCOACH_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-drills-'));
const { setSettings } = await import('../server/db.js');
const { engine } = await import('../server/engine.js');
const { boardMap, freeCaptures, hangingPieces, matesInOne, forkTargets, pinsAgainst, VAL, NAMES } = await import('../shared/boardlogic.js');
const { winPercent } = await import('../shared/scoring.js');
setSettings({ mode: 'lite' });

const QUOTA = { capture: 30, hanging: 30, safe: 36, mate1: 36, fork: 30, pin: 20, checkmate: 36 };
const only = process.argv[2]; // optional: build a single theme
let seed = 20250607; const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const OPENINGS = ['e4 e5 Nf3 Nc6 Bc4 Bc5', 'e4 e5 Nf3 Nc6 Bb5 a6', 'e4 c5 Nf3 d6 d4 cxd4', 'd4 d5 c4 e6 Nc3 Nf6', 'd4 Nf6 c4 g6 Nc3 Bg7', 'e4 e6 d4 d5 Nc3 Nf6', 'e4 c6 d4 d5 Nc3 dxe4', 'Nf3 d5 g3 Nf6 Bg2 e6', 'e4 d5 exd5 Qxd5 Nc3 Qa5', 'e4 e5 Nf3 Nf6 Nxe5 d6', 'd4 d5 Nf3 Nf6 Bf4 e6', 'c4 e5 Nc3 Nf6 Nf3 Nc6'];
function playout() {
  const c = new Chess(); for (const s of pick(OPENINGS).split(' ')) c.move(s);
  const out = []; const len = 8 + Math.floor(rnd() * 60);
  for (let i = 0; i < len && !c.isGameOver(); i++) {
    const ms = c.moves({ verbose: true }); const w = ms.map((m) => 1 + (m.captured ? 4 : 0) + (m.san.includes('+') ? 2 : 0));
    let r = rnd() * w.reduce((a, b) => a + b, 0), k = 0; while ((r -= w[k]) > 0) k++;
    c.move(ms[k]); if (!c.isGameOver()) out.push(c.fen());
  }
  return out;
}
const key = (fen) => fen.split(' ').slice(0, 4).join(' ');
const seen = new Set();
const moverWin = (line, turn) => (turn === 'w' ? winPercent(line.score) : 100 - winPercent(line.score));
const ana = (fen, multipv = 4, depth = 11) => engine.analyse(fen, { depth, multipv, movetime: 900, priority: 'interactive', useCache: false });
const uciMove = (m) => m.from + m.to + (m.promotion || '');
const san = (fen, uci) => { const c = new Chess(fen); return c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san; };
const name = (t) => NAMES[t];
const m_isCapture = (m) => !!m.captured;
function accepted(res, turn, tol = 5) { const best = moverWin(res.lines[0], turn); return res.lines.filter((l) => best - moverWin(l, turn) < tol).map((l) => l.pv[0]); }

const out = {}; const add = (theme, p) => { (out[theme] ||= []).push({ uid: `${theme}:${out[theme]?.length || 0}`, theme, ...p }); };
const full = (t) => (out[t]?.length || 0) >= QUOTA[t];
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ---- generators: each takes (fen, chess) and either adds a puzzle or does nothing
const GEN = {
  async capture(fen, c) {
    const fc = freeCaptures(c).filter((f) => f.net >= 3 && !c.isCheck()); if (!fc.length) return;
    const res = await ana(fen); if (res.lines.length < 2) return;
    const ok = accepted(res, c.turn()); const free = new Set(fc.map((f) => f.from + f.to));
    const sol = ok.filter((u) => free.has(u.slice(0, 4))); if (!sol.length || !free.has(res.lines[0].pv[0].slice(0, 4))) return;
    const top = fc[0]; const defended = hangingPieces(boardMap(c), c.turn() === 'w' ? 'b' : 'w').find((h) => h.square === top.to)?.undefended === false;
    add('capture', { fen, kind: 'move', solution: sol, line: res.lines[0].pv.slice(0, 4), difficulty: defended ? 2 : 1, prompt: `${c.turn() === 'w' ? 'White' : 'Black'} to move: win material.`, hint: ['Look for an enemy piece that nothing protects.', `Something can be captured on ${top.to}.`], explain: `Capturing the ${name(top.captured)} on ${top.to} with the ${name(top.piece)} wins material. Stockfish agrees it is the best idea here.`, rule: 'Before every move, look for enemy pieces that are undefended or worth more than the piece attacking them.' });
  },
  async hanging(fen, c) {
    const me = c.turn(); if (c.isCheck()) return;
    const h = hangingPieces(boardMap(c), me).filter((x) => VAL[x.type] >= 3); if (h.length !== 1) return;
    const res = await ana(fen, 5); if (res.lines.length < 3) return;
    const ok = accepted(res, me, 4); const best = moverWin(res.lines[0], me); const bad = res.lines.filter((l) => best - moverWin(l, me) >= 15);
    if (!ok.length || !bad.length || best < 30) return;
    add('hanging', { fen, kind: 'move', solution: ok, line: res.lines[0].pv.slice(0, 4), difficulty: h[0].undefended ? 1 : 2, prompt: `${me === 'w' ? 'White' : 'Black'} to move: one of your pieces is in danger. Make a safe move.`, hint: ['Which of your pieces can be captured right now?', `Your ${name(h[0].type)} on ${h[0].square} is under attack.`], explain: `The ${name(h[0].type)} on ${h[0].square} was attacked${h[0].undefended ? ' and nothing protected it' : ' and would lose material in an exchange'}. Moving it, protecting it, or making a bigger threat all work; leaving it does not.`, rule: 'Ask: what is my opponent threatening? Are any of my pieces undefended?' });
  },
  async safe(fen, c) {
    const me = c.turn(); const want = (out.safe?.length || 0) % 2 === 0 ? 'unsafe' : 'safe';
    const res = await ana(fen, 6); if (res.lines.length < 3) return; const best = moverWin(res.lines[0], me);
    const ms = shuffle(c.moves({ verbose: true }));
    for (const m of ms.slice(0, 14)) {
      const after = new Chess(fen); after.move(m); const hang = hangingPieces(boardMap(after), me).filter((x) => VAL[x.type] >= 3);
      if (want === 'unsafe') {
        if (!hang.length) continue;
        const r2 = await ana(after.fen(), 2, 10); if (!r2.lines.length) continue;
        const drop = best - (me === 'w' ? winPercent(r2.lines[0].score) : 100 - winPercent(r2.lines[0].score)); if (drop < 18) continue;
        const h = hang[0]; const att = h.attackers.map((s) => boardMap(after)[s]).sort((a, b) => VAL[a.type] - VAL[b.type])[0];
        return add('safe', { fen, kind: 'choose', move: uciMove(m), moveSan: m.san, solution: ['unsafe'], line: r2.lines[0].pv.slice(0, 3), difficulty: h.undefended ? 1 : 2, prompt: `${me === 'w' ? 'White' : 'Black'} is thinking of playing ${m.san}. Is that move safe?`, hint: ['After the move, check what your opponent can capture.', 'Are all of your pieces protected afterwards?'], explain: `Not safe. After ${m.san} your ${name(h.type)} on ${h.square} can be taken by the ${name(att.type)}${h.undefended ? ' and nothing protects it' : ' and the exchange loses material'}. Stockfish wants ${san(fen, res.lines[0].pv[0])} instead.`, rule: 'Is my move safe? Check what it leaves hanging before you play it.' });
      } else {
        if (hang.length || best - moverWin(res.lines.find((l) => l.pv[0] === uciMove(m)) || { score: { type: 'cp', value: -9999 } }, me) > 3) continue;
        return add('safe', { fen, kind: 'choose', move: uciMove(m), moveSan: m.san, solution: ['safe'], line: res.lines.find((l) => l.pv[0] === uciMove(m)).pv.slice(0, 3), difficulty: 2, prompt: `${me === 'w' ? 'White' : 'Black'} is thinking of playing ${m.san}. Is that move safe?`, hint: ['After the move, check what your opponent can capture.', 'Are all of your pieces protected afterwards?'], explain: `Yes, it is safe. After ${m.san} nothing of yours can be captured for free, and Stockfish rates it among the best moves here.`, rule: 'Is my move safe? Check what it leaves hanging before you play it.' });
      }
    }
  },
  async mate1(fen, c) {
    const ms = matesInOne(c); if (!ms.length || ms.length > 3) return;
    const m = ms[0]; const diff = m.promotion || m.flags.includes('e') ? 3 : 'qr'.includes(m.piece) ? 1 : 2;
    add('mate1', { fen, kind: 'move', solution: ms.map(uciMove), line: [uciMove(m)], difficulty: diff, prompt: `${c.turn() === 'w' ? 'White' : 'Black'} to move: checkmate in one.`, hint: ['Look at every check. Does one leave the king with no escape?', `The ${name(m.piece)} can give mate.`], explain: `${m.san} is checkmate: the king is attacked and has no safe square, and nothing can block or capture the checking piece.`, rule: 'Always look at your checks first, one of them might be mate.' });
  },
  async fork(fen, c) {
    const me = c.turn(); const forks = c.moves({ verbose: true }).map((m) => ({ m, f: forkTargets(c, m) })).filter((x) => x.f && x.f.safe && !m_isCapture(x.m) && x.f.targets.reduce((a, t) => a + VAL[t.type], 0) >= 8 && x.f.targets.some((t) => VAL[t.type] >= 3)); if (!forks.length) return;
    const res = await ana(fen); if (res.lines.length < 2) return; const best = moverWin(res.lines[0], me); if (best < 68) return;
    const ok = accepted(res, me); const hit = forks.find((x) => ok.includes(uciMove(x.m))); if (!hit || !forks.some((x) => uciMove(x.m) === res.lines[0].pv[0])) return;
    const f = hit.f; const tg = f.targets.map((t) => `${name(t.type)} on ${t.square}`);
    add('fork', { fen, kind: 'move', solution: ok, line: res.lines[0].pv.slice(0, 4), difficulty: f.piece === 'n' ? (f.targets.some((t) => 'kq'.includes(t.type)) ? 1 : 2) : 3, prompt: `${me === 'w' ? 'White' : 'Black'} to move: find the fork.`, hint: ['A fork is one piece attacking two things at once.', `Try moving your ${name(f.piece)}.`], explain: `${hit.m.san} forks the ${tg.length > 2 ? tg.slice(0, -1).join(', the ') + ' and the ' + tg[tg.length - 1] : tg.join(' and the ')}. The opponent can only save one of them. Stockfish confirms this is the strongest move.`, rule: 'Look for squares where one piece can attack two things at once.' });
  },
  async pin(fen, c) {
    const me = c.turn(), opp = me === 'w' ? 'b' : 'w'; const before = new Set(pinsAgainst(boardMap(c), opp).map((p) => p.pinner + p.pinned));
    const cands = c.moves({ verbose: true }).filter((m) => !m.captured).map((m) => { const a = new Chess(fen); a.move(m); const np = pinsAgainst(boardMap(a), opp).filter((p) => p.pinner === m.to && !before.has(p.pinner + p.pinned)); return { m, np }; }).filter((x) => x.np.length && !hangingPieces(boardMap((() => { const a = new Chess(fen); a.move(x.m); return a; })()), me).some((h) => h.square === x.m.to)); if (!cands.length) return;
    const res = await ana(fen, 3, 12); if (res.lines.length < 2) return; const best = moverWin(res.lines[0], me);
    const hit = cands.find((x) => uciMove(x.m) === res.lines[0].pv[0]); if (!hit || best < 60 || best - moverWin(res.lines[1], me) < 6) return;
    const p = hit.np[0];
    add('pin', { fen, kind: 'move', solution: [uciMove(hit.m)], line: res.lines[0].pv.slice(0, 4), difficulty: p.absolute ? 2 : 3, prompt: `${me === 'w' ? 'White' : 'Black'} to move: look for a pin.`, hint: ['A pin freezes a piece because moving it would expose something more valuable behind it.', `Your ${name(hit.m.piece)} can attack a piece that has something valuable behind it.`], explain: `${hit.m.san} pins the ${name(p.pinnedType)} on ${p.pinned} against the ${name(p.toType)} on ${p.to}${p.absolute ? ' (it cannot legally move)' : ' (moving it would lose the more valuable piece)'}. Stockfish says this is clearly the best move, giving you about ${Math.round(best)}% winning chances.`, rule: 'A pinned piece is a weak piece: attack it again.' });
  },
};
async function posGen(theme) {
  let guard = 0;
  while (!full(theme) && guard++ < 4000) {
    for (const fen of shuffle(playout()).slice(0, 12)) {
      if (full(theme)) break; const k = key(fen); if (seen.has(theme + k)) continue; seen.add(theme + k);
      const c = new Chess(fen); if (c.isGameOver()) continue;
      try { await GEN[theme](fen, c); } catch (e) { console.error(theme, e.message); }
    }
    if (guard % 25 === 0) log(theme, out[theme]?.length || 0, '/', QUOTA[theme]);
  }
}

// ---- basic checkmates: random K+Q / K+R / K+RR vs K, mate in 1-3 checked by Stockfish
async function checkmates() {
  const sets = [['Q'], ['R'], ['R', 'R'], ['Q', 'R']]; let guard = 0; const sqs = [...'abcdefgh'].flatMap((f) => [...'12345678'].map((r) => f + r));
  while (!full('checkmate') && guard++ < 6000) {
    const free = shuffle([...sqs]); const place = {}; const wk = free.pop(), bk = free.pop();
    if (Math.abs(wk.charCodeAt(0) - bk.charCodeAt(0)) <= 1 && Math.abs(wk[1] - bk[1]) <= 1) continue;
    place[wk] = 'K'; place[bk] = 'k'; for (const p of pick(sets)) place[free.pop()] = p;
    const rows = []; for (let r = 8; r >= 1; r--) { let s = '', e = 0; for (const f of 'abcdefgh') { const p = place[f + r]; if (p) { if (e) s += e; e = 0; s += p; } else e++; } rows.push(s + (e || '')); }
    const fen = `${rows.join('/')} w - - 0 1`; let c; try { c = new Chess(fen); } catch { continue; }
    if (c.isGameOver()) continue; const bkC = new Chess(fen.replace(' w ', ' b ')); if (bkC.isCheck() && false) continue;
    let res; try { res = await ana(fen, 3, 14); } catch { continue; }
    const mates = res.lines.filter((l) => l.score.type === 'mate' && l.score.value > 0 && l.score.value <= 3); if (!mates.length) continue;
    const n = Math.min(...mates.map((l) => l.score.value)); const sol = mates.filter((l) => l.score.value === n).map((l) => l.pv[0]);
    if (res.lines[0].score.value !== n && !(res.lines[0].score.type === 'mate' && res.lines[0].score.value === n)) continue;
    const key2 = `${n}`; const have = (out.checkmate || []).filter((p) => p.data_n === n).length; if (have >= (n === 1 ? 8 : n === 2 ? 16 : 12)) continue;
    const pieces = Object.values(place).filter((p) => p !== 'K' && p !== 'k').map((p) => ({ Q: 'queen', R: 'rook' }[p])).join(' + ');
    add('checkmate', { fen, data_n: n, kind: 'move', solution: sol, line: res.lines[0].pv.slice(0, n * 2 - 1), difficulty: n, prompt: `White to move: checkmate in ${n}${n === 1 ? '' : ' moves'}. (King and ${pieces} against a lone king.)`, hint: ['Think about taking away the enemy king\'s squares one by one.', n === 1 ? 'Which check leaves no escape?' : 'Look for a move that boxes the king in without giving it any room.'], explain: `Stockfish finds checkmate in ${n}. The first move is ${san(fen, sol[0])}: it restricts the king so that the next move delivers mate.`, rule: 'Basic mates: use your pieces to shrink the box around the enemy king, then check.' });
    void key2;
  }
}

const themes = only ? [only] : Object.keys(QUOTA);
for (const t of themes) { log('building', t); if (t === 'checkmate') await checkmates(); else await posGen(t); log(t, 'done:', out[t]?.length || 0); }
for (const arr of Object.values(out)) for (const p of arr) delete p.data_n;
const file = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'static-data', 'drills.json');
let merged = out;
if (only && fs.existsSync(file)) { merged = JSON.parse(fs.readFileSync(file, 'utf8')).themes; merged[only] = out[only]; }
fs.writeFileSync(file, JSON.stringify({ generated: 'scripts/build-drills.js', engine: 'Stockfish 19 (WASM)', themes: merged }, null, 1));
log('wrote', file, Object.fromEntries(Object.entries(merged).map(([k, v]) => [k, v.length])));
engine.shutdown(); process.exit(0);
