import { PATTERNS } from './patterns.js';
import { VERSION } from './version.js';
import { buildPattern, placeShapes, axisLines, allowedRotations, makeTransform, gapLimits, signedArea } from './geometry.js';
import * as COL from './color.js';
import { toSVG, toPNG, toPDF, download } from './export.js';
import * as PH from './photos.js';

// Pattern size 100% = the size the tool starts each pattern at in an
// HD (1920 x 1080) zone: centred, with lines on the top and bottom edges.
// It scales with the zone's short edge, so 100% looks similar at any size.
// (Pattern units are the original 1920 x 1080 artboards.)
const BASE = { 1: 3.6198, 2: 2.2291, 3: 1.5463, 4: 1.6512, 5: 2.8896, 6: 2.4768, 7: 1.8576 };

// The most the pattern may be stretched to meet all four edges (3%).
const MAX_STRETCH = 0.03;

// Two kinds of zone. Pixels: screen work (PNG, SVG). Inches: print work (PDF);
// the engine then works in points (72 per inch), so gaps are in points.
const PT = 72;                     // points per inch
const CONVERT_PPI = 300;           // switching units converts at 300 ppi
const PRESETS = {
  px: [
    ['HD landscape', 1920, 1080],
    ['Square post', 1080, 1080],
    ['Portrait post', 1080, 1350],
    ['Story / vertical video', 1080, 1920],
    ['LinkedIn post', 1200, 627],
    ['LinkedIn banner', 1584, 396],
    ['Email header', 1200, 400],
  ],
  in: [   // sizes in inches
    ['Letter', 8.5, 11],
    ['Letter, landscape', 11, 8.5],
    ['Half letter', 5.5, 8.5],
    ['Tabloid', 11, 17],
    ['Postcard', 6, 4],
    ['Card', 5, 7],
    ['Business card', 3.5, 2],
    ['Poster', 18, 24],
    ['Large poster', 24, 36],
    ['Retractable banner', 33, 80],
  ],
};
const ZONE_LIMITS = { px: [50, 20000], in: [0.5, 200] };   // per side, in the unit shown
const unitWord = () => S.unit === 'in' ? 'pt' : 'px';      // unit of gaps and the engine
const fmtIn = v => +(v / PT).toFixed(3);                     // points → inches for display

// Preview colours for now; real colour comes with the Color tab.
const LOOK = { bg: '#EAEAEA', fill: '#FFFFFF' };   // swatches and thumbnails

// (defined before S below: readHash runs at startup and needs it)
const decMap = v => Object.fromEntries((v || '').split(',').filter(Boolean).map(x => x.split('~')).filter(([id, c]) => id && /^([BMGYORVNAC][123]|W)$/.test(c)));
const NUM_KEYS = ['n', 'W', 'H', 'gap', 'size', 'rotation', 'ox', 'oy', 'sx', 'sy'];
// Colour state: cs = style (gray | primary | mono | harmony), fam = primary
// family, acc = accent for monochrome, colors = auto colours by shape id,
// manual = colours picked by hand (kept when randomizing).
const DEFAULTS = { unit: 'px', n: 1, W: 1920, H: 1080, gap: 10, size: 100, rotation: 0, ox: 128, oy: 0, sx: 1, sy: 1,
  cs: 'gray', fam: 'B', acc: 'Y', seed: 1, colors: {}, manual: {}, photos: [] };
const HAD_HASH = location.hash.length > 1;
const S = { ...DEFAULTS, ...readHash() };
// Photos are kept in this browser (too big for the link). A photo placed on a
// different pattern than the one in the link waits, unplaced, in the list.
S.photos = PH.loadMeta().map(p => (p.n === S.n ? p : { ...p, shapes: [] }));

const $ = id => document.getElementById(id);
const stage = $('stage'), view = $('view');
const NS = 'http://www.w3.org/2000/svg';

const pattern = () => PATTERNS[S.n - 1];
const scaleOf = st => BASE[st.n] * (st.size / 100) * Math.min(st.W, st.H) / 1080;
// The gap you set is kept, but the gap used is capped at what suits the
// current pattern size (see gapLimits), so a small pattern can't be swamped.
const rawEngine = st => ({ pattern: PATTERNS[st.n - 1], W: st.W, H: st.H, gap: st.gap, scale: scaleOf(st), rotation: st.rotation, ox: st.ox, oy: st.oy, stretchX: st.sx, stretchY: st.sy });
const limitsOf = (st = S) => gapLimits(rawEngine(st));
const gapOf = (st = S) => { const L = limitsOf(st); return clamp(st.gap, L.min, L.max); };
const engineState = (st = S) => ({ ...rawEngine(st), gap: gapOf(st) });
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
  if (i !== 2) { photoMode = null; }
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
function buildPresets() {
  const sel = $('preset'); sel.innerHTML = ''; sel.dataset.unit = S.unit;
  PRESETS[S.unit].forEach(([name, w, h], i) => {
    const o = document.createElement('option'); o.value = i;
    o.textContent = S.unit === 'in' ? `${name} — ${w} × ${h} in` : `${name} — ${w} × ${h}`;
    sel.appendChild(o);
  });
  const custom = document.createElement('option'); custom.value = 'custom'; custom.textContent = 'Custom'; sel.appendChild(custom);
}
// preset / input values → engine units (px, or points in inch mode)
const toUnits = v => S.unit === 'in' ? v * PT : v;
$('preset').onchange = e => { if (e.target.value === 'custom') return; const [, w, h] = PRESETS[S.unit][+e.target.value]; setState({ W: toUnits(w), H: toUnits(h) }); };
function zoneInput(key) {
  return e => {
    const [lo, hi] = ZONE_LIMITS[S.unit];
    const cur = S.unit === 'in' ? S[key] / PT : S[key];
    let v = clamp(+e.target.value || cur, lo, hi);
    v = S.unit === 'in' ? Math.round(v * 1000) / 1000 : Math.round(v);
    setState({ [key]: toUnits(v) });
  };
}
$('zoneW').onchange = zoneInput('W');
$('zoneH').onchange = zoneInput('H');
// Switch units, keeping the design: the zone converts at 300 ppi, and since
// pattern size scales with the zone and the position is kept in pattern
// units, the crop looks the same (only the gap rounds to a whole unit).
let unitMemo = null;
function setUnit(unit) {
  if (unit === S.unit) return;
  const f = unit === 'in' ? PT / CONVERT_PPI : CONVERT_PPI / PT;
  const r = v => Math.round(v * 1000) / 1000;
  const patch = { unit, W: r(S.W * f), H: r(S.H * f), gap: Math.max(1, Math.round(S.gap * f)) };
  if (unit === 'px') { patch.W = Math.round(patch.W); patch.H = Math.round(patch.H); }
  // switching back and forth without touching anything returns the same gap
  // and zone (whole points/pixels would otherwise drift, e.g. 10 px → 2 pt → 8 px)
  if (unitMemo && unitMemo.to === S.unit && unitMemo.after === JSON.stringify([S.W, S.H, S.gap])) Object.assign(patch, unitMemo.before);
  unitMemo = { to: unit, before: { W: S.W, H: S.H, gap: S.gap } };
  setState(patch);
  unitMemo.after = JSON.stringify([S.W, S.H, S.gap]);
  flash(unit === 'in' ? `Print: ${fmtIn(S.W)} × ${fmtIn(S.H)} in, gaps in points. Exports a CMYK PDF.` : `Digital: ${S.W} × ${S.H} px. Exports PNG or SVG.`);
}
document.querySelectorAll('#unitList button').forEach(b => { b.onclick = () => setUnit(b.dataset.unit); });

