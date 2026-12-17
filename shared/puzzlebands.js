// The puzzle difficulty bands, shared by the bank builder, the server and the browser.
// "Difficulty" is the Lichess puzzle rating, which is not the same scale as a Chess.com rating.
export const BANDS = [
  { key: 'b0', label: '0–500', min: 0, max: 500, blurb: 'Very easy: one clear idea.' },
  { key: 'b1', label: '500–1000', min: 500, max: 1000, blurb: 'Easy: simple tactics.' },
  { key: 'b2', label: '1000–1500', min: 1000, max: 1500, blurb: 'Medium: look a move or two ahead.' },
  { key: 'b3', label: '1500–2000', min: 1500, max: 2000, blurb: 'Hard: real calculation.' },
  { key: 'b4', label: '2000–2500', min: 2000, max: 2500, blurb: 'Very hard.' },
  { key: 'b5', label: '2500–3000+', min: 2500, max: Infinity, blurb: 'Brutal: long, deep lines.' },
];
export const bandOf = (rating) => BANDS.find((b) => rating >= b.min && rating < b.max)?.key || null;
