// Small UI toolkit: safe HTML templates, icons, toasts, modals, formatting.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Safe(s);
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Tagged template: everything interpolated is escaped unless wrapped with raw()/html``. */
export function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => {
    out += s;
    if (i < vals.length) {
      const v = vals[i];
      out += Array.isArray(v) ? v.map((x) => (x instanceof Safe ? x.s : esc(x))).join('') : v instanceof Safe ? v.s : v === false || v == null ? '' : esc(v);
    }
  });
  return new Safe(out);
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export function mount(el, safe) { el.innerHTML = safe.toString(); return el; }

// ---------- icons (24px grid, stroke) ----------
const P = {
  home: 'M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6',
  games: 'M4 4h4v16H4zM10 4h4v16h-4zM16.3 5.6l3.6.9-3.8 13.7-3.6-.9z',
  train: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7a5 5 0 100 10 5 5 0 000-10zM12 11a1 1 0 100 2 1 1 0 000-2z',
  progress: 'M4 19V5M4 19h16M8 15l3-4 3 2 5-7',
  profile: 'M12 4a4 4 0 100 8 4 4 0 000-8zM4 21c0-4.2 3.6-7 8-7s8 2.8 8 7',
  coach: 'M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12zM8.5 12h.01M12 12h.01M15.5 12h.01',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6',
  flip: 'M7 4v14M3 14l4 4 4-4M17 20V6M13 10l4-4 4 4',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  tag: 'M3 12V4h8l10 10-8 8L3 12zM7.5 8.5h.01',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4',
  sync: 'M20 11a8 8 0 00-14.5-3.5M4 5v4h4M4 13a8 8 0 0014.5 3.5M20 19v-4h-4',
  pause: 'M8 5v14M16 5v14', play: 'M7 4.5l12 7.5-12 7.5z',
  x: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7.5',
  left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', up: 'M5 15l7-7 7 7', down: 'M5 9l7 7 7-7',
  first: 'M6 5v14M19 5l-9 7 9 7', last: 'M18 5v14M5 5l9 7-9 7',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14', upload: 'M12 16V5M7 9l5-5 5 5M5 20h14',
  flame: 'M12 3c.5 4 5 5.5 5 10.5a5 5 0 01-10 0c0-2 1-3.2 2-4.2.2 1.8 1 2.7 2 2.7.4-3-.8-5.200 1-9z',
  info: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v6M12 7.5v.01',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2',
  alert: 'M12 3l10 18H2zM12 10v5M12 18v.01',
  note: 'M5 4h14v16H5zM8 9h8M8 13h8M8 17h5',
  folder: 'M3 6h6l2 2h10v11H3z',
  plus: 'M12 5v14M5 12h14', arrow: 'M5 12h14M13 6l6 6-6 6',
  dots: 'M5 12h.01M12 12h.01M19 12h.01',
  target: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 8a4 4 0 100 8 4 4 0 000-8z',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9c.6.5 1 1.200 1 2.100h5c0-.9.4-1.600 1-2.100A6 6 0 0012 3z',
  retry: 'M4 12a8 8 0 108-8M4 4v5h5',
  swords: 'M5 4l9 9M14 4l-9 9M3 17l4 4M17 3l4 4M10 17l-4 4M21 17l-4-4',
  cpu: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.200 1.800L12 17l-1.800-5.200L5 10l5.200-1.800zM19 17l.7 1.800L21.500 19.500 19.700 20.200 19 22l-.7-1.800L16.500 19.500l1.800-.7z',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3',
  puzzle: 'M10 4a2 2 0 114 0v2h4v4h-2a2 2 0 100 4h2v4h-4v-2a2 2 0 10-4 0v2H6v-4h2a2 2 0 100-4H6V6h4z',
  trophy: 'M7 4h10v5a5 5 0 01-10 0zM7 6H4v2a3 3 0 003 3M17 6h3v2a3 3 0 01-3 3M12 14v4M8 21h8M10 18h4',
};
export function icon(name, cls = '') { return raw(`<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[name] || P.info}"/></svg>`); }

// ---------- toasts & modals ----------
export function toast(message, kind = 'info', ms = 4200) {
  let host = $('.toasts');
  if (!host) { host = document.createElement('div'); host.className = 'toasts'; host.setAttribute('role', 'status'); host.setAttribute('aria-live', 'polite'); document.body.append(host); }
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.innerHTML = `${icon(kind === 'ok' ? 'check' : kind === 'err' ? 'alert' : 'info')}<div>${esc(message)}</div>`;
  host.append(t);
  setTimeout(() => { t.style.transition = 'opacity .25s, transform .25s'; t.style.opacity = '0'; t.style.transform = 'translateY(6px)'; setTimeout(() => t.remove(), 260); }, ms);
}

/** Opens a modal. body is a Safe html string. Returns { el, close }. */
export function modal(body, { wide = false, onClose } = {}) {
  const scrim = document.createElement('div');
  scrim.className = 'scrim';
  scrim.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">${body}</div>`;
  const prev = document.activeElement;
  const close = () => { scrim.remove(); document.removeEventListener('keydown', onKey); prev?.focus?.(); onClose?.(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  scrim.addEventListener('mousedown', (e) => { if (e.target === scrim) close(); });
  document.addEventListener('keydown', onKey);
  document.body.append(scrim);
  scrim.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  (scrim.querySelector('[autofocus]') || scrim.querySelector('input,textarea,button'))?.focus();
  return { el: scrim.firstElementChild, close };
}
export function confirmDialog({ title, body, confirm = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    const m = modal(html`<h2>${title}</h2><p class="muted">${body}</p>
      <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" id="ok">${confirm}</button></div>`, { onClose: () => resolve(false) });
    m.el.querySelector('#ok').addEventListener('click', () => { resolve(true); m.close(); });
  });
}

// ---------- formatting ----------
export const fmtDate = (d) => {
  if (!d) return '–';
  const dt = new Date(d + 'T12:00:00');
  const now = new Date(); const days = Math.round((now - dt) / 86400000);
  if (days === 0) return 'Today'; if (days === 1) return 'Yesterday';
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: dt.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
};
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const pct = (n, d = 0) => (n == null ? '–' : n.toFixed(d) + '%');
export const TERMINATION = { checkmate: 'Checkmate', resignation: 'Resigned', timeout: 'On time', abandoned: 'Abandoned', stalemate: 'Stalemate', repetition: 'Repetition', agreement: 'Agreed draw', insufficient: 'Insufficient material', fiftymove: '50-move rule', other: 'Finished' };
export const TC = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', daily: 'Daily', classical: 'Classical' };
export function debounce(fn, ms = 250) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export function emptyState({ art = 'games', title, body, action }) {
  return html`<div class="empty"><div class="art">${icon(art)}</div><h3>${title}</h3><p>${body}</p>${action || ''}</div>`;
}
export function errorBox(title, body) { return html`<div class="errbox" role="alert">${icon('alert')}<div><b>${title}</b>${body}</div></div>`; }
