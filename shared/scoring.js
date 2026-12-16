// Scoring maths shared by the server and the browser.
// Win-chance model, move labels and accuracy formula follow Lichess's published
// open-source code (lichess-org/scalachess WinPercent, lila Advice + AccuracyPercent).

export const CP_CEILING = 1000; // evaluations are clamped to +-10 pawns
export const WIN_MULTIPLIER = -0.00368208;

/** Convert a score (centipawns, or mate in N) to a win chance between 0 and 100. */
export function winPercent(score) {
  let cp;
  if (score.type === 'mate') cp = score.value > 0 ? CP_CEILING : -CP_CEILING;
  else cp = Math.max(-CP_CEILING, Math.min(CP_CEILING, score.value));
  return 50 + 50 * (2 / (1 + Math.exp(WIN_MULTIPLIER * cp)) - 1);
}

/** Label thresholds, in win-percentage points lost by the move. */
export const LABELS = [
  { key: 'blunder', min: 15, name: 'Blunder', glyph: '??', colorVar: '--blunder', blurb: 'A move that throws away a big chunk of your winning chances.' },
  { key: 'mistake', min: 10, name: 'Mistake', glyph: '?', colorVar: '--mistake', blurb: 'A clearly worse move than what was available.' },
  { key: 'inaccuracy', min: 5, name: 'Inaccuracy', glyph: '?!', colorVar: '--inaccuracy', blurb: 'Playable, but a noticeably better move existed.' },
  { key: 'good', min: 0.5, name: 'Good', glyph: '', colorVar: '--good', blurb: 'Close to the best move. No real harm done.' },
  { key: 'best', min: -Infinity, name: 'Best', glyph: '!', colorVar: '--best', blurb: 'The engine\'s top choice (or equal to it).' },
];

/** Classify a move by how many win-percentage points it lost. */
export function labelFor(winLoss, playedIsBest = false) {
  if (playedIsBest) return 'best';
  for (const l of LABELS) if (winLoss >= l.min) return l.key;
  return 'best';
}

/** Accuracy of a single move (0-100) from win% before and after, from the mover's view. */
export function moveAccuracy(winBefore, winAfter) {
  if (winAfter >= winBefore) return 100;
  const diff = winBefore - winAfter;
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * diff) - 3.166924740191411;
  return Math.max(0, Math.min(100, raw + 1));
}

/** Overall accuracy: mean of per-move accuracies. */
export function gameAccuracy(accs) {
  if (!accs.length) return null;
  return accs.reduce((a, b) => a + b, 0) / accs.length;
}

export const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Format a score from White's point of view for display. */
export function formatScore(score) {
  if (!score) return '–';
  if (score.type === 'mate') return (score.value > 0 ? '+' : '-') + 'M' + Math.abs(score.value);
  const v = score.value / 100;
  return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1);
}
