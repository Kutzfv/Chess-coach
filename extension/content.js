// Adds a "Review this game" button on Chess.com game pages.
// It never analyzes anything itself and never helps during a live game: the app only accepts a game once
// it appears in your public Chess.com archive, which only holds finished games.
(function () {
  const lib = globalThis.CCLib;
  let current = null;       // { id, url } of the game page we are on
  let host = null, ui = null;
  let pollTimer = null, polls = 0;

  const send = (msg) => new Promise((resolve) => { try { chrome.runtime.sendMessage(msg, (r) => resolve(chrome.runtime.lastError ? { error: 'app_not_running' } : r)); } catch { resolve({ error: 'app_not_running' }); } });

  function build() {
    host = document.createElement('div');
    host.id = 'chess-coach-review-host';
    host.style.cssText = 'all:initial;position:fixed;right:18px;bottom:18px;z-index:2147483647;';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        .wrap { font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; color: #f2eee1; display: grid; gap: 8px; justify-items: end; }
        button { all: unset; cursor: pointer; box-sizing: border-box; padding: 10px 16px; border-radius: 12px; font-weight: 700; color: #1d1604; background: linear-gradient(#f3d089, #e3b65b); box-shadow: 0 8px 24px rgba(0,0,0,.45); }
        button:hover { filter: brightness(1.06); } button:focus-visible { outline: 3px solid #fff; outline-offset: 2px; } button[disabled] { opacity: .6; cursor: default; }
        .msg { max-width: 300px; padding: 10px 14px; border-radius: 12px; background: #122320; border: 1px solid #2c4a42; box-shadow: 0 8px 24px rgba(0,0,0,.45); }
        .msg.error { border-color: #ff6b6b; } .msg.ok { border-color: #5fd7a3; } .msg[hidden] { display: none; }
        .x { all: unset; cursor: pointer; float: right; margin-left: 8px; color: #a1b4aa; }
      </style>
      <div class="wrap"><div class="msg" hidden><span class="t"></span><button class="x" aria-label="Close message">×</button></div><button class="go" type="button">Review this game</button></div>`;
    document.documentElement.append(host);
    ui = { go: root.querySelector('.go'), msg: root.querySelector('.msg'), text: root.querySelector('.t') };
    root.querySelector('.x').addEventListener('click', () => (ui.msg.hidden = true));
    ui.go.addEventListener('click', () => review({ manual: true }));
  }
  const say = (state, text) => { if (!ui) return; ui.msg.hidden = !text; ui.msg.className = 'msg ' + state; ui.text.textContent = text || ''; };

  async function review({ manual }) {
    if (!current) return;
    ui.go.disabled = true; if (manual) say('', 'Checking with Chess Coach…');
    const r = await send({ type: 'review', url: current.url, open: manual || !sessionStorage.getItem('cc-opened-' + current.id) });
    const d = lib.describe(r);
    ui.go.disabled = false;
    if (d.state === 'ok') { sessionStorage.setItem('cc-opened-' + current.id, '1'); stopPolling(); say('ok', d.text); return true; }
    if (manual || d.state === 'error') say(d.state, d.text);
    return false;
  }

  // Optional: review automatically when the game ends (the person turns this on in the extension popup).
  async function autoEnabled() { try { const v = await chrome.storage.sync.get({ auto: false }); return !!v.auto; } catch { return false; } }
  const GAME_OVER = ['.game-over-modal-container', '[class*="game-over-modal"]', '[data-cy="game-over-modal"]', '[class*="game-over-header"]', '.game-result'];
  const looksOver = () => GAME_OVER.some((s) => document.querySelector(s));
  function startPolling() {
    stopPolling(); polls = 0;
    const tick = async () => {
      if (!current || document.hidden) return schedule();
      polls++;
      if (polls > 120) return;                                  // give up after a while
      if (sessionStorage.getItem('cc-opened-' + current.id)) return;
      if (await review({ manual: false })) return;
      schedule();
    };
    const schedule = () => { pollTimer = setTimeout(tick, looksOver() ? 5000 : 60000); };   // quick checks once the game looks finished
    schedule();
  }
  function stopPolling() { clearTimeout(pollTimer); pollTimer = null; }

  async function sync() {
    const g = lib.parseGameUrl(location.href);
    if (g && (!current || current.id !== g.id)) {
      current = g; if (!host) build(); say('', '');
      stopPolling(); if (await autoEnabled()) startPolling();
    } else if (!g && current) { current = null; stopPolling(); host?.remove(); host = null; ui = null; }
  }
  sync(); setInterval(sync, 1000);   // Chess.com changes pages without reloading
  try { chrome.storage.onChanged.addListener((c) => { if (c.auto) { stopPolling(); if (c.auto.newValue && current) startPolling(); } }); } catch { /* ignore */ }
})();