// ---------------- gap & size ----------------
$('gapRange').oninput = e => setState({ gap: Math.round(+e.target.value) });
$('gapNum').onchange = e => {
  const L = limitsOf(), v = Math.round(+e.target.value || L.min);
  if (v < L.min || v > L.max) flash(`Gaps between ${L.min} and ${L.max} ${unitWord()} work at this size.`);
  setState({ gap: clamp(v, L.min, L.max) });
};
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
  const inch = S.unit === 'in';
  if ($('preset').dataset.unit !== S.unit) buildPresets();   // also after undo across a unit switch
  const pi = PRESETS[S.unit].findIndex(([, w, h]) => Math.abs(toUnits(w) - S.W) < 1e-6 && Math.abs(toUnits(h) - S.H) < 1e-6);
  $('preset').value = pi >= 0 ? pi : 'custom';
  document.querySelectorAll('#unitList button').forEach(b => b.setAttribute('aria-checked', b.dataset.unit === S.unit));
  $('unitHint').textContent = inch ? 'Print: sizes in inches, gaps in points. Exports a CMYK PDF at this exact size.' : 'Digital: sizes and gaps in pixels. Exports PNG or SVG.';
  const [lo, hi] = ZONE_LIMITS[S.unit];
  for (const k of ['W', 'H']) {
    const el = $('zone' + k);
    el.min = lo; el.max = hi; el.step = inch ? 0.125 : 1;
    if (document.activeElement !== el) el.value = inch ? fmtIn(S[k]) : S[k];
    $(`zone${k}Label`).textContent = `${k === 'W' ? 'Width' : 'Height'} (${inch ? 'in' : 'px'})`;
  }
  $('gapUnit').textContent = unitWord();
  $('gapNum').setAttribute('aria-label', `Gap in ${inch ? 'points' : 'pixels'}`);
  const lim = limitsOf();
  $('gapRange').min = lim.min; $('gapRange').max = lim.max; $('gapRange').value = gapOf(); $('gapNum').value = gapOf();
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
  const colorOf = ensureColors(res);
  const placed = photoPlacements(res);
  last.photos = placed;
  const owner = photoOwners(placed);
  html += `<rect x="0" y="0" width="${S.W}" height="${S.H}" fill="${COL.backgroundOf(S.cs).hex}" stroke="#d6d7d7" stroke-width="${px}"/>`;
  html += '<g>' + res.segments.map(s => owner.has(s.shapeId)
    ? `<path data-sid="${s.shapeId}" data-photo="${owner.get(s.shapeId)}" d="${s.d}" fill="none" pointer-events="all"/>`
    : `<path data-sid="${s.shapeId}" d="${s.d}" fill="${COL.colorHex(colorOf(s.shapeId))}"/>`).join('') + '</g>';
  html += photoLayer(placed);
  // warnings and selection drawn on top (editor only, never exported)
  const tiny = activeTab === 0 ? res.segments.filter(s => s.tiny) : [];
  if (tiny.length) html += `<g fill="none" stroke="#E35205" stroke-width="${2 * px}" stroke-dasharray="${5 * px} ${3 * px}" pointer-events="none">` + tiny.map(s => `<path d="${s.d}"/>`).join('') + '</g>';
  if (activeTab === 1 && !drag && UI.conflicts) {
    const cf = colorConflicts();
    const bad = res.segments.filter(s => cf.ids.has(s.shapeId));
    if (bad.length) html += `<g fill="none" stroke="#E35205" stroke-width="${2 * px}" stroke-dasharray="${5 * px} ${3 * px}" pointer-events="none">` + bad.map(s => `<path d="${s.d}"/>`).join('') + '</g>';
  }
  if (activeTab === 1 && colorSel.length) {
    const sel = res.segments.filter(s => colorSel.includes(s.shapeId));
    html += `<g fill="none" stroke="#0033A0" stroke-width="${3 * px}" pointer-events="none">` + sel.map(s => `<path d="${s.d}"/>`).join('') + '</g>';
  }
  if (pick && pick.ids.length) {
    const sel = res.segments.filter(s => pick.ids.includes(s.shapeId));
    html += `<g fill="rgba(0,51,160,.18)" stroke="#0033A0" stroke-width="${2.5 * px}" pointer-events="none">` +
      sel.map(s => `<path d="${s.d}"/>`).join('') + '</g>';
  }
  if (activeTab === 2) html += photoOverlay(placed, px);
  html += `<g id="hoverLayer" fill="rgba(0,51,160,.12)" stroke="#93A9D7" stroke-width="${2 * px}" pointer-events="none"></g>`;
  view.innerHTML = html;
  hoverId = null; drawHover(lastHover);
  stage.classList.toggle('picking', !!pick);
  stage.classList.toggle('coloring', activeTab === 1 && S.cs !== 'gray');
  stage.classList.toggle('photoing', activeTab === 2);
  stage.classList.toggle('photo-focus', activeTab === 2 && photoMode === 'focus');
  status(res);
  syncColorPanel();
  syncPhotoPanel();
  if (activeTab === 4) syncExport();
  gapHint();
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
  if (activeTab === 1) { colorStatus(res); return; }
  if (activeTab === 2) { photoStatus(); return; }
  $('status').innerHTML =
    `<span><b>${res.segments.length}</b> shapes</span>` +
    (res.tiny ? `<span class="warn" title="Outlined in orange on the preview. Try moving or resizing the pattern so the edges land on lines.">⚠ ${res.tiny} tiny shape${res.tiny > 1 ? 's' : ''} at the edges</span>` : '') +
    (res.removed ? `<span><b>${res.removed}</b> sliver${res.removed > 1 ? 's' : ''} removed</span>` : '') +
    `<span class="edges">Edges aligned ${chip('T', 'Top')}${chip('B', 'Bottom')}${chip('L', 'Left')}${chip('R', 'Right')}</span>` +
    `<span>${zoneText()} · gap ${gapOf()} ${unitWord()} · corner radius ${+(gapOf() / 2).toFixed(1)} ${unitWord()}</span>`;
}
function zoneText() {
  return S.unit === 'in' ? `${fmtIn(S.W)} × ${fmtIn(S.H)} in` : `${S.W} × ${S.H} px`;
}

function gapHint() {
  const el = $('gapHint'), lim = limitsOf(), g = gapOf();
  const capped = g !== S.gap;
  el.className = 'hint' + (capped ? ' warn' : '');
  const u = unitWord();
  el.textContent = capped
    ? `Using ${g} ${u}: this zone and pattern size allow ${lim.min}–${lim.max} ${u} (you set ${S.gap} ${u}). It returns to ${S.gap} ${u} when that fits again.`
    : `Space between shapes and the outer margin; corners round to half the gap. ${lim.min}–${lim.max} ${u} at this zone size.`;
}

function banner() {
  const b = $('banner');
  if (activeTab === 2 && photoMode === 'focus') {
    b.className = 'banner info'; b.hidden = false;
    b.innerHTML = `<span><b>Focus point:</b> click an important part of the photo, like a face. The photo re-frames to keep every focus point clear of gaps and edges.</span><button id="pkX">Cancel</button>`;
    $('pkX').onclick = () => { photoMode = null; render(); };
    return;
  }
  if (activeTab === 2 && photoMode === 'shapes') {
    b.className = 'banner info'; b.hidden = false;
    const n = photoSel.length;
    b.innerHTML = `<span><b>Shapes for this photo:</b> click shapes to add or remove them. They must touch each other (${n} selected).</span>` +
      `<button class="primary" id="pkA" ${n ? '' : 'disabled'}>Apply</button><button id="pkX">Cancel</button>`;
    $('pkA').onclick = () => applyPhotoShapes();
    $('pkX').onclick = () => { photoMode = null; photoSel = []; render(); };
    return;
  }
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
  if ('n' in patch && patch.n !== S.n && !('colors' in patch)) patch = { ...patch, colors: {}, manual: {} };
  // shape ids belong to a pattern: switching pattern unplaces the photos
  if ('n' in patch && patch.n !== S.n && !('photos' in patch)) patch = { ...patch, photos: S.photos.map(p => ({ ...p, n: patch.n, shapes: [] })) };
  Object.assign(S, patch);
  if ('photos' in patch && record) PH.saveMeta(S.photos);
  syncControls();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(render);
  if (hash) writeHash();
  if (record) scheduleCommit();
}

