// Hand-drawn SVG charts (no library). Thin marks, quiet grid, direct labels, hover tooltips.
import { esc } from './ui.js';

const LABEL_COLOR = { blunder: '#ff6b6b', mistake: '#f59e4b', inaccuracy: '#f1d06a' };
const GLYPH = { blunder: '??', mistake: '?', inaccuracy: '?!' };

/** Evaluation graph: White's winning chances (0-100) after each move. */
export function evalGraph(host, { series, moves, mine, turning = [], onSeek, getCurrent, compact = false }) {
  host.classList.add('evalgraph');
  host.innerHTML = '<svg role="img" aria-label="Evaluation graph. Use the move list for the same information as a table."></svg><div class="eg-tip" hidden></div>';
  const svg = host.querySelector('svg'), tip = host.querySelector('.eg-tip');
  const H = compact ? 84 : 150, PAD = compact ? { l: 4, r: 4, t: 20, b: 6 } : { l: 8, r: 78, t: 22, b: 8 };
  let W = 600, hover = null, dragging = false;
  const n = series.length - 1;
  const x = (i) => PAD.l + (i / Math.max(1, n)) * (W - PAD.l - PAD.r);
  const y = (v) => PAD.t + (1 - v / 100) * (H - PAD.t - PAD.b);

  function phaseSpans() {
    const sp = []; let start = 0, cur = moves[0]?.phase;
    moves.forEach((m, i) => { if (m.phase !== cur) { sp.push({ name: cur, from: start, to: i }); start = i; cur = m.phase; } });
    if (cur) sp.push({ name: cur, from: start, to: moves.length });
    return sp;
  }

  function draw() {
    W = host.clientWidth || 600;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('width', W); svg.setAttribute('height', H);
    const pts = series.map((v, i) => [x(i), y(v)]);
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
    const mid = y(50);
    const area = `${line}L${x(n)},${mid}L${x(0)},${mid}Z`;
    const cur = getCurrent();
    const phases = phaseSpans();
    svg.innerHTML = `
      <defs><clipPath id="egUp"><rect x="0" y="0" width="${W}" height="${mid}"/></clipPath><clipPath id="egDn"><rect x="0" y="${mid}" width="${W}" height="${H}"/></clipPath></defs>
      ${phases.map((p, i) => `${i ? `<line x1="${x(p.from)}" x2="${x(p.from)}" y1="${PAD.t - 6}" y2="${H - PAD.b}" stroke="#2e2e2e" stroke-dasharray="2 4"/>` : ''}
        <text x="${x(p.from) + 6}" y="13" fill="#78766d" font-size="11.5" font-family="Instrument Sans Variable, sans-serif">${{ opening: 'Opening', middlegame: 'Middlegame', endgame: 'Endgame' }[p.name] || ''}</text>`).join('')}
      <line x1="${PAD.l}" x2="${W - PAD.r}" y1="${mid}" y2="${mid}" stroke="#333333" stroke-width="1"/>
      <path d="${area}" fill="#f5f2e8" fill-opacity=".16" clip-path="url(#egUp)"/><path d="${area}" fill="#6cc4ff" fill-opacity=".13" clip-path="url(#egDn)"/>
      <path d="${line}" fill="none" stroke="#f5f2e8" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      ${turning.map((t) => `<g><line x1="${x(t)}" x2="${x(t)}" y1="${PAD.t - 2}" y2="${H - PAD.b}" stroke="var(--brass)" stroke-opacity=".55"/><path d="M${x(t)},${PAD.t - 8} l5,5 l-5,5 l-5,-5z" fill="var(--brass)" stroke="#0b0b0b" stroke-width="1.5"/></g>`).join('')}
      ${moves.filter((m) => LABEL_COLOR[m.label] && (!mine || m.color === mine)).map((m) => `<circle cx="${x(m.ply)}" cy="${y(series[m.ply])}" r="4.5" fill="${LABEL_COLOR[m.label]}" stroke="#0b0b0b" stroke-width="2"/>`).join('')}
      <line x1="${x(cur)}" x2="${x(cur)}" y1="${PAD.t - 6}" y2="${H - PAD.b}" stroke="var(--brass)" stroke-width="2"/>
      <circle cx="${x(cur)}" cy="${y(series[cur])}" r="5.5" fill="var(--brass)" stroke="#0b0b0b" stroke-width="2.5"/>
      ${hover != null ? `<line x1="${x(hover)}" x2="${x(hover)}" y1="${PAD.t - 6}" y2="${H - PAD.b}" stroke="#aaa79c" stroke-opacity=".6"/>` : ''}
      ${compact ? '' : `<text x="${W - PAD.r + 10}" y="${y(100) + 11}" fill="#aaa79c" font-size="11.5">White better</text>
      <text x="${W - PAD.r + 10}" y="${y(0) - 2}" fill="#aaa79c" font-size="11.5">Black better</text>
      <text x="${W - PAD.r + 10}" y="${mid + 4}" fill="#78766d" font-size="11">Even</text>`}`;
  }

  const idxAt = (e) => { const r = svg.getBoundingClientRect(); return Math.max(0, Math.min(n, Math.round(((e.clientX - r.left - PAD.l) / (r.width - PAD.l - PAD.r)) * n))); };
  function showTip(i, e) {
    hover = i; draw();
    const m = moves[i - 1];
    tip.hidden = false;
    tip.innerHTML = i === 0 ? 'Starting position' : `<b>${Math.ceil(m.ply / 2)}${m.color === 'white' ? '.' : '…'} ${esc(m.san)}</b>${m.label && m.label !== 'good' ? ` <span style="color:${LABEL_COLOR[m.label] || '#6cc4ff'}">${m.label === 'best' ? 'Best' : m.label[0].toUpperCase() + m.label.slice(1)} ${GLYPH[m.label] || ''}</span>` : ''}<br><span class="muted">White's winning chances ${Math.round(series[i])}%</span>`;
    const r = host.getBoundingClientRect(); const left = Math.min(r.width - tip.offsetWidth - 4, Math.max(4, e.clientX - r.left + 12));
    tip.style.left = left + 'px'; tip.style.top = '28px';
  }
  svg.addEventListener('pointermove', (e) => { const i = idxAt(e); showTip(i, e); if (dragging) onSeek(i); });
  svg.addEventListener('pointerleave', () => { hover = null; tip.hidden = true; draw(); });
  svg.addEventListener('pointerdown', (e) => { dragging = true; svg.setPointerCapture(e.pointerId); onSeek(idxAt(e)); });
  svg.addEventListener('pointerup', () => { dragging = false; });
  const ro = new ResizeObserver(draw); ro.observe(host);
  draw();
  return { redraw: draw, destroy: () => ro.disconnect() };
}

