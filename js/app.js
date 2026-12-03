import { PATTERNS } from './patterns.js';
import { VERSION } from './version.js';
import { buildPattern, placeShapes, axisLines, allowedRotations, makeTransform } from './geometry.js';

// Size 100% for each pattern: a comfortable, chunky starting point on a
// 1080px short edge (pattern units are the original 1920 x 1080 artboards).
const BASE = { 1: 2.2, 2: 2.4, 3: 1.5, 4: 1.7, 5: 2.6, 6: 2.6, 7: 1.7 };

const PRESETS = [
  ['HD landscape', 1920, 1080],
  ['Square post', 1080, 1080],
  ['Portrait post', 1080, 1350],
  ['Story / vertical video', 1080, 1920],
  ['LinkedIn post', 1200, 627],
  ['LinkedIn banner', 1584, 396],
  ['Email header', 1200, 400],
  ['Letter (8.5 × 11 in @ 300 dpi)', 2550, 3300],
];

const STYLES = {
  white: { label: 'White on Gray 300', bg: '#EAEAEA', fill: '#FFFFFF' },
  gray: { label: 'Gray on white', bg: '#FFFFFF', fill: '#C1C3C2' },
  lines: { label: 'Outlines', bg: '#FFFFFF', fill: 'none', stroke: '#0033A0' },
};

const DEFAULTS = { n: 1, W: 1920, H: 1080, gap: 10, size: 100, rotation: 0, ox: 0, oy: 0, snap: true, style: 'gray', ghost: true };
const HAD_HASH = location.hash.length > 1;
const S = { ...DEFAULTS, ...readHash() };

const $ = id => document.getElementById(id);
const stage = $('stage'), view = $('view');
const NS = 'http://www.w3.org/2000/svg';

const pattern = () => PATTERNS[S.n - 1];
const scaleOf = st => BASE[st.n] * (st.size / 100) * Math.min(st.W, st.H) / 1080;
const engineState = (st = S) => ({ pattern: PATTERNS[st.n - 1], W: st.W, H: st.H, gap: st.gap, scale: scaleOf(st), rotation: st.rotation, ox: st.ox, oy: st.oy });

let viewFit = { v: 1, x0: 0, y0: 0 };
let last = null;

// ---------------- UI setup ----------------
$('version').textContent = 'v' + VERSION;

function thumbSVG(pat) {
  const st = { pattern: pat, W: 120, H: 120, gap: 3, scale: BASE[pat.num] * 0.2, rotation: 0, ox: 0, oy: 0 };
  const r = buildPattern(st);
  return `<svg viewBox="0 0 120 120" xmlns="${NS}"><rect width="120" height="120" fill="#fff"/>${r.segments.map(s => `<path d="${s.d}" fill="#C1C3C2"/>`).join('')}</svg>`;
}
PATTERNS.forEach(p => {
  const b = document.createElement('button');
  b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.n = p.num;
  b.title = `Pattern ${String(p.num).padStart(2, '0')} · ${p.name}`;
  b.innerHTML = thumbSVG(p) + `<span class="num">${String(p.num).padStart(2, '0')}</span>`;
  b.onclick = () => { setState({ n: p.num, ox: 0, oy: 0, size: 100, rotation: allowedRotations(p).includes(S.rotation) ? S.rotation : 0 }); autoFit(); };
  $('patternList').appendChild(b);
});

PRESETS.forEach(([name, w, h], i) => {
  const o = document.createElement('option'); o.value = i; o.textContent = `${name} — ${w} × ${h}`; $('preset').appendChild(o);
});
const custom = document.createElement('option'); custom.value = 'custom'; custom.textContent = 'Custom'; $('preset').appendChild(custom);
$('preset').onchange = e => { if (e.target.value === 'custom') return; const [, w, h] = PRESETS[+e.target.value]; setState({ W: w, H: h }); };
$('zoneW').onchange = e => setState({ W: clamp(Math.round(+e.target.value || S.W), 50, 20000) });
$('zoneH').onchange = e => setState({ H: clamp(Math.round(+e.target.value || S.H), 50, 20000) });

$('gapRange').oninput = e => setState({ gap: +e.target.value });
$('gapNum').onchange = e => setState({ gap: clamp(+e.target.value || 0, 0, 1000) });
$('sizeRange').oninput = e => setState({ size: +e.target.value });
$('sizeNum').onchange = e => setState({ size: clamp(+e.target.value || 100, 10, 2000) });