// ---------------- undo / redo ----------------
// Every change is recorded. Quick runs of changes (a slider drag, scrolling,
// one button that moves and resizes) are grouped into a single step.
const HIST_KEYS = ['photos', 'unit', 'n', 'W', 'H', 'gap', 'size', 'rotation', 'ox', 'oy', 'sx', 'sy', 'cs', 'fam', 'acc', 'seed', 'colors', 'manual'];
const snap = () => JSON.parse(JSON.stringify(Object.fromEntries(HIST_KEYS.map(k => [k, S[k]]))));
const sameSnap = (a, b) => JSON.stringify(a) === JSON.stringify(b);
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
  hist.i--; exitPick(); setState(JSON.parse(JSON.stringify(hist.list[hist.i])), { record: false }); syncHistory();
}
function redo() {
  if (commitT) commit();
  if (hist.i >= hist.list.length - 1) return;
  hist.i++; exitPick(); setState(JSON.parse(JSON.stringify(hist.list[hist.i])), { record: false }); syncHistory();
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

function maskOf(st) { const h = gapOf(st) / 2; return [h, h, st.W - h, st.H - h]; }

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
  const picking = pick || (activeTab === 1 && S.cs !== 'gray') || activeTab === 2;
  const own = last.photos ? photoOwners(last.photos) : new Map();
  let ids = id ? [id] : [];
  if (activeTab === 1 && own.has(id)) ids = [];                       // photo shapes have no colour to pick
  if (activeTab === 2 && own.has(id) && photoMode !== 'shapes') {    // hovering a photo outlines all of it
    const pid = own.get(id);
    ids = pid === activePhoto ? [] : [...own].filter(([, v]) => v === pid).map(([k]) => k);
  }
  const skip = pick ? pick.ids : activeTab === 1 ? colorSel : photoSel;
  // outline the finished (offset + rounded) shape, every visible piece of it
  const segs = picking ? last.res.segments.filter(s => ids.includes(s.shapeId) && !skip.includes(s.shapeId)) : [];
  layer.innerHTML = segs.map(s => `<path d="${s.d}"/>`).join('');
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


// ---------------- colour ----------------
let colorSel = [];                 // shape ids selected on the Color tab
let colorCache = null;             // { res, items, adj }

const effColor = id => S.manual[id] || S.colors[id];

function colorItems(res) {
  if (colorCache && colorCache.res === res) return colorCache;
  const groups = new Map();
  for (const sg of res.segments) {
    if (!groups.has(sg.shapeId)) groups.set(sg.shapeId, { id: sg.shapeId, polys: [], area: 0 });
    const g = groups.get(sg.shapeId); g.polys.push(sg.clip); g.area += Math.abs(signedArea(sg.clip));
  }
  colorCache = { res, items: [...groups.values()], adj: null };
  return colorCache;
}
function colorAdj(res) {
  const c = colorItems(res);
  if (!c.adj) c.adj = COL.adjacency(c.items);
  return c.adj;
}
const colorOpts = () => ({ style: S.cs, fam: S.fam, acc: S.acc });
// The shapes the colour rules look at: every shape except those holding a
// photo (they keep a colour underneath, used again if the photo is removed).
function ruleData(res) {
  const c = colorItems(res);
  const own = new Set(S.photos.flatMap(p => (PH.FILES.has(p.fid) ? p.shapes : [])));
  const key = [...own].sort().join(',');
  if (!c.rule || c.ruleKey !== key) {
    const full = colorAdj(res);
    const items = c.items.filter(it => !own.has(it.id));
    const adj = new Map(items.map(it => [it.id, new Set([...(full.get(it.id) || [])].filter(x => !own.has(x)))]));
    c.rule = { items, adj }; c.ruleKey = key;
  }
  return c.rule;
}

// Make sure every visible shape has a colour; returns id -> colour key.
function ensureColors(res) {
  if (S.cs === 'gray') return () => 'W';
  const { items } = colorItems(res);
  const missing = items.filter(it => !effColor(it.id));
  if (missing.length) {
    const adj = colorAdj(res);
    if (missing.length > items.length * 0.6 && !drag) {
      S.colors = { ...S.colors, ...COL.randomize(items, adj, { ...colorOpts(), seed: S.seed, locked: S.manual }) };
    } else {
      const merged = COL.fillMissing(items, adj, Object.fromEntries(items.map(it => [it.id, effColor(it.id)]).filter(e => e[1])), colorOpts());
      const add = {}; for (const it of missing) add[it.id] = merged[it.id];
      S.colors = { ...S.colors, ...add };
    }
    if (!drag) writeHash();
  }
  return id => effColor(id) || 'W';
}

function colorConflicts() {
  if (!last || S.cs === 'gray') return { ids: new Set(), tint: 0, same: 0 };
  const { items, adj } = ruleData(last.res);
  const cols = Object.fromEntries(items.map(it => [it.id, effColor(it.id)]));
  const cf = COL.conflicts(items, adj, cols, S.cs);
  return { ids: new Set([...cf.tint, ...cf.same, ...cf.repeat]), tint: cf.tint.size, same: cf.same.size, repeat: cf.repeat.size };
}

function randomizeColors() {
  if (S.cs === 'gray') return;
  const { items, adj } = ruleData(last.res);
  const seed = (Math.random() * 2 ** 31) >>> 0;
  const colors = COL.randomize(items, adj, { ...colorOpts(), seed, locked: S.manual });
  for (const id of Object.keys(S.manual)) delete colors[id];
  // shapes holding a photo keep the colour they have underneath
  const keep = {};
  for (const id of new Set(S.photos.flatMap(p => p.shapes))) if (S.colors[id]) keep[id] = S.colors[id];
  setState({ seed, colors: { ...keep, ...colors } });
}

function setStyle(cs) {
  if (cs === S.cs) return;
  colorSel = [];
  setState({ cs, colors: {}, manual: {}, seed: (Math.random() * 2 ** 31) >>> 0 });
}
function setFamily(key) {
  const k = S.cs === 'primary' ? 'fam' : 'acc';
  if (S[k] === key) return;
  // keep each shape's tint, swap the colour
  const swap = m => Object.fromEntries(Object.entries(m).map(([id, c]) => [id, c === 'W' ? c : key + c[1]]));
  setState({ [k]: key, colors: swap(S.colors), manual: swap(S.manual) });
}
function assignColor(key) {
  if (!colorSel.length) return;
  const manual = { ...S.manual };
  for (const id of colorSel) manual[id] = key;
  setState({ manual });
}
function autoSelected() {
  const manual = { ...S.manual };
  for (const id of colorSel) delete manual[id];
  setState({ manual });
}

function stylePreview(cs) {
  const sets = {
    gray: ['W', 'W', 'W', 'W', 'W', 'W'],
    primary: ['B3', 'B2', 'B1', 'B3', 'B2', 'B3'],
    mono: ['A3', 'A2', 'A3', 'A1', 'A2', 'A3'],
    harmony: ['Y3', 'V1', 'A2', 'O3', 'C2', 'R3'],
  }[cs];
  const bg = COL.backgroundOf(cs).hex;
  const r = (x, y, w, h, c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="${COL.colorHex(c)}"/>`;
  return `<svg viewBox="0 0 160 90"><rect width="160" height="90" fill="${bg}"/>` +
    r(6, 6, 70, 46, sets[0]) + r(82, 6, 32, 46, sets[1]) + r(120, 6, 34, 46, sets[2]) +
    r(6, 58, 34, 26, sets[3]) + r(46, 58, 68, 26, sets[4]) + r(120, 58, 34, 26, sets[5]) +
    (cs === 'gray' ? '' : `<rect x=".5" y=".5" width="159" height="89" fill="none" stroke="#e2e3e3"/>`) + '</svg>';
}
Object.entries(COL.STYLES).forEach(([k, st], i) => {
  const b = document.createElement('button');
  b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.cs = k;
  b.innerHTML = stylePreview(k) + `<span class="lbl">${i + 1}. ${st.label}</span>`;
  b.onclick = () => setStyle(k);
  $('styleList').appendChild(b);
});
$('btnRandom').onclick = () => randomizeColors();
$('btnAutoSel').onclick = () => autoSelected();
$('btnClearManual').onclick = () => setState({ manual: {} });

let panelKey = '';
function syncColorPanel() {
  document.querySelectorAll('#styleList button').forEach(b => b.setAttribute('aria-checked', b.dataset.cs === S.cs));
  const gray = S.cs === 'gray';
  $('familyGroup').hidden = !(S.cs === 'primary' || S.cs === 'mono');
  $('randomGroup').hidden = gray;
  $('shapeGroup').hidden = gray;
  // families
  const keys = S.cs === 'primary' ? COL.PRIMARY_KEYS : COL.ACCENT_KEYS;
  const cur = S.cs === 'primary' ? S.fam : S.acc;
  const fk = S.cs + '|' + cur;
  if (fk !== panelKey) {
    panelKey = fk;
    $('familyTitle').textContent = S.cs === 'primary' ? 'Primary color' : 'Accent color';
    $('familyList').innerHTML = (S.cs === 'primary' || S.cs === 'mono') ? keys.map(k =>
      `<button type="button" role="radio" data-k="${k}" aria-checked="${k === cur}"><span class="dots">${[1, 2, 3].map(t => `<i style="background:${COL.colorHex(k + t)}"></i>`).join('')}</span>${COL.FAMILIES[k].name}</button>`).join('') : '';
    $('familyList').querySelectorAll('button').forEach(b => { b.onclick = () => setFamily(b.dataset.k); });
  }
  $('randomHint').textContent = S.cs === 'harmony'
    ? 'Follows the brand rules: strong 100 tints sparingly, no Navy 100, Red 100 rarely and only on small shapes, Yellow 300 and Orange 300 favoured for big shapes, and neighbours avoid matching tints and colors.'
    : 'Follows the brand rules: strong 100 tints sparingly, 200 and 300 tints in near-equal parts, and neighbours avoid matching tints.';
  // swatches
  const grid = $('swatchGrid');
  if (gray) { grid.innerHTML = ''; return; }
  const allowed = COL.allowedColors(S.cs, S.fam, S.acc);
  const selCols = new Set(colorSel.map(effColor));
  const fams = S.cs === 'harmony' ? COL.ACCENT_KEYS : [S.cs === 'primary' ? S.fam : S.acc];
  grid.className = 'swatches' + (S.cs === 'harmony' ? '' : ' narrow');
  let h = '';
  for (const t of [1, 2, 3]) for (const f of fams) {
    const k = f + t, ok = allowed.includes(k);
    h += `<button type="button" data-k="${k}" title="${COL.colorName(k)}${ok ? '' : ' (not used in harmony patterns)'}" aria-label="${COL.colorName(k)}" aria-pressed="${colorSel.length > 0 && selCols.size === 1 && selCols.has(k)}" style="background:${COL.colorHex(k)}" ${ok && colorSel.length ? '' : 'disabled'}></button>`;
  }
  grid.innerHTML = h;
  grid.querySelectorAll('button').forEach(b => { b.onclick = () => assignColor(b.dataset.k); });
  const nManual = Object.keys(S.manual).length;
  $('selHint').textContent = colorSel.length
    ? `${colorSel.length} shape${colorSel.length > 1 ? 's' : ''} selected — pick a color${S.cs === 'harmony' ? ' (rows are 100, 200 and 300 tints)' : ''}. Shift-click to add or remove shapes, Esc to clear.`
    : `Click a shape to choose its color. Shift-click to pick several.${nManual ? ` ${nManual} shape${nManual > 1 ? 's have' : ' has'} a color picked by hand; Randomize keeps ${nManual > 1 ? 'them' : 'it'}.` : ''}`;
  $('btnAutoSel').disabled = !colorSel.some(id => S.manual[id]);
  $('btnClearManual').disabled = !nManual;
}

function colorStatus(res) {
  const { items } = ruleData(res);
  const nPhoto = colorItems(res).items.length - items.length;
  const cf = colorConflicts();
  const n = items.length || 1, cnt = { 1: 0, 2: 0, 3: 0 };
  if (S.cs !== 'gray') for (const it of items) { const c = effColor(it.id); if (c) cnt[c[1]]++; }
  const pct = t => Math.round(cnt[t] / n * 100);
  $('status').innerHTML =
    `<span><b>${items.length}</b> shapes${nPhoto ? ` <span title="Shapes holding a photo are left out of the color rules">+ ${nPhoto} with photos</span>` : ''}</span><span>${COL.STYLES[S.cs].label}</span>` +
    (S.cs === 'gray' ? '' : `<span class="mix" title="Share of shapes in each tint">Tints${[1, 2, 3].map(t => `<span class="mix-item"><i class="t${t}"></i>${t}00 <b>${pct(t)}%</b></span>`).join('')}</span>`) +
    (cf.tint ? `<span class="warn" title="Outlined in orange. Try Randomize, or pick a different tint.">⚠ ${cf.tint} share a tint with a neighbour</span>` : '') +
    (cf.same ? `<span class="warn" title="Outlined in orange. In harmony patterns neighbours should use different colors.">⚠ ${cf.same} share a color with a neighbour</span>` : '') +
    (cf.repeat ? `<span class="warn" title="Outlined in orange. Each color's 100 tint should appear only once per design.">⚠ ${cf.repeat} repeat a 100 tint</span>` : '');
}


// ---------------- editor preferences (this browser only, not in the link) ----------------
const UI = (() => { try { return { conflicts: true, photoWarn: true, ...JSON.parse(localStorage.getItem('bsmh-ui') || '{}') }; } catch { return { conflicts: true, photoWarn: true }; } })();
const saveUI = () => { try { localStorage.setItem('bsmh-ui', JSON.stringify(UI)); } catch { /* private mode */ } };
$('showConflicts').checked = UI.conflicts;
$('showConflicts').onchange = e => { UI.conflicts = e.target.checked; saveUI(); render(); };

// ---------------- photos ----------------
let photoSel = [];          // shape ids selected on the Photo tab
let activePhoto = null;     // id of the photo being edited
let photoMode = null;       // null | 'focus' (next click sets the focus point) | 'shapes' (choosing its shapes)
let replaceTarget = null;   // photo id when the file picker is replacing an image

// Placed photos for this render: [{ p, pl }] (pl from PH.place)
function photoPlacements(res) {
  const out = [];
  for (const p of S.photos) { const pl = PH.place(p, res.segments); if (pl) out.push({ p, pl }); }
  return out;
}
function photoOwners(placed) {
  const m = new Map();
  for (const { p, pl } of placed) for (const sg of pl.segs) m.set(sg.shapeId, p.id);
  return m;
}
const photoById = id => S.photos.find(p => p.id === id);
const updatePhoto = (id, patch, opts) => setState({ photos: S.photos.map(p => (p.id === id ? { ...p, ...patch } : p)) }, opts);

function photoLayer(placed) {
  if (!placed.length) return '';
  let defs = '', imgs = '';
  placed.forEach(({ pl }, i) => {
    defs += `<clipPath id="pclip${i}">${pl.segs.map(sg => `<path d="${sg.d}"/>`).join('')}</clipPath>`;
    imgs += `<image clip-path="url(#pclip${i})" href="${pl.file.url}" x="${pl.X}" y="${pl.Y}" width="${pl.w}" height="${pl.h}" preserveAspectRatio="none"/>`;
  });
  return `<defs>${defs}</defs><g pointer-events="none">${imgs}</g>`;
}

// Selection, active photo, warnings and the focus point (Photo tab only).
function photoOverlay(placed, px) {
  let h = '';
  const res = last.res;
  if (UI.photoWarn && !drag) {
    const bad = placed.filter(({ p, pl }) => PH.checks(p, pl, S.unit).some(c => c.kind !== 'nofocus'));
    if (bad.length) h += `<g fill="none" stroke="#E35205" stroke-width="${2 * px}" stroke-dasharray="${5 * px} ${3 * px}" pointer-events="none">` +
      bad.flatMap(({ pl }) => pl.segs.map(sg => `<path d="${sg.d}"/>`)).join('') + '</g>';
  }
  if (photoSel.length) {
    h += `<g fill="rgba(0,51,160,.18)" stroke="#0033A0" stroke-width="${3 * px}" pointer-events="none">` +
      res.segments.filter(sg => photoSel.includes(sg.shapeId)).map(sg => `<path d="${sg.d}"/>`).join('') + '</g>';
  }
  const act = placed.find(x => x.p.id === activePhoto);
  if (act && photoMode !== 'shapes') {
    h += `<g fill="none" stroke="#0033A0" stroke-width="${3 * px}" pointer-events="none">` + act.pl.segs.map(sg => `<path d="${sg.d}"/>`).join('') + '</g>';
    const pts = act.p.focus || [], cks = PH.checks(act.p, act.pl, S.unit);
    pts.forEach(([fx, fy], i) => {
      const x = act.pl.X + fx * act.pl.w, y = act.pl.Y + fy * act.pl.h, r = 11 * px;
      const col = cks.some(c => c.kind === 'focus' && c.i === i) ? '#E35205' : '#0033A0';
      h += `<g pointer-events="none"><circle cx="${x}" cy="${y}" r="${r}" fill="rgba(255,255,255,.55)" stroke="#fff" stroke-width="${4 * px}"/>` +
        `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${col}" stroke-width="${2 * px}"/>` +
        `<path d="M${x - r * 1.6} ${y}H${x - r}M${x + r} ${y}H${x + r * 1.6}M${x} ${y - r * 1.6}V${y - r}M${x} ${y + r}V${y + r * 1.6}" stroke="${col}" stroke-width="${2 * px}"/>` +
        (pts.length > 1 ? `<text x="${x}" y="${y + 4 * px}" text-anchor="middle" font-size="${11 * px}" font-weight="700" font-family="BSMH Sans, sans-serif" fill="${col}">${i + 1}</text>` : '') + '</g>';
    });
  }
  return h;
}

