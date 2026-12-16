// Small pure helpers shared by the content script and the tests. No browser APIs in here.
(function (root) {
  /** Finds the Chess.com game in a page address. Works for /game/live/123, /game/daily/123 and /analysis/game/live/123. */
  function parseGameUrl(href) {
    let u; try { u = new URL(href); } catch { return null; }
    if (!/(^|\.)chess\.com$/i.test(u.hostname)) return null;
    const m = /\/game\/(live|daily)\/([\w-]+)(?:[/?#]|$)/i.exec(u.pathname + '/');
    if (!m) return null;
    return { type: m[1].toLowerCase(), id: m[2], url: `https://www.chess.com/game/${m[1].toLowerCase()}/${m[2]}` };
  }
  /** What to tell the person for each answer from the app. */
  function describe(resp) {
    if (!resp) return { state: 'error', text: 'No answer from Chess Coach.' };
    if (resp.error === 'app_not_running') return { state: 'error', text: 'Chess Coach is not running. Start it on your computer (double-click START-CHESS-COACH.bat), then click again.' };
    if (resp.status === 'ok') return { state: 'ok', text: resp.isNew ? 'Saved. Opening your review…' : 'Already saved. Opening your review…' };
    if (resp.status === 'pending') return { state: 'pending', text: 'This game is not finished or not saved on Chess.com yet. Chess Coach only reviews finished games.' };
    return { state: 'error', text: resp.message || 'Something went wrong.' };
  }
  const api = { parseGameUrl, describe };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CCLib = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
