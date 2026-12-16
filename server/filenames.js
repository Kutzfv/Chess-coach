// Windows-safe filenames for saved PGNs.
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Make any text safe to use as part of a Windows filename. */
export function safeName(text, maxLen = 40) {
  let s = String(text ?? '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')   // strip accents
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')            // forbidden characters
    .replace(/\s+/g, '_')
    .replace(/[^\w.\-]+/g, '')                             // keep letters, digits, _ . -
    .replace(/^\.+/, '')                                   // no leading dots
    .replace(/[. ]+$/, '');                                // no trailing dots/spaces
  if (s.length > maxLen) s = s.slice(0, maxLen).replace(/[. ]+$/, '');
  if (!s) s = 'unknown';
  if (RESERVED.test(s)) s = '_' + s;
  return s;
}

/** e.g. 2025-02-14_vs_SomeOpponent_win.pgn  (never collides: adds _2, _3 ... if needed) */
export function gameFileName({ date, opponent, result }, exists = () => false) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : 'undated';
  const base = `${d}_vs_${safeName(opponent, 30)}_${safeName(result || 'game', 10)}`;
  let name = `${base}.pgn`;
  for (let i = 2; exists(name); i++) name = `${base}_${i}.pgn`;
  return name;
}
