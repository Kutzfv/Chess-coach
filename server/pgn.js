// PGN reading: split files into games, read headers, replay moves with chess.js
// (so only legal games are accepted), read [%clk] clock comments and work out
// the result / how the game ended.
import { Chess } from 'chess.js';
import crypto from 'node:crypto';

export class PgnError extends Error {}

/** Split text that may contain several games into separate PGN strings. */
export function splitPgn(text) {
  const t = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const parts = [];
  let cur = [];
  let sawMoves = false;
  for (const line of t.split('\n')) {
    const isHeader = /^\s*\[\w+\s+".*"\]\s*$/.test(line);
    if (isHeader && sawMoves) { parts.push(cur.join('\n')); cur = []; sawMoves = false; }
    cur.push(line);
    if (!isHeader && line.trim() && !line.trim().startsWith('%')) sawMoves = true;
  }
  if (cur.join('').trim()) parts.push(cur.join('\n'));
  return parts.map((p) => p.trim()).filter((p) => /\[\w+\s+"/.test(p) || /\b1\.\s*\S/.test(p));
}

export function readHeaders(pgn) {
  const h = {};
  for (const m of pgn.matchAll(/^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm)) h[m[1]] = m[2].replace(/\\(["\\])/g, '$1');
  return h;
}

function movetextOf(pgn) {
  return pgn.split('\n').filter((l) => !/^\s*\[\w+\s+".*"\]\s*$/.test(l) && !l.trim().startsWith('%')).join(' ');
}

/** Turn "0:09:58.3" into seconds. */
export function clockToSeconds(s) {
  const m = /^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(s.trim());
  if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  const n = /^(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(s.trim());
  return n ? Number(n[1]) * 60 + Number(n[2]) : null;
}

/** Walk the movetext: returns [{san, clock}] and the result token if present. */
export function tokenizeMovetext(movetext) {
  const out = [];
  let result = null;
  let i = 0;
  const s = movetext;
  while (i < s.length) {
    const c = s[i];
    if (c === '{') { // comment
      const end = s.indexOf('}', i);
      const body = s.slice(i + 1, end < 0 ? s.length : end);
      const clk = /\[%clk\s+([\d:.]+)\]/.exec(body);
      if (clk && out.length) out[out.length - 1].clock = clockToSeconds(clk[1]);
      i = end < 0 ? s.length : end + 1;
    } else if (c === ';') { const end = s.indexOf('\n', i); i = end < 0 ? s.length : end + 1; }
    else if (c === '(') { // variation: skip nested
      let depth = 1; i++;
      while (i < s.length && depth) { if (s[i] === '(') depth++; else if (s[i] === ')') depth--; i++; }
    } else if (/\s/.test(c)) i++;
    else {
      let j = i;
      while (j < s.length && !/[\s{(;]/.test(s[j])) j++;
      const tok = s.slice(i, j);
      i = j;
      if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(tok)) { result = tok; continue; }
      if (/^\$\d+$/.test(tok)) continue;                      // NAG
      const num = /^\d+\.+(.*)$/.exec(tok);
      if (num) { if (!num[1]) continue; out.push({ san: num[1].replace(/[!?]+$/, ''), clock: null }); continue; }
      out.push({ san: tok.replace(/[!?]+$/, ''), clock: null });
    }
  }
  return { moves: out, result };
}

export function timeClassOf(tc, given) {
  if (given) return given;
  if (!tc || tc === '-' || tc === '?') return null;
  if (tc.includes('/')) return 'daily';
  const [base, inc = '0'] = tc.split('+');
  const est = Number(base) + 40 * Number(inc);
  if (!Number.isFinite(est)) return null;
  if (est < 180) return 'bullet';
  if (est < 600) return 'blitz';
  if (est < 3600) return 'rapid';
  return 'classical';
}

/** Normalise chess.com / Lichess "Termination" text into a short category. */
export function terminationOf(header, chess, resultCode) {
  const t = (header.Termination || '').toLowerCase();
  if (/insufficient/.test(t) && /time|timeout/.test(t)) return 'timeout';
  if (/resign/.test(t)) return 'resignation';
  if (/checkmate/.test(t)) return 'checkmate';
  if (/time|timeout/.test(t)) return 'timeout';
  if (/abandon/.test(t)) return 'abandoned';
  if (/stalemate/.test(t)) return 'stalemate';
  if (/repetition/.test(t)) return 'repetition';
  if (/agreement|agreed/.test(t)) return 'agreement';
  if (/insufficient/.test(t)) return 'insufficient';
  if (/50|fifty/.test(t)) return 'fiftymove';
  // Fall back to what the board itself says.
  if (chess.isCheckmate()) return 'checkmate';
  if (chess.isStalemate()) return 'stalemate';
  if (chess.isInsufficientMaterial()) return 'insufficient';
  if (chess.isThreefoldRepetition()) return 'repetition';
  if (chess.isDraw() && resultCode === '1/2-1/2') return chess.halfMoves?.() >= 100 ? 'fiftymove' : 'agreement';
  return 'other';
}

function normDate(h) {
  const d = (h.UTCDate || h.Date || '').replace(/\./g, '-');
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
}

/**
 * Parse ONE game. Throws PgnError (with a plain-English message) when the game
 * is unfinished, has no moves, or contains an illegal move.
 */
export function parseGame(pgnText, { username = '' } = {}) {
  const pgn = pgnText.trim();
  const h = readHeaders(pgn);
  const { moves, result } = tokenizeMovetext(movetextOf(pgn));
  const resultCode = [h.Result, result].find((r) => r && r !== '*' && /^(1-0|0-1|1\/2-1\/2)$/.test(r));
  if (!resultCode) throw new PgnError('This game has no final result, so it is unfinished. Only finished games can be reviewed.');
  if (h.Variant && !/^standard$/i.test(h.Variant) && !/^chess$/i.test(h.Variant)) throw new PgnError(`Only standard chess is supported (this is "${h.Variant}").`);
  if (!moves.length) throw new PgnError('This game has no moves.');

  const chess = new Chess(h.FEN && h.SetUp === '1' ? h.FEN : undefined);
  const startFen = chess.fen();
  const plies = [];
  const baseSecs = /^\d+(\+\d+)?$/.test(h.TimeControl || '') ? Number(h.TimeControl.split('+')[0]) : null;
  let prevClock = { w: baseSecs, b: baseSecs };
  const inc = Number(((h.TimeControl || '').split('+')[1]) || 0) || 0;
  for (let i = 0; i < moves.length; i++) {
    const before = chess.fen();
    const color = chess.turn() === 'w' ? 'white' : 'black';
    let mv;
    try { mv = chess.move(moves[i].san, { strict: false }); } catch { mv = null; }
    if (!mv) throw new PgnError(`Move ${Math.floor(i / 2) + 1}${color === 'white' ? '.' : '...'} "${moves[i].san}" is not legal in this position, so the game can't be loaded.`);
    const key = color === 'white' ? 'w' : 'b';
    const clock = moves[i].clock;
    let spent = null;
    if (clock != null && prevClock[key] != null) spent = Math.max(0, prevClock[key] + inc - clock);
    if (clock != null) prevClock[key] = clock;
    plies.push({
      ply: i + 1, color, san: mv.san, uci: mv.from + mv.to + (mv.promotion || ''),
      fenBefore: before, fenAfter: chess.fen(), clock, spent,
      flags: mv.flags, piece: mv.piece, captured: mv.captured || null,
    });
  }

  const tc = h.TimeControl || null;
  const white = h.White || 'White', black = h.Black || 'Black';
  const me = username.trim().toLowerCase();
  let myColor = null;
  if (me && white.toLowerCase() === me) myColor = 'white';
  else if (me && black.toLowerCase() === me) myColor = 'black';
  const num = (v) => (v && /^\d+$/.test(v) ? Number(v) : null);
  const whiteElo = num(h.WhiteElo), blackElo = num(h.BlackElo);
  let outcome = null;
  if (myColor) {
    if (resultCode === '1/2-1/2') outcome = 'draw';
    else outcome = (resultCode === '1-0') === (myColor === 'white') ? 'win' : 'loss';
  }
  const link = h.Link || h.Site || '';
  // Newer games end in digits, older ones in a UUID. Either is a stable unique id.
  const ccId = /chess\.com\/(?:[a-z]{2}\/)?game\/(?:live|daily)\/(?:game\/)?([\w-]+)/i.exec(link) || /chess\.com\/.*?\/(\d{6,})/i.exec(link);
  const movesNorm = plies.map((p) => p.san).join(' ');
  const hash = crypto.createHash('sha1').update([white, black, normDate(h) || '', movesNorm].join('|').toLowerCase()).digest('hex').slice(0, 20);
  return {
    uid: ccId ? `cc:${ccId[1]}` : `h:${hash}`, mhash: hash,
    url: /^https?:\/\//.test(link) ? link : null,
    pgn, headers: h, plies, startFen,
    white, black, whiteElo, blackElo,
    myColor,
    opponent: myColor ? (myColor === 'white' ? black : white) : null,
    myElo: myColor ? (myColor === 'white' ? whiteElo : blackElo) : null,
    oppElo: myColor ? (myColor === 'white' ? blackElo : whiteElo) : null,
    result: outcome, resultCode,
    termination: terminationOf(h, chess, resultCode),
    date: normDate(h), endTime: h.EndDate && h.EndTime ? `${h.EndDate.replace(/\./g, '-')}T${h.EndTime}` : (h.UTCDate && h.UTCTime ? `${h.UTCDate.replace(/\./g, '-')}T${h.UTCTime}Z` : null),
    timeControl: tc, tcClass: timeClassOf(tc, null),
    eco: h.ECO || null,
    opening: openingName(h),
    hasClock: plies.some((p) => p.clock != null),
  };
}

function openingName(h) {
  if (h.Opening) return h.Opening;
  if (h.ECOUrl) { // chess.com: https://www.chess.com/openings/Italian-Game-Giuoco-Piano...
    const slug = h.ECOUrl.split('/').pop().replace(/-\d.*$/, '').replace(/\.{3}.*$/, '');
    const name = decodeURIComponent(slug).replace(/-/g, ' ').trim();
    return !name || /^undefined$/i.test(name) ? null : name;
  }
  return null;
}