Object.entries(STYLES).forEach(([k, s]) => {
  const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.k = k; b.textContent = s.label;
  b.onclick = () => setState({ style: k }); $('styleList').appendChild(b);
});
$('ghost').onchange = e => setState({ ghost: e.target.checked });
$('snap').onchange = e => setState({ snap: e.target.checked });
$('btnCenter').onclick = () => setState({ ox: 0, oy: 0 });
$('btnAlign').onclick = () => alignEdges();
$('btnFitH').onclick = () => fitAxis('y');
$('btnFitW').onclick = () => fitAxis('x');

function syncControls() {
  document.querySelectorAll('#patternList button').forEach(b => b.setAttribute('aria-checked', +b.dataset.n === S.n));
  $('patternName').textContent = `Pattern ${String(S.n).padStart(2, '0')} · ${pattern().name}`;
  const pi = PRESETS.findIndex(([, w, h]) => w === S.W && h === S.H);
  $('preset').value = pi >= 0 ? pi : 'custom';
  $('zoneW').value = S.W; $('zoneH').value = S.H;
  $('gapRange').value = Math.min(S.gap, 80); $('gapNum').value = S.gap;
  $('sizeRange').value = clamp(S.size, 40, 400); $('sizeNum').value = Math.round(S.size);
  const rl = $('rotList'); rl.innerHTML = '';
  allowedRotations(pattern()).forEach(a => {
    const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'radio');
    b.textContent = a + '°'; b.setAttribute('aria-checked', a === S.rotation);
    b.onclick = () => setState({ rotation: a }); rl.appendChild(b);
  });
  document.querySelectorAll('#styleList button').forEach(b => b.setAttribute('aria-checked', b.dataset.k === S.style));
  $('ghost').checked = S.ghost; $('snap').checked = S.snap;
}

// ---------------- rendering ----------------
function computeFit() {
  const sw = stage.clientWidth, sh = stage.clientHeight, pad = 56;
  const v = Math.max(0.01, Math.min((sw - pad * 2) / S.W, (sh - pad * 2) / S.H));
  viewFit = { v, x0: (sw - S.W * v) / 2, y0: (sh - S.H * v) / 2, sw, sh };
}