// Shapes for one photo must touch each other (be one connected group).
function connected(ids) {
  if (ids.length <= 1) return true;
  const adj = colorAdj(last.res), set = new Set(ids), seen = new Set([ids[0]]), q = [ids[0]];
  while (q.length) for (const n of adj.get(q.pop()) || []) if (set.has(n) && !seen.has(n)) { seen.add(n); q.push(n); }
  return seen.size === set.size;
}
// Add or remove a shape from the photo selection, keeping it connected.
function togglePhotoShape(id) {
  if (photoSel.includes(id)) {
    const rest = photoSel.filter(x => x !== id);
    if (!connected(rest)) { flash('Removing that shape would split the photo. Remove the shapes at the end first.'); return; }
    photoSel = rest;
  } else {
    if (photoSel.length && !connected([...photoSel, id])) { flash('A photo can only cover shapes that touch each other.'); return; }
    photoSel = [...photoSel, id];
  }
}

// Shapes taken by a new or changed photo are freed from any other photo.
const freeShapes = (photos, ids, except) => photos.map(p => (p.id === except ? p : { ...p, shapes: p.shapes.filter(s => !ids.includes(s)) }));

async function addPhotoFile(file, shapes, replaceId = null) {
  if (!file || !/^image\//.test(file.type || 'image/')) { flash('That file isn’t an image. Use JPG, PNG or WebP.'); return; }
  let fid;
  try { fid = await PH.addFile(file); } catch { flash('Couldn’t read that image here. Use JPG, PNG or WebP.'); return; }
  const fresh = { fid, zoom: 1, ax: 0.5, ay: 0.5, focus: [] };
  if (replaceId) {
    updatePhoto(replaceId, fresh);
    activePhoto = replaceId;
  } else {
    const id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const photos = freeShapes(S.photos, shapes, null);
    photos.push({ id, n: S.n, shapes: [...shapes], ...fresh });
    activePhoto = id; photoSel = []; photoMode = null;
    setState({ photos });
  }
  if (activeTab !== 2) selectTab(2);
  flash('Photo added. Drag to move it, scroll to zoom, and set a focus point.');
}

function applyPhotoShapes() {
  if (!activePhoto || !photoSel.length) return;
  const photos = freeShapes(S.photos, photoSel, activePhoto).map(p => (p.id === activePhoto ? { ...p, n: S.n, shapes: [...photoSel] } : p));
  photoMode = null; photoSel = [];
  setState({ photos });
}

function deletePhoto(id) {
  const p = photoById(id);
  if (!p) return;
  // let the freed shapes get colours that suit their neighbours again
  const colors = { ...S.colors };
  for (const s of p.shapes) if (!S.manual[s]) delete colors[s];
  if (activePhoto === id) { activePhoto = null; photoMode = null; }
  setState({ photos: S.photos.filter(x => x.id !== id), colors });
  flash('Photo deleted. Undo brings it back.');
}

function setPhotoZoom(id, zoom, around = null) {
  const p = photoById(id), x = last.photos && last.photos.find(q => q.p.id === id);
  zoom = clamp(zoom, 1, 4);
  if (!p) return;
  if (!x) { updatePhoto(id, { zoom }); return; }
  // keep the photo point under `around` (default: the anchor) where it is
  const pt = around || x.pl.A;
  const u = (pt[0] - x.pl.X) / x.pl.w, v = (pt[1] - x.pl.Y) / x.pl.h;
  const nxt = PH.place({ ...p, zoom }, last.res.segments);
  const a = PH.anchorFor(nxt, pt[0] - u * nxt.w, pt[1] - v * nxt.h);
  updatePhoto(id, { zoom, ...a }, { hash: false });
}

function setFocusAt(id, zx, zy) {
  const x = last.photos.find(q => q.p.id === id);
  if (!x) return;
  const fx = (zx - x.pl.X) / x.pl.w, fy = (zy - x.pl.Y) / x.pl.h;
  if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return;
  photoMode = null;
  const focus = [...(x.p.focus || []), [fx, fy]].slice(-PH.MAX_FOCUS);
  // frame the photo so every focus point sits well inside the shapes
  const a = PH.frame({ ...x.p, focus }, last.res.segments);
  updatePhoto(id, { focus, ...(a || {}) });
}

function photoStatus() {
  const placed = last.photos || [];
  const nShapes = placed.reduce((a, x) => a + x.pl.segs.length, 0);
  const warn = placed.flatMap(x => PH.checks(x.p, x.pl, S.unit).filter(c => c.kind !== 'nofocus'));
  const unplaced = S.photos.length - placed.length;
  $('status').innerHTML =
    `<span><b>${placed.length}</b> photo${placed.length === 1 ? '' : 's'} in <b>${nShapes}</b> shape${nShapes === 1 ? '' : 's'}</span>` +
    (unplaced ? `<span>${unplaced} not placed</span>` : '') +
    `<span>${last.res.segments.length} shapes in the pattern</span>` +
    (warn.length ? `<span class="warn" title="Outlined in orange. Select the photo for details.">⚠ ${warn.length} photo issue${warn.length > 1 ? 's' : ''}</span>` : '');
}

let photoListKey = '';
function syncPhotoPanel() {
  if (activeTab !== 2) return;
  const placed = last.photos || [];
  const act = photoById(activePhoto);
  if (activePhoto && !act) activePhoto = null;
  $('photoAddGroup').hidden = !!act && photoMode !== 'shapes';
  $('photoEditGroup').hidden = !act || photoMode === 'shapes';
  const n = photoSel.length;
  $('photoSelHint').textContent = n
    ? `${n} shape${n > 1 ? 's' : ''} selected. Shift-click a touching shape to add it.${photoSel.some(id => photoOwners(placed).has(id)) ? ' Shapes that already hold a photo will move to the new one.' : ''}`
    : 'Click a shape to put a photo in it. Shift-click touching shapes to spread one photo across them.';
  $('btnAddPhoto').disabled = !n;
  $('btnAddPhoto').textContent = n ? `Add photo to ${n > 1 ? `these ${n} shapes` : 'this shape'}…` : 'Select shapes to add a photo';
  if (act) {
    const x = placed.find(q => q.p.id === act.id), f = PH.FILES.get(act.fid);
    $('photoThumb').src = f ? f.url : '';
    $('photoName').textContent = f ? f.name : 'Image missing';
    const k = x ? x.pl.segs.length : 0;
    $('photoMeta').textContent = !f ? 'The image file wasn’t found in this browser. Replace it.'
      : !x ? 'Not placed. Use Change shapes to place it.'
      : `${k} shape${k > 1 ? 's' : ''} · ${f.w} × ${f.h} px`;
    const z = Math.round((act.zoom || 1) * 100);
    if (document.activeElement !== $('photoZoomNum')) $('photoZoomNum').value = z;
    $('photoZoom').value = z;
    $('photoZoom').disabled = $('photoZoomNum').disabled = !x;
    $('btnFocus').disabled = !x;
    $('btnFocus').classList.toggle('active', photoMode === 'focus');
    const nf = (act.focus || []).length;
    $('btnFocus').textContent = photoMode === 'focus' ? 'Click the photo…' : nf >= PH.MAX_FOCUS ? `${nf} of ${PH.MAX_FOCUS} focus points set` : nf ? `Add focus point (${nf} of ${PH.MAX_FOCUS})` : 'Set focus point';
    $('btnFocus').disabled = !x || nf >= PH.MAX_FOCUS;
    $('btnFocusClear').disabled = !nf;
    $('btnReframe').disabled = !x || !nf;
    if (x) {
      const r = PH.resolution(x.pl, S.unit);
      $('photoRes').innerHTML = S.unit === 'in'
        ? `Effective resolution <b>${Math.round(r.ppi)} ppi</b> at print size`
        : `Effective resolution <b>${Math.round(r.ppi)} ppi</b> · ${r.ppi >= 143.5 ? 'sharp at 1× and 2×' : r.ppi >= 71.5 ? 'sharp at 1×, soft at 2× (needs 144)' : 'soft at 1× (needs 72)'}`;
    } else $('photoRes').textContent = '';
    const cks = x ? PH.checks(act, x.pl, S.unit) : [];
    $('photoWarn').innerHTML = cks.map(c => `<li class="${c.kind === 'nofocus' ? 'info' : ''}">${c.kind === 'nofocus' ? '' : '⚠ '}${c.text}</li>`).join('');
  }
  // list
  const key = JSON.stringify([S.photos, activePhoto, placed.map(x => x.p.id), S.unit, PH.FILES.size]);
  if (key === photoListKey) return;
  photoListKey = key;
  $('photoList').innerHTML = S.photos.map((p, i) => {
    const f = PH.FILES.get(p.fid), x = placed.find(q => q.p.id === p.id);
    const cks = x ? PH.checks(p, x.pl, S.unit).filter(c => c.kind !== 'nofocus') : [];
    const st = !f ? 'Image missing' : !x ? (p.shapes.length ? 'Out of view' : 'Not placed') : cks.length ? `⚠ ${cks.length} issue${cks.length > 1 ? 's' : ''}` : `${x.pl.segs.length} shape${x.pl.segs.length > 1 ? 's' : ''}`;
    return `<li><button type="button" data-id="${p.id}" aria-current="${p.id === activePhoto}"><img src="${f ? f.url : ''}" alt=""><span><span class="nm">${f ? f.name.replace(/[<&]/g, '') : 'Photo ' + (i + 1)}</span><span class="st${cks.length || !x ? ' warn' : ''}">${st}</span></span></button></li>`;
  }).join('');
  $('photoList').querySelectorAll('button').forEach(b => { b.onclick = () => selectPhoto(b.dataset.id); });
}

function selectPhoto(id) {
  activePhoto = id; photoSel = []; photoMode = null;
  const x = (last.photos || []).find(q => q.p.id === id);
  if (!x) { photoMode = 'shapes'; flash('Click the shapes this photo should fill, then Apply.'); }
  render();
}

$('btnAddPhoto').onclick = () => { replaceTarget = null; $('photoFile').click(); };
$('btnPhotoReplace').onclick = () => { replaceTarget = activePhoto; $('photoFile').click(); };
$('photoFile').onchange = e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  if (replaceTarget) addPhotoFile(file, null, replaceTarget);
  else addPhotoFile(file, photoSel);
};
$('btnPhotoDelete').onclick = () => activePhoto && deletePhoto(activePhoto);
$('btnPhotoDone').onclick = () => { activePhoto = null; photoMode = null; render(); };
$('btnPhotoShapes').onclick = () => {
  const x = last.photos.find(q => q.p.id === activePhoto);
  photoSel = x ? x.pl.segs.map(sg => sg.shapeId).filter((v, i, a) => a.indexOf(v) === i) : [];
  photoMode = 'shapes'; render();
};
$('btnFocus').onclick = () => { photoMode = photoMode === 'focus' ? null : 'focus'; render(); };
$('btnFocusClear').onclick = () => activePhoto && updatePhoto(activePhoto, { focus: [] });
$('btnReframe').onclick = () => {
  const p = photoById(activePhoto), a = p && PH.frame(p, last.res.segments);
  if (a) updatePhoto(activePhoto, a);
};
$('photoZoom').oninput = e => activePhoto && setPhotoZoom(activePhoto, +e.target.value / 100);
$('photoZoomNum').onchange = e => activePhoto && setPhotoZoom(activePhoto, clamp(+e.target.value || 100, 100, 400) / 100);
$('showPhotoWarn').checked = UI.photoWarn;
$('showPhotoWarn').onchange = e => { UI.photoWarn = e.target.checked; saveUI(); render(); };

