// App shell: navigation, routing, live status.
import { $, html, mount, icon, toast, esc } from './ui.js';
import { api } from './api.js';

export const state = { settings: null, status: null };
const NAV = [
  ['', 'Today', 'home'], ['games', 'Games', 'games'], ['train', 'Train', 'train'],
  ['progress', 'Progress', 'progress'], ['profile', 'Profile', 'profile'], ['coach', 'Ask Coach', 'coach'], ['settings', 'Settings', 'settings'],
];
const PAGES = {
  '': () => import('./pages/home.js'), games: () => import('./pages/library.js'), review: () => import('./pages/review.js'),
  train: () => import('./pages/train.js'), progress: () => import('./pages/progress.js'), profile: () => import('./pages/profile.js'),
  coach: () => import('./pages/coach.js'), settings: () => import('./pages/settings.js'), welcome: () => import('./pages/welcome.js'),
};
let current = null;

function parseHash() {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const parts = path.split('/').filter(Boolean);
  return { page: parts[0] || '', params: parts.slice(1), query: Object.fromEntries(new URLSearchParams(query)) };
}

async function route() {
  const { page, params, query } = parseHash();
  const view = $('#view');
  current?.unmount?.(); current = null;
  document.body.dataset.page = page;
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.page === page || (page === 'review' && a.dataset.page === 'games')));
  const loader = PAGES[page] || PAGES[''];
  view.className = '';
  mount(view, html`<div class="skeleton" style="height:52px;width:280px;margin-bottom:22px"></div><div class="skeleton" style="height:360px"></div>`);
  try {
    const mod = await loader();
    view.innerHTML = '';
    view.className = 'view-enter';
    current = (await mod.default(view, { params, query })) || null;
    view.focus({ preventScroll: true });
  } catch (e) {
    console.error(e);
    mount(view, html`<div class="errbox" role="alert">${icon('alert')}<div><b>This page couldn't load</b>${e.message}</div></div>`);
  }
}

export function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }

function renderNav() {
  mount($('#nav'), html`${NAV.map(([p, label, ic]) => html`<a href="#/${p}" data-page="${p}">${icon(ic)}<span class="lbl">${label}</span></a>`)}`);
}

export function renderRail() {
  const s = state.status;
  if (!s) return;
  const eng = s.engine, ai = s.ai;
  mount($('#railfoot'), html`
    <div class="status-card">
      <div class="status-row"><span class="dot ${s.paused ? 'off' : eng.busy ? 'busy' : 'on'}"></span><span>${s.paused ? 'Background work paused' : eng.busy ? (s.queue.running ? `Reviewing ${s.queue.running.label || 'a game'}…` : 'Engine working…') : 'Engine ready'}</span></div>
      ${s.queue.waiting ? html`<div class="dim" style="font-size:12.5px">${s.queue.waiting} game${s.queue.waiting === 1 ? '' : 's'} waiting for review</div>` : ''}
      ${ai?.enabled ? html`<div class="status-row"><span class="dot ${ai.loaded ? 'on' : 'off'}"></span><span>${ai.loaded ? 'Coach AI awake' : 'Coach AI asleep'}</span></div>` : ''}
      <div class="row" style="gap:6px">
        <button class="btn sm" id="pausebtn" style="flex:1">${icon(s.paused ? 'play' : 'pause')}${s.paused ? 'Resume' : 'Pause'}</button>
        ${ai?.loaded ? html`<button class="btn sm" id="unloadbtn" title="Free the memory used by the AI model">Unload AI</button>` : ''}
      </div>
    </div>`);
  $('#pausebtn')?.addEventListener('click', async () => { await api.post('/api/control/pause', { paused: !s.paused }); refreshStatus(); });
  $('#unloadbtn')?.addEventListener('click', async () => { await api.post('/api/ai/unload'); toast('AI model unloaded.', 'ok'); refreshStatus(); });
}

export async function refreshStatus() {
  try { state.status = await api.get('/api/status'); renderRail(); } catch { /* server offline */ }
}

function listen() {
  const es = new EventSource('/api/events');
  const bump = () => refreshStatus();
  ['analysis', 'queue', 'ai', 'sync', 'library', 'pause'].forEach((t) => es.addEventListener(t, (e) => { bump(); window.dispatchEvent(new CustomEvent('cc:' + t, { detail: JSON.parse(e.data || '{}') })); }));
}

async function boot() {
  renderNav();
  try {
    state.settings = await api.get('/api/settings');
  } catch (e) {
    mount($('#view'), html`<div class="errbox">${icon('alert')}<div><b>Chess Coach isn't running</b>${e.message}</div></div>`);
    return;
  }
  await refreshStatus();
  listen();
  window.addEventListener('hashchange', route);
  if (!state.settings.onboarded && !location.hash) location.hash = '#/welcome';
  else route();
  setInterval(refreshStatus, 15000);
}
boot();
