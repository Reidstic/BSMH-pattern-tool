import { PATTERNS } from './patterns.js';
import { VERSION } from './version.js';
import { buildPattern, placeShapes, axisLines, allowedRotations, makeTransform } from './geometry.js';

// Pattern size 100% = the size the tool starts each pattern at in an
// HD (1920 x 1080) zone: centred, with lines on the top and bottom edges.
// It scales with the zone's short edge, so 100% looks similar at any size.
// (Pattern units are the original 1920 x 1080 artboards.)
const BASE = { 1: 3.6198, 2: 2.2291, 3: 1.5463, 4: 1.6512, 5: 2.8896, 6: 2.4768, 7: 1.8576 };

// The most the pattern may be stretched to meet all four edges (3%).
const MAX_STRETCH = 0.03;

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

// Preview colours for now; real colour comes with the Color tab.
const LOOK = { bg: '#EAEAEA', fill: '#FFFFFF' };

const NUM_KEYS = ['n', 'W', 'H', 'gap', 'size', 'rotation', 'ox', 'oy', 'sx', 'sy'];
const DEFAULTS = { n: 1, W: 1920, H: 1080, gap: 10, size: 100, rotation: 0, ox: 128, oy: 0, sx: 1, sy: 1 };
const HAD_HASH = location.hash.length > 1;
const S = { ...DEFAULTS, ...readHash() };

const $ = id => document.getElementById(id);
const stage = $('stage'), view = $('view');
const NS = 'http://www.w3.org/2000/svg';

const pattern = () => PATTERNS[S.n - 1];
const scaleOf = st => BASE[st.n] * (st.size / 100) * Math.min(st.W, st.H) / 1080;
const engineState = (st = S) => ({ pattern: PATTERNS[st.n - 1], W: st.W, H: st.H, gap: st.gap, scale: scaleOf(st), rotation: st.rotation, ox: st.ox, oy: st.oy, stretchX: st.sx, stretchY: st.sy });
const isStretched = (st = S) => Math.abs(st.sx - 1) > 1e-6 || Math.abs(st.sy - 1) > 1e-6;

let viewFit = { v: 1, x0: 0, y0: 0 };
let last = null;
let pick = null;           // shape picking: { mode: 'fit' | 'center', ids: [] } or null
let hoverId = null, lastHover = null;

// ---------------- tabs ----------------
const TABS = [...document.querySelectorAll('.tabs [role=tab]')];
let activeTab = 0;
function selectTab(i) {
  const t = TABS[i];
  if (!t) return;
  activeTab = i;
  if (i !== 0) exitPick();
  requestAnimationFrame(render);
  TABS.forEach(x => {
    const on = x === t;
    x.setAttribute('aria-selected', on);
    $(x.getAttribute('aria-controls')).hidden = !on;
  });
}
TABS.forEach((t, i) => { t.onclick = () => selectTab(i); });

// ---------------- pattern list ----------------
$('version').textContent = 'v' + VERSION;

// Swatches: a few big shapes, lined up with the swatch edges. Try a range of
// sizes and keep the crop with the fewest tiny bits at the edges.
function thumbSVG(pat) {
  let best = null;
  for (let size = 140; size <= 260; size += 5) {
    let st = { n: pat.num, W: 120, H: 120, gap: 4, size, rotation: 0, ox: pat.anchor[0], oy: pat.anchor[1], sx: 1, sy: 1 };
    const f = fitAxisPatch(st, 'y', { centered: true, range: [0.95, 1.05] });
    if (f) st = { ...st, ...f };
    const m = maskOf(st), L = linesAround(st, 0.1);
    const dx = bestSnap(snapX(L), [m[0], m[2]], 0);
    if (dx !== null && Math.abs(dx) < 15) st = { ...st, ...shifted(st, dx, 0) };
    const r = buildPattern(engineState(st));
    const score = r.tiny * 10 + r.removed * 3 + Math.abs(size - 190) / 50;
    if (!best || score < best.score) best = { score, r };
  }
  return `<svg viewBox="0 0 120 120" xmlns="${NS}"><rect width="120" height="120" fill="${LOOK.bg}"/>${best.r.segments.map(s => `<path d="${s.d}" fill="#fff"/>`).join('')}</svg>`;
}
function buildPatternList() {
PATTERNS.forEach(p => {
  const b = document.createElement('button');
  b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.n = p.num;
  b.title = `Pattern ${String(p.num).padStart(2, '0')} · ${p.name}`;
  b.innerHTML = thumbSVG(p) + `<span class="num">${String(p.num).padStart(2, '0')}</span>`;
  b.onclick = () => {
    exitPick();
    const rot = allowedRotations(p).includes(S.rotation) ? S.rotation : 0;
    setState({ n: p.num, ox: p.anchor[0], oy: p.anchor[1], size: 100, rotation: rot, sx: 1, sy: 1 });
    autoFit();
  };
  $('patternList').appendChild(b);
});
}

// ---------------- zone ----------------
PRESETS.forEach(([name, w, h], i) => {
  const o = document.createElement('option'); o.value = i; o.textContent = `${name} — ${w} × ${h}`; $('preset').appendChild(o);
});
const custom = document.createElement('option'); custom.value = 'custom'; custom.textContent = 'Custom'; $('preset').appendChild(custom);
$('preset').onchange = e => { if (e.target.value === 'custom') return; const [, w, h] = PRESETS[+e.target.value]; setState({ W: w, H: h }); };
$('zoneW').onchange = e => setState({ W: clamp(Math.round(+e.target.value || S.W), 50, 20000) });
$('zoneH').onchange = e => setState({ H: clamp(Math.round(+e.target.value || S.H), 50, 20000) });

