// A thin wrapper around Chessground (Lichess's open-source board) with our themes,
// move-quality badges, arrows and a promotion picker.
import { Chessground } from '/vendor/chessground/chessground.js';
import { Chess } from 'chess.js';

export const THEMES = [
  { id: 'ink', name: 'Jade', light: '#dfe6d3', dark: '#5b8a7a' },
  { id: 'walnut', name: 'Walnut', light: '#ecd4a8', dark: '#a67649' },
  { id: 'slate', name: 'Slate', light: '#cdd5e3', dark: '#66789d' },
  { id: 'midnight', name: 'Midnight', light: '#6a7899', dark: '#2f3b5a' },
  { id: 'rose', name: 'Rose', light: '#f1dede', dark: '#b27e90' },
  { id: 'paper', name: 'Paper', light: '#f2efe7', dark: '#8d929c' },
];
export const applyTheme = (id) => { document.documentElement.dataset.board = id || 'ink'; };

const BADGE = {
  best: { c: '#6cc4ff', t: '✓' }, inaccuracy: { c: '#f1d06a', t: '?!' }, mistake: { c: '#f59e4b', t: '?' }, blunder: { c: '#ff6b6b', t: '??' },
};
export const badgeShape = (square, label) => BADGE[label] && ({
  orig: square, customSvg: { center: 'dest', html: `<circle cx="84" cy="16" r="17" fill="${BADGE[label].c}" stroke="#0c1a16" stroke-width="3"/><text x="84" y="${BADGE[label].t.length > 1 ? 23 : 24}" font-size="${BADGE[label].t.length > 1 ? 19 : 22}" text-anchor="middle" font-weight="800" font-family="Bricolage Grotesque Variable, sans-serif" fill="#0c1a16">${BADGE[label].t}</text>` },
});

export function legalDests(chess) {
  const d = new Map();
  for (const m of chess.moves({ verbose: true })) { if (!d.has(m.from)) d.set(m.from, []); d.get(m.from).push(m.to); }
  return d;
}

export function createBoard(el, { orientation = 'white', animation = true, onMove } = {}) {
  const cg = Chessground(el, {
    orientation, coordinates: true, animation: { enabled: animation, duration: 220 },
    highlight: { lastMove: true, check: true }, premovable: { enabled: false }, draggable: { showGhost: true, distance: 3 },
    selectable: { enabled: true }, movable: { free: false, color: undefined, showDests: true },
    drawable: { enabled: true, visible: true, brushes: { best: { key: 'best', color: '#6cc4ff', opacity: 0.9, lineWidth: 13 }, line: { key: 'line', color: '#e3b65b', opacity: 0.85, lineWidth: 11 } } },
  });
  let chess = new Chess();
  let picker = null;

  function handleMove(from, to) {
    const mv = chess.moves({ verbose: true }).filter((m) => m.from === from && m.to === to);
    if (!mv.length) return;
    if (mv[0].promotion) { // let the player choose
      picker?.remove();
      picker = document.createElement('div'); picker.className = 'promo-picker';
      picker.innerHTML = ['q', 'r', 'b', 'n'].map((p) => `<button data-p="${p}" aria-label="Promote to ${p}"><piece class="${p === 'q' ? 'queen' : p === 'r' ? 'rook' : p === 'b' ? 'bishop' : 'knight'} ${chess.turn() === 'w' ? 'white' : 'black'}"></piece></button>`).join('');
      el.parentElement.append(picker);
      picker.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; picker.remove(); picker = null; onMove?.({ from, to, promotion: b.dataset.p }); });
      return;
    }
    onMove?.({ from, to });
  }

  return {
    cg,
    /** Show a position. opts: lastMove [from,to], orientation, interactive: 'white'|'black'|'both'|false, shapes[] */
    show(fen, { lastMove, orientation: o, interactive = false, shapes = [], animate = true } = {}) {
      picker?.remove(); picker = null;
      chess = new Chess(fen);
      cg.set({
        fen, lastMove: lastMove || undefined, check: chess.inCheck() ? (chess.turn() === 'w' ? 'white' : 'black') : false, turnColor: chess.turn() === 'w' ? 'white' : 'black',
        ...(o ? { orientation: o } : {}),
        animation: { enabled: animate },
        movable: { free: false, color: interactive ? (interactive === 'both' ? chess.turn() === 'w' ? 'white' : 'black' : interactive) : undefined, dests: interactive ? legalDests(chess) : new Map(), showDests: true, events: { after: (from, to) => handleMove(from, to) } },
      });
      cg.setAutoShapes(shapes);
      cg.cancelMove?.();
    },
    setShapes: (s) => cg.setAutoShapes(s),
    flip: () => cg.toggleOrientation(),
    orientation: () => cg.state.orientation,
    destroy: () => { picker?.remove(); cg.destroy(); },
  };
}
export const arrow = (uci, brush = 'best') => ({ orig: uci.slice(0, 2), dest: uci.slice(2, 4), brush });