// drop an image file onto the canvas
stage.addEventListener('dragover', e => {
  if (![...(e.dataTransfer.types || [])].includes('Files')) return;
  e.preventDefault(); stage.classList.add('drop-target');
});
stage.addEventListener('dragleave', e => { if (e.target === stage || !stage.contains(e.relatedTarget)) stage.classList.remove('drop-target'); });
stage.addEventListener('drop', e => {
  e.preventDefault(); stage.classList.remove('drop-target');
  const file = e.dataTransfer.files && e.dataTransfer.files[0];
  if (!file) return;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const sid = el && el.getAttribute && el.getAttribute('data-sid');
  const pid = el && el.getAttribute && el.getAttribute('data-photo');
  if (pid) { addPhotoFile(file, null, pid); return; }                      // onto a photo: replace its image
  if (photoSel.length && activeTab === 2 && (!sid || photoSel.includes(sid))) { addPhotoFile(file, photoSel); return; }
  if (sid) { addPhotoFile(file, [sid]); return; }
  flash('Drop the photo onto a shape.');
});

// load stored images, then draw them
PH.loadFiles(S.photos).then(() => { photoListKey = ''; render(); });

// ---------------- export ----------------
const EXP = (() => { try { return { fmt: 'png', scale: 1, ...JSON.parse(localStorage.getItem('bsmh-export') || '{}') }; } catch { return { fmt: 'png', scale: 1 }; } })();
const saveExp = () => { try { localStorage.setItem('bsmh-export', JSON.stringify(EXP)); } catch { /* private mode */ } };
// Pixel zones export PNG or SVG; inch zones export the print PDF only.
const formatsFor = unit => unit === 'in' ? ['pdf'] : ['png', 'svg'];