function render() {
  computeFit();
  const { v, x0, y0, sw, sh } = viewFit;
  const st = engineState();
  const t0 = performance.now();
  const res = buildPattern(st);
  last = { st, res };
  const sty = STYLES[S.style];
  const vb = [-x0 / v, -y0 / v, sw / v, sh / v];
  view.setAttribute('viewBox', vb.join(' '));
  let html = '';
  if (S.ghost) {
    const ghost = placeShapes(st, [vb[0], vb[1], vb[0] + vb[2], vb[1] + vb[3]]);
    if (ghost.length < 6000) {
      html += `<g fill="none" stroke="#c9cbca" stroke-width="1" vector-effect="non-scaling-stroke">` +
        ghost.map(g => `<polygon vector-effect="non-scaling-stroke" points="${g.poly.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}"/>`).join('') + '</g>';
    }
  }
  html += `<rect x="0" y="0" width="${S.W}" height="${S.H}" fill="${sty.bg}" stroke="#d6d7d7" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
  html += `<g fill="${sty.fill}"${sty.stroke ? ` stroke="${sty.stroke}" stroke-width="1" vector-effect="non-scaling-stroke"` : ''}>` +
    res.segments.map(s => `<path d="${s.d}"${sty.stroke ? ' vector-effect="non-scaling-stroke"' : ''}/>`).join('') + '</g>';
  view.innerHTML = html;
  const ms = performance.now() - t0;
  status(res, ms);
}

function edgeState() {
  const st = engineState();
  const h = st.gap / 2, m = [h, h, st.W - h, st.H - h];
  const L = linesAround(S, 0.15);
  const near = (arr, v) => arr.some(x => Math.abs(x - v) < 0.01);
  const X = snapX(L), Y = snapY(L);
  return { T: near(Y, m[1]), B: near(Y, m[3]), L: near(X, m[0]), R: near(X, m[2]) };
}

function status(res, ms) {
  const e = edgeState();
  const chip = (k, label) => `<span class="edge${e[k] ? ' on' : ''}" title="${label} edge ${e[k] ? 'lines up with the pattern' : 'cuts through shapes'}">${k}</span>`;
  $('status').innerHTML =
    `<span><b>${res.segments.length}</b> shapes</span>` +
    (res.removed ? `<span><b>${res.removed}</b> sliver${res.removed > 1 ? 's' : ''} removed</span>` : '') +
    `<span class="edges">Edges aligned ${chip('T', 'Top')}${chip('B', 'Bottom')}${chip('L', 'Left')}${chip('R', 'Right')}</span>` +
    `<span>${S.W} × ${S.H} px · gap ${S.gap}px · corner radius ${+(S.gap / 2).toFixed(2)}px</span>` +
    `<span style="margin-left:auto">${ms.toFixed(0)} ms</span>`;
}

let raf = 0;
function setState(patch, { hash = true } = {}) {
  Object.assign(S, patch);
  syncControls();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(render);
  if (hash) writeHash();
}

// ---------------- positioning helpers ----------------
// Move the pattern by (dx, dy) zone px.
function shifted(st, dx, dy) {
  const T = makeTransform(engineState(st));
  const [ox, oy] = T.inv(st.W / 2 - dx, st.H / 2 - dy);
  return { ox, oy };
}

// Snap targets: straight pattern lines along this axis (at the current
// rotation) and the points where pattern lines meet.
const snapX = L => L.sx || (L.sx = [...L.xs, ...L.vx].sort((a, b) => a - b));
const snapY = L => L.sy || (L.sy = [...L.ys, ...L.vy].sort((a, b) => a - b));

function maskOf(st) { const h = st.gap / 2; return [h, h, st.W - h, st.H - h]; }

function bestSnap(lines, targets, delta) {
  let best = null;
  for (const t of targets) for (const l of lines) {
    const d = t - (l + delta);
    if (!best || Math.abs(d) < Math.abs(best)) best = d;
  }
  return best;
}

function linesAround(st, grow = 0.6) {
  const m = maskOf(st), w = m[2] - m[0], h = m[3] - m[1];
  return axisLines(engineState(st), [m[0] - w * grow, m[1] - h * grow, m[2] + w * grow, m[3] + h * grow]);
}

function alignEdges(silent = false) {
  const m = maskOf(S), L = linesAround(S, 0.1);
  // only nudge when a line or corner is reasonably close; otherwise leave that axis alone
  let dy = bestSnap(snapY(L), [m[1], m[3]], 0), dx = bestSnap(snapX(L), [m[0], m[2]], 0);
  if (dy === null || Math.abs(dy) > S.H * 0.08) dy = 0;
  if (dx === null || Math.abs(dx) > S.W * 0.08) dx = 0;
  if (!dx && !dy) { if (!silent) flash('Nothing close enough to align — drag nearer an edge first.'); return; }
  setState(shifted(S, dx, dy));
}

// Change size a little so two pattern lines meet both edges of one axis.
function fitAxis(axis, silent = false) {
  const m = maskOf(S);
  const L = linesAround(S, 0.8);
  const arr = axis === 'y' ? snapY(L) : snapX(L);
  const lo = axis === 'y' ? m[1] : m[0], hi = axis === 'y' ? m[3] : m[2];
  const c = axis === 'y' ? S.H / 2 : S.W / 2;
  const span = hi - lo;
  let best = null;
  for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
    const ratio = span / (arr[j] - arr[i]);
    if (ratio < 0.7 || ratio > 1.45) continue;
    const score = Math.abs(Math.log(ratio));
    if (!best || score < best.score - 1e-9) best = { score, ratio, a: arr[i] };
  }
  if (!best) { if (!silent) flash('No nearby fit at this size — try resizing first.'); return false; }
  const size = S.size * best.ratio;
  const newA = c + (best.a - c) * best.ratio;   // where line a lands after scaling about the centre
  const d = lo - newA;
  const next = { ...S, size };
  const pos = shifted(next, axis === 'x' ? d : 0, axis === 'y' ? d : 0);
  setState({ size, ...pos });
  return true;
}

// Start each pattern from a clean crop: lines on the top and bottom edges,
// and on a side edge where one is close.
function autoFit() {
  fitAxis(S.H >= S.W ? 'x' : 'y', true);
  alignEdges(true);
}

let flashT = 0;
function flash(msg) {
  const el = $('status'); const prev = el.innerHTML;
  el.innerHTML = `<b>${msg}</b>`; clearTimeout(flashT); flashT = setTimeout(() => { el.innerHTML = prev; }, 2200);
}

// ---------------- interaction ----------------
let drag = null;
stage.addEventListener('pointerdown', e => {
  stage.setPointerCapture(e.pointerId); stage.classList.add('dragging'); stage.focus();
  drag = { x: e.clientX, y: e.clientY, st: { ...S }, lines: S.snap ? linesAround(S, 0.6) : null };
});
stage.addEventListener('pointermove', e => {
  if (!drag) return;
  let dx = (e.clientX - drag.x) / viewFit.v, dy = (e.clientY - drag.y) / viewFit.v;
  if (drag.lines) {
    const m = maskOf(drag.st), thr = 8 / viewFit.v;
    const sy = bestSnap(snapY(drag.lines), [m[1], m[3]], dy);
    const sx = bestSnap(snapX(drag.lines), [m[0], m[2]], dx);
    if (sy !== null && Math.abs(sy) < thr) dy += sy;
    if (sx !== null && Math.abs(sx) < thr) dx += sx;
  }
  setState(shifted(drag.st, dx, dy), { hash: false });
});
const endDrag = () => { if (drag) { drag = null; stage.classList.remove('dragging'); writeHash(); } };
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);

stage.addEventListener('wheel', e => {
  e.preventDefault();
  const f = Math.exp(-e.deltaY * 0.0015);
  const size = clamp(S.size * f, 10, 2000);
  // keep the pattern point under the cursor fixed
  const r = stage.getBoundingClientRect();
  const zx = (e.clientX - r.left - viewFit.x0) / viewFit.v, zy = (e.clientY - r.top - viewFit.y0) / viewFit.v;
  const p = makeTransform(engineState()).inv(zx, zy);
  const nxt = { ...S, size };
  const q = makeTransform(engineState(nxt)).inv(zx, zy);
  setState({ size, ox: S.ox + p[0] - q[0], oy: S.oy + p[1] - q[1] });
}, { passive: false });

stage.addEventListener('keydown', e => {
  const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!k) return;
  e.preventDefault();
  const step = (e.shiftKey ? 10 : 1);
  setState(shifted(S, k[0] * step, k[1] * step));
});

new ResizeObserver(() => render()).observe(stage);

// ---------------- state in the URL ----------------
function writeHash() {
  const keys = ['n', 'W', 'H', 'gap', 'size', 'rotation', 'ox', 'oy', 'style'];
  const q = keys.map(k => `${k}=${typeof S[k] === 'number' ? +S[k].toFixed(4) : S[k]}`).join('&');
  history.replaceState(null, '', '#' + q + (S.ghost ? '' : '&ghost=0') + (S.snap ? '' : '&snap=0'));
}
function readHash() {
  const o = {};
  for (const part of location.hash.replace(/^#/, '').split('&')) {
    const [k, v] = part.split('=');
    if (!k || v === undefined) continue;
    if (k === 'style') { if (STYLES[v]) o.style = v; }
    else if (k === 'ghost' || k === 'snap') o[k] = v !== '0';
    else if (['n', 'W', 'H', 'gap', 'size', 'rotation', 'ox', 'oy'].includes(k) && isFinite(+v)) o[k] = +v;
  }
  if (o.n && !PATTERNS[o.n - 1]) delete o.n;
  return o;
}

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

// Small scripting hook (handy for testing and for agents).
window.PatternStudio = {
  version: VERSION,
  get: () => ({ ...S }),
  set: patch => setState(patch),
  svg: () => {
    const { st, res } = last; const sty = STYLES[S.style];
    return `<svg xmlns="${NS}" width="${st.W}" height="${st.H}" viewBox="0 0 ${st.W} ${st.H}"><rect width="100%" height="100%" fill="${sty.bg}"/>` +
      res.segments.map(s => `<path d="${s.d}" fill="${sty.fill}"/>`).join('') + '</svg>';
  },
  alignEdges, fitHeight: () => fitAxis('y'), fitWidth: () => fitAxis('x'),
};

syncControls();
if (!HAD_HASH) autoFit();
render();