// ---------------- gap & size ----------------
$('gapRange').oninput = e => setState({ gap: Math.round(+e.target.value) });
$('gapNum').onchange = e => setState({ gap: clamp(Math.round(+e.target.value || 0), 0, 1000) });
$('sizeRange').oninput = e => setState({ size: +e.target.value });
$('sizeNum').onchange = e => setState({ size: clamp(+e.target.value || 100, 10, 2000) });

// ---------------- rotation dial ----------------
const dial = $('dial');
function drawDial() {
  const rots = allowedRotations(pattern());
  const sym = pattern().symmetry || 360;
  const C = 80, R = 52;
  const pt = (deg, r) => { const a = (deg - 90) * Math.PI / 180; return [C + r * Math.cos(a), C + r * Math.sin(a)]; };
  let h = `<circle class="ring" cx="${C}" cy="${C}" r="${R}"/>`;
  // ticks for every equivalent angle around the circle; labels for the distinct ones
  for (let k = 0; k * sym < 360; k++) for (const a of rots) {
    const deg = a + k * sym, on = a === S.rotation, main = k === 0;
    const [x1, y1] = pt(deg, R - 7), [x2, y2] = pt(deg, R + 1);
    h += `<line class="tick${main ? ' main' : ''}${on ? ' on' : ''}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    if (main) { const [lx, ly] = pt(deg, R + 15); h += `<text class="lbl${on ? ' on' : ''}" x="${lx}" y="${ly}">${a}°</text>`; }
  }
  const [hx, hy] = pt(S.rotation, R - 12);
  h += `<line class="hand" x1="${C}" y1="${C}" x2="${hx}" y2="${hy}"/><circle class="knob" cx="${hx}" cy="${hy}" r="5"/>`;
  h += `<text class="val" x="${C}" y="${C + 22}">${S.rotation}°</text>`;
  dial.innerHTML = h;
  dial.setAttribute('aria-valuenow', S.rotation);
  dial.setAttribute('aria-valuetext', S.rotation + ' degrees');
  $('rotHint').textContent = sym < 360
    ? `Pattern ${String(S.n).padStart(2, '0')} looks the same turned ${sym}°, so only ${rots.length} distinct angles are offered.`
    : `${rots.length} angles that keep the pattern's lines on the grid.`;
}
function rotationFromPointer(e) {
  const r = dial.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width * 160 - 80, y = (e.clientY - r.top) / r.height * 160 - 80;
  const deg = (Math.atan2(y, x) * 180 / Math.PI + 90 + 360) % 360;
  const rots = allowedRotations(pattern()), sym = pattern().symmetry || 360;
  let best = rots[0], bd = 1e9;
  for (let k = 0; k * sym < 360; k++) for (const a of rots) {
    const d = Math.abs(((deg - (a + k * sym)) % 360 + 540) % 360 - 180);
    if (d < bd) { bd = d; best = a; }
  }
  return best;
}
let dialDrag = false;
dial.addEventListener('pointerdown', e => { dialDrag = true; dial.setPointerCapture(e.pointerId); setRotation(rotationFromPointer(e)); });
dial.addEventListener('pointermove', e => { if (dialDrag) setRotation(rotationFromPointer(e)); });
dial.addEventListener('pointerup', () => { dialDrag = false; });
dial.addEventListener('keydown', e => {
  const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const rots = allowedRotations(pattern());
  const i = rots.indexOf(S.rotation);
  setRotation(rots[(i + step + rots.length) % rots.length]);
});
function setRotation(a) {
  if (a === S.rotation) return;
  setState({ rotation: a });
}

// ---------------- position buttons ----------------
$('btnCenter').onclick = () => { setState({ ox: pattern().anchor[0], oy: pattern().anchor[1] }); alignEdges(true, 0.03); };
$('btnAlign').onclick = () => alignBest();
$('btnFitH').onclick = () => fitNearest('y');
$('btnFitW').onclick = () => fitNearest('x');
$('btnShapes').onclick = () => (pick && pick.mode === 'fit' ? exitPick() : enterPick('fit'));
$('btnCenterShape').onclick = () => (pick && pick.mode === 'center' ? exitPick() : enterPick('center'));
document.querySelectorAll('.dp[data-edge]').forEach(b => { b.onclick = () => alignEdge(b.dataset.edge); });

function syncControls() {
  document.querySelectorAll('#patternList button').forEach(b => b.setAttribute('aria-checked', +b.dataset.n === S.n));
  $('patternName').textContent = `Pattern ${String(S.n).padStart(2, '0')} · ${pattern().name}`;
  const pi = PRESETS.findIndex(([, w, h]) => w === S.W && h === S.H);
  $('preset').value = pi >= 0 ? pi : 'custom';
  $('zoneW').value = S.W; $('zoneH').value = S.H;
  $('gapRange').value = Math.min(S.gap, 80); $('gapNum').value = S.gap;
  $('sizeRange').value = clamp(S.size, 40, 400); $('sizeNum').value = Math.round(S.size);
  $('btnShapes').classList.toggle('active', !!pick && pick.mode === 'fit');
  $('btnCenterShape').classList.toggle('active', !!pick && pick.mode === 'center');
  drawDial();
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
  const res = buildPattern(st);
  last = { st, res };
  const vb = [-x0 / v, -y0 / v, sw / v, sh / v];
  view.setAttribute('viewBox', vb.join(' '));
  const px = 1 / v; // one screen pixel in zone units
  let html = '';
  // the uncut pattern beyond the zone shows while editing the pattern only
  if (activeTab === 0) {
    const ghost = placeShapes(st, [vb[0], vb[1], vb[0] + vb[2], vb[1] + vb[3]]);
    if (ghost.length < 6000) {
      html += `<g fill="none" stroke="#c9cbca" stroke-width="${px}">` +
        ghost.map(g => `<polygon points="${g.poly.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}"/>`).join('') + '</g>';
    }
  }
  html += `<rect x="0" y="0" width="${S.W}" height="${S.H}" fill="${LOOK.bg}" stroke="#d6d7d7" stroke-width="${px}"/>`;
  html += `<g fill="${LOOK.fill}">` + res.segments.map(s => `<path data-sid="${s.shapeId}" d="${s.d}"/>`).join('') + '</g>';
  // warnings and selection drawn on top (editor only, never exported)
  const tiny = res.segments.filter(s => s.tiny);
  if (tiny.length) html += `<g fill="none" stroke="#E35205" stroke-width="${2 * px}" stroke-dasharray="${5 * px} ${3 * px}" pointer-events="none">` + tiny.map(s => `<path d="${s.d}"/>`).join('') + '</g>';
  if (pick && pick.ids.length) {
    const sel = res.shapes.filter(s => pick.ids.includes(s.id));
    html += `<g fill="rgba(0,51,160,.18)" stroke="#0033A0" stroke-width="${2.5 * px}" pointer-events="none">` +
      sel.map(s => `<polygon points="${s.poly.map(p => p.join(',')).join(' ')}"/>`).join('') + '</g>';
  }
  html += `<g id="hoverLayer" fill="rgba(0,51,160,.12)" stroke="#93A9D7" stroke-width="${2 * px}" pointer-events="none"></g>`;
  view.innerHTML = html;
  hoverId = null; drawHover(lastHover);
  stage.classList.toggle('picking', !!pick);
  status(res);
  gapHint(res);
  banner();
}

function edgeState(st = S) {
  const m = maskOf(st);
  const L = linesAround(st, 0.15);
  const near = (arr, v) => arr.some(x => Math.abs(x - v) < 0.01);
  const X = snapX(L), Y = snapY(L);
  return { T: near(Y, m[1]), B: near(Y, m[3]), L: near(X, m[0]), R: near(X, m[2]) };
}

function status(res) {
  const e = edgeState();
  const chip = (k, label) => `<span class="edge${e[k] ? ' on' : ''}" title="${label} edge ${e[k] ? 'lines up with the pattern' : 'cuts through shapes'}">${k}</span>`;
  $('status').innerHTML =
    `<span><b>${res.segments.length}</b> shapes</span>` +
    (res.tiny ? `<span class="warn" title="Outlined in orange on the preview. Try moving or resizing the pattern so the edges land on lines.">⚠ ${res.tiny} tiny shape${res.tiny > 1 ? 's' : ''} at the edges</span>` : '') +
    (res.gapTooBig ? `<span class="warn" title="Gaps should be no more than half the width of the smallest shapes.">⚠ Gap is too large for this pattern size (max ${res.maxGap}px)</span>` : '') +
    (res.removed ? `<span><b>${res.removed}</b> sliver${res.removed > 1 ? 's' : ''} removed</span>` : '') +
    `<span class="edges">Edges aligned ${chip('T', 'Top')}${chip('B', 'Bottom')}${chip('L', 'Left')}${chip('R', 'Right')}</span>` +
    `<span>${S.W} × ${S.H} px · gap ${S.gap}px · corner radius ${+(S.gap / 2).toFixed(1)}px</span>`;
}

function gapHint(res) {
  const el = $('gapHint');
  el.className = 'hint' + (res.gapTooBig ? ' warn' : '');
  el.textContent = res.gapTooBig
    ? `Too large for this pattern size: keep the gap at ${res.maxGap}px or less, or make the pattern bigger.`
    : `Space between shapes and the outer margin. Corners round to half the gap. Up to ${res.maxGap}px works at this size.`;
}

function banner() {
  const b = $('banner');
  if (pick && pick.mode === 'center') {
    b.className = 'banner info'; b.hidden = false;
    b.innerHTML = `<span><b>Center on shape:</b> click the shape the crop should centre on.</span><button id="pkX">Cancel</button>`;
    $('pkX').onclick = () => exitPick();
  } else if (pick) {
    b.className = 'banner info'; b.hidden = false;
    const n = pick.ids.length;
    b.innerHTML = `<span><b>Fit to shapes:</b> click one or two shapes (${n} selected), then choose how they should fill the zone.</span>` +
      `<button class="primary" id="pkV" ${n ? '' : 'disabled'}>Fill top to bottom</button>` +
      `<button class="primary" id="pkH" ${n ? '' : 'disabled'}>Fill left to right</button>` +
      `<button id="pkX">Done</button>`;
    $('pkV').onclick = () => fitShapes('y');
    $('pkH').onclick = () => fitShapes('x');
    $('pkX').onclick = () => exitPick();
  } else if (isStretched()) {
    b.className = 'banner'; b.hidden = false;
    const pct = v => (v >= 1 ? '+' : '') + ((v - 1) * 100).toFixed(1) + '%';
    const parts = [];
    if (Math.abs(S.sx - 1) > 1e-6) parts.push(`${pct(S.sx)} wide`);
    if (Math.abs(S.sy - 1) > 1e-6) parts.push(`${pct(S.sy)} tall`);
    b.innerHTML = `<span>⚠ <b>Pattern stretched</b> ${parts.join(', ')} — angles are slightly off true. Moving, resizing or rotating the pattern removes it.</span><button id="unstretch">Remove stretch</button>`;
    $('unstretch').onclick = () => setState({ sx: 1, sy: 1 });
  } else { b.hidden = true; b.innerHTML = ''; }
}

let raf = 0;
const CLEARS_STRETCH = ['n', 'W', 'H', 'size', 'rotation', 'ox', 'oy'];
function setState(patch, { hash = true, record = true } = {}) {
  // panning, resizing, rotating or changing the zone removes any stretch
  if (!('sx' in patch) && CLEARS_STRETCH.some(k => k in patch && patch[k] !== S[k])) { patch = { ...patch, sx: 1, sy: 1 }; }
  Object.assign(S, patch);
  syncControls();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(render);
  if (hash) writeHash();
  if (record) scheduleCommit();
}

// ---------------- undo / redo ----------------
// Every change is recorded. Quick runs of changes (a slider drag, scrolling,
// one button that moves and resizes) are grouped into a single step.
const HIST_KEYS = ['n', 'W', 'H', 'gap', 'size', 'rotation', 'ox', 'oy', 'sx', 'sy'];
const snap = () => Object.fromEntries(HIST_KEYS.map(k => [k, S[k]]));
const sameSnap = (a, b) => HIST_KEYS.every(k => a[k] === b[k]);
const hist = { list: [], i: -1 };
let commitT = 0;
function commit() {
  clearTimeout(commitT); commitT = 0;
  const s = snap();
  if (hist.i >= 0 && sameSnap(hist.list[hist.i], s)) return;
  hist.list.splice(hist.i + 1);
  hist.list.push(s);
  if (hist.list.length > 200) hist.list.shift();
  hist.i = hist.list.length - 1;
  syncHistory();
}
function scheduleCommit() { clearTimeout(commitT); commitT = setTimeout(commit, 400); syncHistory(); }
function undo() {
  if (commitT) commit();
  if (hist.i <= 0) return;
  hist.i--; exitPick(); setState({ ...hist.list[hist.i] }, { record: false }); syncHistory();
}
function redo() {
  if (commitT) commit();
  if (hist.i >= hist.list.length - 1) return;
  hist.i++; exitPick(); setState({ ...hist.list[hist.i] }, { record: false }); syncHistory();
}
function syncHistory() {
  $('btnUndo').disabled = hist.i <= 0 && !commitT;
  $('btnRedo').disabled = hist.i >= hist.list.length - 1;
}
$('btnUndo').onclick = undo;
$('btnRedo').onclick = redo;

// ---------------- positioning helpers ----------------
// Move the pattern by (dx, dy) zone px.
function shifted(st, dx, dy) {
  const T = makeTransform(engineState(st));
  const [ox, oy] = T.inv(st.W / 2 - dx, st.H / 2 - dy);
  return { ox, oy };
}

// Snap targets: straight pattern lines along this axis (at the current
// rotation) and the points where pattern lines meet.
const dedupe = arr => { arr.sort((a, b) => a - b); const o = []; for (const v of arr) if (!o.length || v - o[o.length - 1] > 0.01) o.push(v); return o; };
const snapX = L => L.sx || (L.sx = dedupe([...L.xs, ...L.vx]));
const snapY = L => L.sy || (L.sy = dedupe([...L.ys, ...L.vy]));

function maskOf(st) { const h = st.gap / 2; return [h, h, st.W - h, st.H - h]; }

function bestSnap(lines, targets, delta) {
  let best = null;
  for (const t of targets) for (const l of lines) {
    const d = t - (l + delta);
    if (best === null || Math.abs(d) < Math.abs(best)) best = d;
  }
  return best;
}

function linesAround(st, grow = 0.6) {
  const m = maskOf(st), w = m[2] - m[0], h = m[3] - m[1];
  return axisLines(engineState(st), [m[0] - w * grow, m[1] - h * grow, m[2] + w * grow, m[3] + h * grow]);
}

// Nudge (no resizing) so the nearest line or corner meets an edge on each axis.
function alignEdges(silent = false, reach = 0.08) {
  if (isStretched()) setState({ sx: 1, sy: 1 });
  const m = maskOf(S), L = linesAround(S, 0.1);
  let dy = bestSnap(snapY(L), [m[1], m[3]], 0), dx = bestSnap(snapX(L), [m[0], m[2]], 0);
  if (dy === null || Math.abs(dy) > S.H * reach) dy = 0;
  if (dx === null || Math.abs(dx) > S.W * reach) dx = 0;
  if (!dx && !dy) { if (!silent) flash('Nothing close enough to align — drag nearer an edge first.'); return; }
  setState(shifted(S, dx, dy));
}

// Move the pattern (no resizing) so the line or corner nearest one edge meets it.
function alignEdge(edge) {
  if (isStretched()) setState({ sx: 1, sy: 1 });
  const m = maskOf(S), L = linesAround(S, 0.5);
  const target = { T: m[1], B: m[3], L: m[0], R: m[2] }[edge];
  const arr = edge === 'T' || edge === 'B' ? snapY(L) : snapX(L);
  const d = bestSnap(arr, [target], 0);
  if (d === null) { flash('No pattern lines run that way at this rotation.'); return; }
  if (Math.abs(d) < 1e-6) { flash('That edge already lines up.'); return; }
  setState(shifted(S, edge === 'L' || edge === 'R' ? d : 0, edge === 'T' || edge === 'B' ? d : 0));
}

// Arrow keys: move the pattern in that direction to the next spot where a
// pattern line (or corner) meets one of the two edges across that axis.
function stepSnap(x, y) {
  if (isStretched()) setState({ sx: 1, sy: 1 });
  const m = maskOf(S), L = linesAround(S, 0.6);
  const vertical = y !== 0, dir = vertical ? y : x;
  const arr = vertical ? snapY(L) : snapX(L);
  const targets = vertical ? [m[1], m[3]] : [m[0], m[2]];
  let best = null;
  for (const t of targets) for (const l of arr) {
    const d = t - l;
    if (d * dir > 0.05 && (best === null || Math.abs(d) < Math.abs(best))) best = d;
  }
  if (best === null) { flash('No pattern lines run that way at this rotation.'); return; }
  setState(shifted(S, vertical ? 0 : best, vertical ? best : 0));
}

// Pairs of lines that could span [lo, hi] after scaling about c by `ratio`.
function spanPairs(arr, lo, hi, c, minR, maxR) {
  const out = [];
  const dMin = (hi - lo) / maxR, dMax = (hi - lo) / minR;
  for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
    const d = arr[j] - arr[i];
    if (d < dMin) continue;
    if (d > dMax) break;            // arr is sorted
    const ratio = (hi - lo) / d;
    const landed = c + (arr[i] - c) * ratio;
    out.push({ ratio, a: arr[i], shift: lo - landed });
  }
  return out;
}