/** Small sparkline-style line chart used on the dashboard (values: [{x:label, y:number}]). */
export function lineChart(host, { points, yLabel = '', color = 'var(--brass)', height = 220, invert = false, avgLine = null, zero = true, fmt = (v) => v.toFixed(1) }) {
  host.classList.add('linechart');
  host.innerHTML = '<svg></svg><div class="eg-tip" hidden></div>';
  const svg = host.querySelector('svg'), tip = host.querySelector('.eg-tip');
  const PAD = { l: 34, r: 14, t: 14, b: 26 };
  function draw(hov = null) {
    const W = host.clientWidth || 600, H = height;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('width', W); svg.setAttribute('height', H);
    if (!points.length) { svg.innerHTML = ''; return; }
    const ys = points.map((p) => p.y); const hi0 = Math.max(...ys, avgLine ?? 0), lo = zero ? 0 : Math.max(0, Math.floor((Math.min(...ys) - (hi0 - Math.min(...ys)) * 0.15) / 10) * 10), hi = zero ? Math.max(1, Math.ceil(hi0 * 1.15)) : Math.ceil((hi0 + (hi0 - Math.min(...ys)) * 0.15 + 1) / 10) * 10;
    const X = (i) => PAD.l + (points.length === 1 ? (W - PAD.l - PAD.r) / 2 : (i / (points.length - 1)) * (W - PAD.l - PAD.r));
    const Y = (v) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
    const ticks = [0, 1, 2, 3].map((k) => lo + ((hi - lo) * k) / 3);
    const path = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
    const xl = [0, Math.floor((points.length - 1) / 2), points.length - 1].filter((v, i, a) => a.indexOf(v) === i);
    svg.innerHTML = `
      ${ticks.map((t) => `<line x1="${PAD.l}" x2="${W - PAD.r}" y1="${Y(t)}" y2="${Y(t)}" stroke="#1f1f1f"/><text x="${PAD.l - 8}" y="${Y(t) + 4}" text-anchor="end" fill="#78766d" font-size="11">${Number.isInteger(t) ? t : t.toFixed(1)}</text>`).join('')}
      ${avgLine != null ? `<line x1="${PAD.l}" x2="${W - PAD.r}" y1="${Y(avgLine)}" y2="${Y(avgLine)}" stroke="#78766d" stroke-dasharray="3 5"/><text x="${W - PAD.r}" y="${Y(avgLine) - 6}" text-anchor="end" fill="#aaa79c" font-size="11.5">Average ${avgLine.toFixed(1)}</text>` : ''}
      <path d="${path}L${X(points.length - 1)},${Y(lo)}L${X(0)},${Y(lo)}Z" fill="${color}" fill-opacity=".10"/>
      <path d="${path}" fill="none" stroke="${color}" stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round"/>
      ${points.length <= 40 ? points.map((p, i) => `<circle cx="${X(i)}" cy="${Y(p.y)}" r="3.5" fill="${color}" stroke="#141414" stroke-width="2"/>`).join('') : ''}
      ${hov != null ? `<line x1="${X(hov)}" x2="${X(hov)}" y1="${PAD.t}" y2="${H - PAD.b}" stroke="#aaa79c" stroke-opacity=".5"/><circle cx="${X(hov)}" cy="${Y(points[hov].y)}" r="6" fill="${color}" stroke="#141414" stroke-width="2.5"/>` : ''}
      ${xl.map((i) => `<text x="${X(i)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}" fill="#78766d" font-size="11.5">${esc(points[i].x)}</text>`).join('')}`;
    svg._X = X;
  }
  svg.addEventListener('pointermove', (e) => {
    const r = svg.getBoundingClientRect(); const rel = (e.clientX - r.left - PAD.l) / (r.width - PAD.l - PAD.r);
    const i = Math.max(0, Math.min(points.length - 1, Math.round(rel * (points.length - 1)))); draw(i);
    tip.hidden = false; tip.innerHTML = `<b>${fmt(points[i].y)}</b> ${esc(yLabel)}<br><span class="muted">${esc(points[i].tip || points[i].x)}</span>`;
    tip.style.left = Math.min(r.width - 160, Math.max(4, (svg._X(i)) + 12)) + 'px'; tip.style.top = '10px';
  });
  svg.addEventListener('pointerleave', () => { tip.hidden = true; draw(); });
  new ResizeObserver(() => draw()).observe(host); draw();
}

/** Horizontal bars with direct labels: [{label, value, max?, sub?, color?}] */
export function barList(items, { fmt = (v) => v } = {}) {
  const max = Math.max(...items.map((i) => i.max ?? i.value), 0.0001);
  return items.map((i) => `<div class="barrow"><div class="barlabel"><span>${esc(i.label)}</span><b class="num">${esc(fmt(i.value))}</b></div><div class="bartrack"><i style="width:${Math.max(2, (i.value / max) * 100)}%;${i.color ? `background:${i.color}` : ''}"></i></div>${i.sub ? `<div class="dim" style="font-size:12.5px">${esc(i.sub)}</div>` : ''}</div>`).join('');
}