function exportShapes() {
  const res = last.res, colorOf = ensureColors(res);
  const own = photoOwners(photoPlacements(res));
  return res.segments.filter(sg => !own.has(sg.shapeId)).map(sg => { const k = colorOf(sg.shapeId); return { d: sg.d, hex: COL.colorHex(k), cmyk: COL.colorCmyk(k) }; });
}
// pxPerUnit: output pixels per zone unit (the photo is cropped and sized to that)
const exportPhotos = pxPerUnit => PH.prepare(photoPlacements(last.res).map(x => x.pl), pxPerUnit);
function exportName(ext) {
  const style = { gray: 'gray300', primary: 'primary-' + COL.FAMILIES[S.fam].name, mono: 'mono-' + COL.FAMILIES[S.acc].name, harmony: 'harmony' }[S.cs];
  const sc = ext === 'png' && EXP.scale === 2 ? '@2x' : '';
  const size = S.unit === 'in' ? `${fmtIn(S.W)}x${fmtIn(S.H)}in` : `${S.W}x${S.H}`;
  return `BSMH-pattern-${String(S.n).padStart(2, '0')}-${style}-${size}${sc}.${ext}`.replace(/\s+/g, '').toLowerCase().replace('bsmh', 'BSMH');
}
function syncExport() {
  const fmts = formatsFor(S.unit);
  if (!fmts.includes(EXP.fmt)) EXP.fmt = fmts[0];
  document.querySelectorAll('#fmtList button').forEach(b => { b.hidden = !fmts.includes(b.dataset.fmt); b.setAttribute('aria-checked', b.dataset.fmt === EXP.fmt); });
  document.querySelectorAll('#scaleList button').forEach(b => b.setAttribute('aria-checked', +b.dataset.scale === EXP.scale));
  $('pngOpts').hidden = EXP.fmt !== 'png';
  const mm = v => (v / PT * 25.4).toFixed(1);
  $('fmtHint').textContent = {
    png: `Image for screens, ${S.W * EXP.scale} × ${S.H * EXP.scale} px.`,
    svg: 'Vector file for the web or to edit in Illustrator or Figma. Screen (RGB) colors.',
    pdf: `Vector PDF for print at ${fmtIn(S.W)} × ${fmtIn(S.H)} in (${mm(S.W)} × ${mm(S.H)} mm), using the brand CMYK values from the guidelines. For PNG or SVG, switch to Digital at the top of the panel.`,
  }[EXP.fmt] + (S.unit === 'px' ? ' For a print PDF, switch to Print at the top of the panel.' : '') +
    (EXP.fmt === 'pdf' && last.photos && last.photos.length ? ' Photos are included in RGB with an sRGB profile; the printer converts them to CMYK.' : '');
  const nWarn = last.photos ? last.photos.filter(x => PH.checks(x.p, x.pl, S.unit).some(c => c.kind !== 'nofocus')).length : 0;
  $('exportWarn').hidden = !nWarn;
  $('exportWarn').textContent = nWarn ? `⚠ ${nWarn} photo${nWarn > 1 ? 's need' : ' needs'} a look — see the Photo tab.` : '';
  $('exportName').textContent = exportName(EXP.fmt);
}
document.querySelectorAll('#fmtList button').forEach(b => { b.onclick = () => { EXP.fmt = b.dataset.fmt; saveExp(); syncExport(); }; });
document.querySelectorAll('#scaleList button').forEach(b => { b.onclick = () => { EXP.scale = +b.dataset.scale; saveExp(); syncExport(); }; });
async function exportBlob(fmt = EXP.fmt) {
  const shapes = exportShapes(), bg = COL.backgroundOf(S.cs);
  const title = `BSMH pattern ${String(S.n).padStart(2, '0')}`;
  if (fmt === 'svg') return new Blob([toSVG({ W: S.W, H: S.H, bg, shapes, photos: await exportPhotos(2), title })], { type: 'image/svg+xml' });
  if (fmt === 'png') return toPNG(toSVG({ W: S.W, H: S.H, bg, shapes, title }), S.W, S.H, EXP.scale, await exportPhotos(EXP.scale));
  return toPDF({ W: S.W, H: S.H, bg, shapes, photos: await exportPhotos(300 / PT), ppi: PT, title });
}
$('btnExport').onclick = async () => {
  const btn = $('btnExport');
  btn.disabled = true;
  try {
    download(await exportBlob(), exportName(EXP.fmt));
    flash(`Downloaded ${exportName(EXP.fmt)}`);
  } catch (err) { flash('Export failed: ' + err.message); }
  btn.disabled = false;
};