// Change size a little so two pattern lines meet both edges of one axis.
// Returns the state patch (or null) without applying it.
function fitAxisPatch(st, axis, { centered = false, range = [0.7, 1.45] } = {}) {
  const m = maskOf(st);
  const L = linesAround(st, 0.4);
  const arr = axis === 'y' ? snapY(L) : snapX(L);
  const lo = axis === 'y' ? m[1] : m[0], hi = axis === 'y' ? m[3] : m[2];
  const c = axis === 'y' ? st.H / 2 : st.W / 2;
  const span = hi - lo;
  let best = null;
  for (const p of spanPairs(arr, lo, hi, c, range[0], range[1])) {
    const score = Math.abs(Math.log(p.ratio)) + (centered ? 3 * Math.abs(p.shift) / span : 0);
    if (!best || score < best.score - 1e-9) best = { ...p, score };
  }
  if (!best) return null;
  const size = st.size * best.ratio;
  const next = { ...st, size };
  return { size, ...shifted(next, axis === 'x' ? best.shift : 0, axis === 'y' ? best.shift : 0) };
}
function fitAxis(axis, opts = {}) {
  const patch = fitAxisPatch(S, axis, opts);
  if (!patch) { if (!opts.silent) flash('No nearby fit at this size — try resizing first.'); return false; }
  setState(patch);
  return true;
}

