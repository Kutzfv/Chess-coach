// Which sound a move should make, judged from its standard notation (SAN).
// Priority: checkmate, check, promotion, castling, capture, plain move.
export function soundFor(san) {
  const s = String(san || '');
  if (!s) return null;
  if (s.includes('#')) return 'checkmate';
  if (s.includes('+')) return 'check';
  if (s.includes('=')) return 'promote';
  if (s.startsWith('O-O')) return 'castle';
  if (s.includes('x')) return 'capture';
  return 'move';
}
export const SOUND_NAMES = ['move', 'capture', 'castle', 'promote', 'check', 'checkmate', 'correct', 'wrong', 'solved'];