let flashT = 0;
function flash(msg) {
  const t = $('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(flashT); flashT = setTimeout(() => { t.hidden = true; }, 3200);
}

// ---------------- interaction ----------------
let drag = null;
stage.addEventListener('pointerdown', e => {
  if (activeTab !== 0) {
    // outside the Pattern tab the pattern stays put; on the Color tab a click picks shapes
    if (activeTab === 2) { photoPointerDown(e); return; }
    if (activeTab === 1 && S.cs !== 'gray') {
      const sid = e.target.getAttribute && e.target.getAttribute('data-sid');
      if (sid && e.target.getAttribute('data-photo')) { flash('This shape holds a photo. Edit it on the Photo tab.'); return; }
      if (!sid) colorSel = [];
      else if (e.shiftKey) colorSel = colorSel.includes(sid) ? colorSel.filter(x => x !== sid) : [...colorSel, sid];
      else colorSel = colorSel.length === 1 && colorSel[0] === sid ? [] : [sid];
      render();
    }
    return;
  }
  stage.setPointerCapture(e.pointerId); stage.classList.add('dragging'); stage.focus();
  drag = { x: e.clientX, y: e.clientY, st: { ...S, sx: 1, sy: 1 }, moved: false, target: e.target, lines: linesAround(S, 0.6) };
});
stage.addEventListener('pointermove', e => {
  if (!drag) {
    if (pick || (activeTab === 1 && S.cs !== 'gray') || activeTab === 2) drawHover(e.target.getAttribute && e.target.getAttribute('data-sid'));
    return;
  }
  if (drag.photo) { photoPointerMove(e); return; }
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
  if (d.photo) { if (d.moved) { PH.saveMeta(S.photos); commit(); } render(); return; }
  if (!d.moved && pick) {
    const sid = d.target && d.target.getAttribute && d.target.getAttribute('data-sid');
    if (sid) togglePick(sid);
  }
  if (d.moved) { writeHash(); commit(); }
};
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointerleave', () => drawHover(null));
stage.addEventListener('pointercancel', endDrag);

stage.addEventListener('wheel', e => {
  e.preventDefault();
  if (activeTab === 2) {
    // zoom the photo under the pointer (or the selected one)
    const pid = (e.target.getAttribute && e.target.getAttribute('data-photo')) || activePhoto;
    if (!pid) return;
    if (pid !== activePhoto) { activePhoto = pid; photoSel = []; photoMode = null; }
    const p = photoById(pid);
    setPhotoZoom(pid, (p.zoom || 1) * Math.exp(-e.deltaY * 0.0015), zonePoint(e));
    clearTimeout(wheelSave); wheelSave = setTimeout(() => PH.saveMeta(S.photos), 400);
    return;
  }
  if (activeTab !== 0) return;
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

let wheelSave = 0;
function zonePoint(e) {
  const r = stage.getBoundingClientRect();
  return [(e.clientX - r.left - viewFit.x0) / viewFit.v, (e.clientY - r.top - viewFit.y0) / viewFit.v];
}
function photoPointerDown(e) {
  const sid = e.target.getAttribute && e.target.getAttribute('data-sid');
  const pid = e.target.getAttribute && e.target.getAttribute('data-photo');
  if (photoMode === 'focus') {
    if (pid === activePhoto) { const [x, y] = zonePoint(e); setFocusAt(activePhoto, x, y); }
    else flash('Click inside the selected photo to set its focus point.');
    return;
  }
  if (photoMode === 'shapes') { if (sid) { togglePhotoShape(sid); render(); } return; }
  if (pid && !e.shiftKey) {
    // select the photo and start moving it
    if (activePhoto !== pid) { activePhoto = pid; photoSel = []; }
    const x = last.photos.find(q => q.p.id === pid);
    stage.setPointerCapture(e.pointerId); stage.classList.add('dragging');
    drag = { photo: pid, x: e.clientX, y: e.clientY, X: x.pl.X, Y: x.pl.Y, moved: false };
    render();
    return;
  }
  if (sid) {
    activePhoto = null;
    if (e.shiftKey) togglePhotoShape(sid);
    else photoSel = photoSel.length === 1 && photoSel[0] === sid ? [] : [sid];
  } else { photoSel = []; activePhoto = null; }
  render();
}
function photoPointerMove(e) {
  if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3) return;
  drag.moved = true;
  const x = last.photos.find(q => q.p.id === drag.photo);
  if (!x) return;
  const dx = (e.clientX - drag.x) / viewFit.v, dy = (e.clientY - drag.y) / viewFit.v;
  updatePhoto(drag.photo, PH.anchorFor(x.pl, drag.X + dx, drag.Y + dy), { hash: false, record: false });
}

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
    [kb('Esc'), 'Close dialogs / leave Fit to shapes / clear selection'],
  ]],
  ['Color tab', [
    [kb('1') + '–' + kb('4'), 'Choose the color style'],
    [kb('R'), 'Randomize colors'],
    ['Click / ' + kb(SHIFT) + ' + click', 'Select a shape / add to the selection'],
    [kb('1') + kb('2') + kb('3'), 'With shapes selected: set their tint to 100, 200 or 300'],
    [kb('⌫'), 'Selected shapes back to auto color'],
  ]],
  ['Photo tab', [
    ['Click / ' + kb(SHIFT) + ' + click', 'Select a shape / add a touching shape'],
    ['Drag', 'Move the selected photo'],
    ['Scroll', 'Zoom the photo under the pointer'],
    [kb('F'), 'Add a focus point (up to 3)'],
    [kb('⌫'), 'Delete the selected photo'],
  ]],
  ['Pattern tab', [
    [kb('1') + '–' + kb('7'), 'Choose pattern 01–07'],
    [kb('R') + ' / ' + kb(SHIFT, 'R'), 'Next / previous rotation'],
    [kb('=') + ' / ' + kb('−'), 'Bigger / smaller (5%)'],
    [kb(SHIFT, '=') + ' / ' + kb(SHIFT, '−'), 'Bigger / smaller (1%)'],
    [kb(']') + ' / ' + kb('['), 'Gap +1 / −1 (px, or pt in inch mode)'],
    [kb(SHIFT, ']') + ' / ' + kb(SHIFT, '['), 'Gap +5 / −5'],
  ]],
  ['Moving (Pattern tab)', [
    ['Drag', 'Move the pattern'],
    [kb(SHIFT) + ' + drag', 'Lock the move to 0°, 45° or 90°'],
    ['Scroll', 'Resize around the pointer'],
    [kb('←') + kb('↑') + kb('→') + kb('↓'), 'Line the nearest pattern line up with that edge'],
  ]],
  ['Alignment (Pattern tab)', [
    [kb('C'), 'Center pattern'],
    [kb('A'), 'Align nearest edges'],
    [kb('F') + ' / ' + kb(SHIFT, 'F'), 'Fit top & bottom / left & right'],
    [kb('S'), 'Fit to shapes'],
    [kb(SHIFT, 'C'), 'Center on a shape'],
  ]],
];
const keySection = ([h, rows]) => `<section><h3>${h}</h3><dl>${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl></section>`;
$('keysBody').innerHTML = `<div class="col">${[0, 3, 4].map(i => keySection(SHORTCUTS[i])).join('')}</div><div class="col">${[1, 2, 5].map(i => keySection(SHORTCUTS[i])).join('')}</div>`;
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
  if (e.key === 'Escape') {
    if (pick) exitPick();
    if (colorSel.length) { colorSel = []; render(); }
    if (activeTab === 2) { if (photoMode) photoMode = null; else { photoSel = []; activePhoto = null; } render(); }
    return;
  }
  if (typing || mod || keysDialog.open) return;
  if ((e.key === '?' || (e.key === '/' && e.shiftKey))) { e.preventDefault(); openKeys(); return; }
  if (activeTab === 1) {
    const k = e.key.toLowerCase();
    if (k === 'r' && !e.altKey) { e.preventDefault(); randomizeColors(); return; }
    if (/^[1-4]$/.test(e.key) && !colorSel.length) { e.preventDefault(); setStyle(Object.keys(COL.STYLES)[+e.key - 1]); return; }
    if (/^[1-3]$/.test(e.key) && colorSel.length && S.cs !== 'gray') {
      // set the tint of the selected shapes, keeping each one's colour
      e.preventDefault();
      const manual = { ...S.manual };
      for (const id of colorSel) { const c = effColor(id); if (c) manual[id] = c[0] + e.key; }
      if (S.cs === 'harmony' && e.key === '1') for (const id of colorSel) if (manual[id] === 'N1') manual[id] = 'N2';
      setState({ manual });
      return;
    }
    if ((e.key === 'Backspace' || e.key === 'Delete') && colorSel.length) { e.preventDefault(); autoSelected(); return; }
    return;
  }
  if (activeTab === 2) {
    if ((e.key === 'Backspace' || e.key === 'Delete') && activePhoto) { e.preventDefault(); deletePhoto(activePhoto); return; }
    if (e.key.toLowerCase() === 'f' && activePhoto && !e.altKey) { e.preventDefault(); $('btnFocus').click(); return; }
    return;
  }
  if (activeTab !== 0) return;
  if (e.target === dial && e.key.startsWith('Arrow')) return;   // the dial uses arrows itself

  const arrows = { ArrowLeft: [-1, 0, 'L'], ArrowRight: [1, 0, 'R'], ArrowUp: [0, -1, 'T'], ArrowDown: [0, 1, 'B'] };
  if (arrows[e.key]) {
    e.preventDefault();
    const [x, y, edge] = arrows[e.key];
    if (e.altKey) return;
    alignEdge(edge);
    return;
  }
  if (e.altKey) return;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const digit = /^Digit([1-7])$/.exec(e.code);
  if (digit && !e.shiftKey) { e.preventDefault(); document.querySelector(`#patternList button[data-n="${digit[1]}"]`).click(); return; }
  const act = {
    r: () => stepRotation(e.shiftKey ? -1 : 1),
    '=': () => setState({ size: clamp(S.size * (e.shiftKey ? 1.01 : 1.05), 10, 2000) }),
    '+': () => setState({ size: clamp(S.size * (e.shiftKey ? 1.01 : 1.05), 10, 2000) }),
    '-': () => setState({ size: clamp(S.size / (e.shiftKey ? 1.01 : 1.05), 10, 2000) }),
    '_': () => setState({ size: clamp(S.size / 1.01, 10, 2000) }),
    ']': () => setState({ gap: clamp(gapOf() + (e.shiftKey ? 5 : 1), limitsOf().min, limitsOf().max) }),
    '}': () => setState({ gap: clamp(gapOf() + 5, limitsOf().min, limitsOf().max) }),
    '[': () => setState({ gap: clamp(gapOf() - (e.shiftKey ? 5 : 1), limitsOf().min, limitsOf().max) }),
    '{': () => setState({ gap: clamp(gapOf() - 5, limitsOf().min, limitsOf().max) }),
    c: () => (e.shiftKey ? $('btnCenterShape').click() : $('btnCenter').click()),
    a: () => alignBest(),
    f: () => fitNearest(e.shiftKey ? 'x' : 'y'),
    s: () => $('btnShapes').click(),
  }[key];
  if (act) { e.preventDefault(); act(); }
});