// The pattern line (or corner) nearest to each edge of one axis.
function nearestPair(arr, lo, hi) {
  if (arr.length < 2) return null;
  const pick = t => arr.reduce((b, v) => Math.abs(v - t) < Math.abs(b - t) ? v : b, arr[0]);
  const a = pick(lo), b = pick(hi);
  return b - a > 1e-6 ? { a, b } : null;
}

// Stretch (≤ 3% per axis) so the lines nearest each edge move onto it.
// The crop keeps its look: nothing jumps to a different set of lines.
function stretchToEdges() {
  const base = { ...S, sx: 1, sy: 1 };
  const m = maskOf(base), L = linesAround(base, 0.25);
  const py = nearestPair(snapY(L), m[1], m[3]), px = nearestPair(snapX(L), m[0], m[2]);
  if (!py || !px) { flash('This rotation has no lines to stretch to on one of the axes.'); return; }
  const ry = (m[3] - m[1]) / (py.b - py.a), rx = (m[2] - m[0]) / (px.b - px.a);
  // share the change: a uniform resize plus the smallest possible stretch on each axis
  const g = Math.sqrt(rx * ry), sx = rx / g, sy = ry / g;
  if (Math.abs(sx - 1) > MAX_STRETCH || Math.abs(sy - 1) > MAX_STRETCH) {
    flash(`The lines nearest the edges would need ${(Math.abs(rx / ry - 1) * 100).toFixed(1)}% of stretch (limit ${MAX_STRETCH * 200}%). Move or resize the pattern closer first.`);
    return;
  }
  if (Math.abs(rx - 1) < 1e-9 && Math.abs(ry - 1) < 1e-9) { flash('Lines already meet all four edges — no stretch needed.'); return; }
  const size = S.size * g;
  const cx = S.W / 2, cy = S.H / 2;
  const dx = m[0] - (cx + (px.a - cx) * rx), dy = m[1] - (cy + (py.a - cy) * ry);
  const next = { ...S, size, sx, sy };
  setState({ size, sx, sy, ...shifted(next, dx, dy) });
}

// Fit buttons: resize slightly so the lines nearest the two edges meet them.
function fitNearestPatch(st, axis, range = [0.7, 1.45]) {
  const m = maskOf(st), L = linesAround(st, 0.25);
  const lo = axis === 'y' ? m[1] : m[0], hi = axis === 'y' ? m[3] : m[2];
  const pr = nearestPair(axis === 'y' ? snapY(L) : snapX(L), lo, hi);
  const ratio = pr ? (hi - lo) / (pr.b - pr.a) : 0;
  if (!pr || ratio < range[0] || ratio > range[1]) return null;
  const c = axis === 'y' ? st.H / 2 : st.W / 2;
  const d = lo - (c + (pr.a - c) * ratio);
  const size = st.size * ratio;
  return { size, ...shifted({ ...st, size }, axis === 'x' ? d : 0, axis === 'y' ? d : 0) };
}
function fitNearest(axis) {
  if (isStretched()) setState({ sx: 1, sy: 1 });
  const p = fitNearestPatch(S, axis);
  if (!p) { flash('No nearby fit at this size — try resizing first.'); return; }
  setState(p);
}

// Move (no resize) so the nearest line meets an edge on one axis.
function nudgePatch(st, axis) {
  const m = maskOf(st), L = linesAround(st, 0.1);
  const d = axis === 'y' ? bestSnap(snapY(L), [m[1], m[3]], 0) : bestSnap(snapX(L), [m[0], m[2]], 0);
  if (d === null || Math.abs(d) > (axis === 'y' ? st.H : st.W) * 0.08) return null;
  return shifted(st, axis === 'x' ? d : 0, axis === 'y' ? d : 0);
}