new ResizeObserver(() => render()).observe(stage);

// ---------------- state in the URL ----------------
const encMap = m => Object.entries(m).map(([id, c]) => `${id}~${c}`).join(',');
function writeHash() {
  let q = (S.unit === 'in' ? 'unit=in&' : '') + NUM_KEYS.filter(k => !((k === 'sx' || k === 'sy') && S[k] === 1)).map(k => `${k}=${+S[k].toFixed(5)}`).join('&');
  if (S.cs !== 'gray') {
    q += `&cs=${S.cs}&fam=${S.fam}&acc=${S.acc}&seed=${S.seed}&col=${encMap(S.colors)}`;
    if (Object.keys(S.manual).length) q += `&man=${encMap(S.manual)}`;
  }
  history.replaceState(null, '', '#' + q);
}
function readHash() {
  const o = {};
  for (const part of location.hash.replace(/^#/, '').split('&')) {
    const [k, v] = part.split('=');
    if (!k || v === undefined) continue;
    if (NUM_KEYS.includes(k) && isFinite(+v)) o[k] = +v;
    else if (k === 'unit' && (v === 'in' || v === 'px')) o.unit = v;
    else if (k === 'cs' && ['gray', 'primary', 'mono', 'harmony'].includes(v)) o.cs = v;
    else if (k === 'fam' && /^[BMG]$/.test(v)) o.fam = v;
    else if (k === 'acc' && /^[YORVNAC]$/.test(v)) o.acc = v;
    else if (k === 'seed' && isFinite(+v)) o.seed = +v;
    else if (k === 'col') o.colors = decMap(v);
    else if (k === 'man') o.manual = decMap(v);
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
  svg: () => toSVG({ W: S.W, H: S.H, bg: COL.backgroundOf(S.cs), shapes: exportShapes() }),
  pdf: ppi => toPDF({ W: S.W, H: S.H, bg: COL.backgroundOf(S.cs), shapes: exportShapes(), ppi: ppi || (S.unit === 'in' ? PT : CONVERT_PPI) }),
  setUnit,
  randomizeColors, setStyle, selectTab, colorConflicts: () => { const c = colorConflicts(); return { tint: c.tint, same: c.same, repeat: c.repeat }; },
  info: () => { const r = last.res; return { shapes: r.segments.length, tiny: r.tiny, removed: r.removed, maxGap: r.maxGap, gapTooBig: r.gapTooBig, edges: edgeState() }; },
  alignEdges: () => alignBest(), alignEdge, undo, redo, history: () => ({ steps: hist.list.length, at: hist.i }), fitHeight: () => fitNearest('y'), fitWidth: () => fitNearest('x'),
  stretchToEdges, rotations: () => allowedRotations(pattern()),
  pickShapes: ids => { pick = { mode: 'fit', ids: ids.slice(0, 2) }; render(); }, fitShapes, centerOnShape,
  shapesInFrame: () => last.res.shapes.map(s => s.id),
  segmentsInFrame: () => [...new Set(last.res.segments.map(s => s.shapeId))],
  exportBlob,
  addPhoto: async (blob, shapes, name = 'photo.jpg') => addPhotoFile(new File([blob], name, { type: blob.type || 'image/jpeg' }), shapes),
  photos: () => (last.photos || []).map(({ p, pl }) => ({ ...p, X: pl.X, Y: pl.Y, w: pl.w, h: pl.h, B: pl.B, checks: PH.checks(p, pl, S.unit) })),
  setFocus: (id, ...pts) => { const p = photoById(id); const a = PH.frame({ ...p, focus: pts }, last.res.segments); updatePhoto(id, { focus: pts, ...(a || {}) }); },
  setPhotoZoom: (id, z) => setPhotoZoom(id, z),
  deletePhoto, adjacency: id => [...(colorAdj(last.res).get(id) || [])],
};

buildPatternList();
S.gap = clamp(Math.round(S.gap), 1, 1000);
syncControls();
if (!HAD_HASH) autoFit();
render();
commit();