// Align nearest edges: line up as many edges as possible while keeping the
// crop's look. Tries (a) just moving, (b) fitting top & bottom and then
// moving sideways, (c) fitting left & right and then moving up/down; keeps
// whichever lines up the most edges with the least change in size.
function alignBest() {
  if (isStretched()) setState({ sx: 1, sy: 1 });
  const base = { ...S, sx: 1, sy: 1 };
  const cands = [];
  const add = (st, why) => {
    const e = edgeState(st);
    cands.push({ st, why, edges: e.T + e.B + e.L + e.R, change: Math.abs(Math.log(st.size / base.size)) });
  };
  let a = { ...base };
  for (const ax of ['y', 'x']) { const p = nudgePatch(a, ax); if (p) a = { ...a, ...p }; }
  add(a, 'move');
  for (const [first, second] of [['y', 'x'], ['x', 'y']]) {
    const f = fitNearestPatch(base, first, [0.85, 1.18]);
    if (!f) continue;
    let st = { ...base, ...f };
    const n = nudgePatch(st, second); if (n) st = { ...st, ...n };
    add(st, first);
  }
  cands.sort((p, q) => q.edges - p.edges || p.change - q.change);
  const best = cands[0];
  if (!best || best.edges === 0) { flash('Nothing close enough to align — drag nearer an edge first.'); return; }
  const { ox, oy, size } = best.st;
  setState({ ox, oy, size });
  if (best.edges < 4 && best.why !== 'move') flash(`Lined up ${best.edges} edges — the pattern doesn't fit all four at this size.`);
}

// Start each pattern from a clean crop centred on its main shape: try fitting
// the height and the width, and keep whichever leaves fewer tiny edge pieces.
function autoFit() {
  const opts = { centered: true, range: [0.8, 1.25] };
  const cands = ['y', 'x'].map(ax => fitAxisPatch(S, ax, opts)).filter(Boolean).map(patch => {
    const r = buildPattern(engineState({ ...S, ...patch }));
    return { patch, tiny: r.tiny, change: Math.abs(Math.log(patch.size / S.size)) };
  });
  if (!cands.length) return;
  cands.sort((a, b) => a.tiny - b.tiny || a.change - b.change);
  setState(cands[0].patch);
}

// ---------------- fit to shapes ----------------
// While picking shapes, outline the shape under the pointer.
function drawHover(id) {
  lastHover = id;
  const layer = document.getElementById('hoverLayer');
  if (!layer || id === hoverId) return;
  hoverId = id;
  const sh = pick && id && !(pick.ids || []).includes(id) && last.res.shapes.find(s => s.id === id);
  layer.innerHTML = sh ? `<polygon points="${sh.poly.map(p => p.join(',')).join(' ')}"/>` : '';
}

function enterPick(mode = 'fit') { pick = { mode, ids: [] }; syncControls(); render(); }
function exitPick() { if (!pick) return; pick = null; syncControls(); render(); }
function togglePick(id) {
  if (pick.mode === 'center') { centerOnShape(id); exitPick(); return; }
  const i = pick.ids.indexOf(id);
  if (i >= 0) pick.ids.splice(i, 1);
  else { pick.ids.push(id); if (pick.ids.length > 2) pick.ids.shift(); }
  render();
}
// Move (no resize) so the chosen shape's centre sits at the centre of the zone.
function centerOnShape(id) {
  const sh = last.res.shapes.find(s => s.id === id);
  if (!sh) return;
  let a = 0, cx = 0, cy = 0;
  const p = sh.poly;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length], c = x0 * y1 - x1 * y0;
    a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
  }
  cx /= 3 * a; cy /= 3 * a;
  setState(shifted({ ...S, sx: 1, sy: 1 }, S.W / 2 - cx, S.H / 2 - cy));
}

function fitShapes(axis) {
  if (isStretched()) setState({ sx: 1, sy: 1 });
  const shapes = last.res.shapes.filter(s => pick.ids.includes(s.id));
  if (!shapes.length) return;
  const k = axis === 'y' ? 1 : 0;
  const vals = shapes.flatMap(s => s.poly.map(p => p[k]));
  const a = Math.min(...vals), b = Math.max(...vals);
  const m = maskOf(S), lo = axis === 'y' ? m[1] : m[0], hi = axis === 'y' ? m[3] : m[2];
  const c = axis === 'y' ? S.H / 2 : S.W / 2;
  const ratio = (hi - lo) / (b - a);
  const size = clamp(S.size * ratio, 10, 2000);
  const r = size / S.size;
  const landed = c + (a - c) * r;
  const next = { ...S, size };
  setState({ size, ...shifted(next, axis === 'x' ? lo - landed : 0, axis === 'y' ? lo - landed : 0) });
}

let flashT = 0;
function flash(msg) {
  const t = $('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(flashT); flashT = setTimeout(() => { t.hidden = true; }, 3200);
}

// ---------------- interaction ----------------
let drag = null;
stage.addEventListener('pointerdown', e => {
  stage.setPointerCapture(e.pointerId); stage.classList.add('dragging'); stage.focus();
  drag = { x: e.clientX, y: e.clientY, st: { ...S, sx: 1, sy: 1 }, moved: false, target: e.target, lines: linesAround(S, 0.6) };
});
stage.addEventListener('pointermove', e => {
  if (!drag) {
    if (pick) drawHover(e.target.getAttribute && e.target.getAttribute('data-sid'));
    return;
  }
  if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
  drag.moved = true;
  let dx = (e.clientX - drag.x) / viewFit.v, dy = (e.clientY - drag.y) / viewFit.v;
  if (!e.shiftKey) drag.lock = null;
  else if (drag.lock == null && Math.hypot(dx, dy) * viewFit.v > 6) {
    // like Adobe apps: Shift locks the move to 0°, 45° or 90°. The direction
    // is chosen once and kept until Shift is released.
    drag.lock = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  }
  if (e.shiftKey) {
    const ang = drag.lock ?? Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    const len = dx * Math.cos(ang) + dy * Math.sin(ang);
    dx = len * Math.cos(ang); dy = len * Math.sin(ang);
    if (Math.abs(dx) < 1e-9) dx = 0; if (Math.abs(dy) < 1e-9) dy = 0;
  }
  if (drag.lines && !e.shiftKey) {
    const m = maskOf(drag.st), thr = 8 / viewFit.v;
    const sy = bestSnap(snapY(drag.lines), [m[1], m[3]], dy);
    const sx = bestSnap(snapX(drag.lines), [m[0], m[2]], dx);
    if (sy !== null && Math.abs(sy) < thr) dy += sy;
    if (sx !== null && Math.abs(sx) < thr) dx += sx;
  }
  setState(shifted(drag.st, dx, dy), { hash: false, record: false });
});
const endDrag = () => {
  if (!drag) return;
  const d = drag; drag = null; stage.classList.remove('dragging');
  if (!d.moved && pick) {
    const sid = d.target && d.target.getAttribute && d.target.getAttribute('data-sid');
    if (sid) togglePick(sid);
  }
  if (d.moved) { writeHash(); commit(); }
};
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointerleave', () => { if (pick) drawHover(null); });
stage.addEventListener('pointercancel', endDrag);

stage.addEventListener('wheel', e => {
  e.preventDefault();
  const f = Math.exp(-e.deltaY * 0.0015);
  const size = clamp(S.size * f, 10, 2000);
  // keep the pattern point under the cursor fixed
  const r = stage.getBoundingClientRect();
  const zx = (e.clientX - r.left - viewFit.x0) / viewFit.v, zy = (e.clientY - r.top - viewFit.y0) / viewFit.v;
  const p = makeTransform(engineState()).inv(zx, zy);
  const nxt = { ...S, size, sx: 1, sy: 1 };
  const q = makeTransform(engineState(nxt)).inv(zx, zy);
  setState({ size, ox: S.ox + p[0] - q[0], oy: S.oy + p[1] - q[1] });
}, { passive: false });

// ---------------- keyboard shortcuts ----------------
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const MOD = MAC ? '⌘' : 'Ctrl', ALT = MAC ? '⌥' : 'Alt', SHIFT = MAC ? '⇧' : 'Shift';
const kb = (...keys) => keys.map(x => `<kbd>${x}</kbd>`).join('');
const SHORTCUTS = [
  ['General', [
    [kb(MOD, 'Z'), 'Undo'],
    [kb(SHIFT, MOD, 'Z') + ' / ' + kb(MOD, 'Y'), 'Redo'],
    [kb(ALT, '1') + '–' + kb('5'), 'Switch tabs (Pattern, Color, Photo, Text, Export)'],
    [kb('?'), 'Show this guide'],
    [kb('Esc'), 'Close dialogs / leave Fit to shapes'],
  ]],
  ['Pattern', [
    [kb('1') + '–' + kb('7'), 'Choose pattern 01–07'],
    [kb('R') + ' / ' + kb(SHIFT, 'R'), 'Next / previous rotation'],
    [kb('=') + ' / ' + kb('−'), 'Bigger / smaller (5%)'],
    [kb(SHIFT, '=') + ' / ' + kb(SHIFT, '−'), 'Bigger / smaller (1%)'],
    [kb(']') + ' / ' + kb('['), 'Gap +1 / −1 px'],
    [kb(SHIFT, ']') + ' / ' + kb(SHIFT, '['), 'Gap +5 / −5 px'],
  ]],
  ['Moving', [
    ['Drag', 'Move the pattern'],
    [kb(SHIFT) + ' + drag', 'Lock the move to 0°, 45° or 90°'],
    ['Scroll', 'Resize around the pointer'],
    [kb('←') + kb('↑') + kb('→') + kb('↓'), 'Move to the next spot where a line meets an edge'],
  ]],
  ['Alignment', [
    [kb(ALT) + ' + arrows', 'Align the nearest line to that edge'],
    [kb('C'), 'Center pattern'],
    [kb('A'), 'Align nearest edges'],
    [kb('F') + ' / ' + kb(SHIFT, 'F'), 'Fit top & bottom / left & right'],
    [kb('S'), 'Fit to shapes'],
    [kb(SHIFT, 'C'), 'Center on a shape'],
  ]],
];
const keySection = ([h, rows]) => `<section><h3>${h}</h3><dl>${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl></section>`;
$('keysBody').innerHTML = `<div class="col">${SHORTCUTS.slice(0, 2).map(keySection).join('')}</div><div class="col">${SHORTCUTS.slice(2).map(keySection).join('')}</div>`;
const keysDialog = $('keysDialog');
const openKeys = () => { if (!keysDialog.open) keysDialog.showModal(); };
$('btnKeys').onclick = openKeys;
$('keysClose').onclick = () => keysDialog.close();
keysDialog.addEventListener('click', e => { if (e.target === keysDialog) keysDialog.close(); });

function stepRotation(dir) {
  const rots = allowedRotations(pattern());
  const i = rots.indexOf(S.rotation);
  setRotation(rots[(Math.max(0, i) + dir + rots.length) % rots.length]);
}

document.addEventListener('keydown', e => {
  const mod = e.metaKey || e.ctrlKey;
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'checkbox' && e.target.type !== 'range';
  // undo / redo (leave text fields to their own undo)
  if (mod && !e.altKey && (e.key === 'z' || e.key === 'Z' || e.key === 'y')) {
    if (typing) return;
    e.preventDefault();
    if (e.key === 'y' || e.shiftKey) redo(); else undo();
    return;
  }
  // tabs: Alt/Option + 1–6 (by key position, since Option changes the character on a Mac)
  if (e.altKey && !mod && /^Digit[1-6]$/.test(e.code)) { e.preventDefault(); selectTab(+e.code.slice(5) - 1); return; }
  if (e.key === 'Escape') { if (pick) exitPick(); return; }
  if (typing || mod || keysDialog.open) return;
  if (e.target === dial && e.key.startsWith('Arrow')) return;   // the dial uses arrows itself

  const arrows = { ArrowLeft: [-1, 0, 'L'], ArrowRight: [1, 0, 'R'], ArrowUp: [0, -1, 'T'], ArrowDown: [0, 1, 'B'] };
  if (arrows[e.key]) {
    e.preventDefault();
    const [x, y, edge] = arrows[e.key];
    if (e.altKey) { alignEdge(edge); return; }
    stepSnap(x, y);
    return;
  }
  if (e.altKey) return;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const digit = /^Digit([1-7])$/.exec(e.code);
  if (digit && !e.shiftKey) { e.preventDefault(); document.querySelector(`#patternList button[data-n="${digit[1]}"]`).click(); return; }
  const act = {
    '?': openKeys, '/': () => e.shiftKey && openKeys(),
    r: () => stepRotation(e.shiftKey ? -1 : 1),
    '=': () => setState({ size: clamp(S.size * (e.shiftKey ? 1.01 : 1.05), 10, 2000) }),
    '+': () => setState({ size: clamp(S.size * (e.shiftKey ? 1.01 : 1.05), 10, 2000) }),
    '-': () => setState({ size: clamp(S.size / (e.shiftKey ? 1.01 : 1.05), 10, 2000) }),
    '_': () => setState({ size: clamp(S.size / 1.01, 10, 2000) }),
    ']': () => setState({ gap: clamp(S.gap + (e.shiftKey ? 5 : 1), 0, 1000) }),
    '}': () => setState({ gap: clamp(S.gap + 5, 0, 1000) }),
    '[': () => setState({ gap: clamp(S.gap - (e.shiftKey ? 5 : 1), 0, 1000) }),
    '{': () => setState({ gap: clamp(S.gap - 5, 0, 1000) }),
    c: () => (e.shiftKey ? $('btnCenterShape').click() : $('btnCenter').click()),
    a: () => alignBest(),
    f: () => fitNearest(e.shiftKey ? 'x' : 'y'),
    s: () => $('btnShapes').click(),
  }[key];
  if (act) { e.preventDefault(); act(); }
});

new ResizeObserver(() => render()).observe(stage);

// ---------------- state in the URL ----------------
function writeHash() {
  const q = NUM_KEYS.filter(k => !((k === 'sx' || k === 'sy') && S[k] === 1)).map(k => `${k}=${+S[k].toFixed(5)}`).join('&');
  history.replaceState(null, '', '#' + q);
}
function readHash() {
  const o = {};
  for (const part of location.hash.replace(/^#/, '').split('&')) {
    const [k, v] = part.split('=');
    if (!k || v === undefined) continue;
    if (NUM_KEYS.includes(k) && isFinite(+v)) o[k] = +v;
  }
  if (o.n && !PATTERNS[o.n - 1]) delete o.n;
  if ('gap' in o) o.gap = Math.round(o.gap);
  for (const k of ['sx', 'sy']) if (k in o) o[k] = clamp(o[k], 1 - MAX_STRETCH, 1 + MAX_STRETCH);
  return o;
}

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

// Small scripting hook (handy for testing and for agents).
window.PatternStudio = {
  version: VERSION,
  get: () => ({ ...S }),
  set: patch => setState(patch),
  svg: () => {
    const { st, res } = last;
    return `<svg xmlns="${NS}" width="${st.W}" height="${st.H}" viewBox="0 0 ${st.W} ${st.H}"><rect width="100%" height="100%" fill="${LOOK.bg}"/>` +
      res.segments.map(s => `<path d="${s.d}" fill="${LOOK.fill}"/>`).join('') + '</svg>';
  },
  info: () => { const r = last.res; return { shapes: r.segments.length, tiny: r.tiny, removed: r.removed, maxGap: r.maxGap, gapTooBig: r.gapTooBig, edges: edgeState() }; },
  alignEdges: () => alignBest(), alignEdge, undo, redo, history: () => ({ steps: hist.list.length, at: hist.i }), fitHeight: () => fitNearest('y'), fitWidth: () => fitNearest('x'),
  stretchToEdges, rotations: () => allowedRotations(pattern()),
  pickShapes: ids => { pick = { mode: 'fit', ids: ids.slice(0, 2) }; render(); }, fitShapes, centerOnShape,
  shapesInFrame: () => last.res.shapes.map(s => s.id),
};

buildPatternList();
syncControls();
if (!HAD_HASH) autoFit();
render();
commit();
