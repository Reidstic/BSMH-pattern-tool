import { PATTERNS as TRACED } from './patterns.js';
import { EXTRA_PATTERNS } from './patterns-extra.js';
const PATTERNS = [...TRACED, ...EXTRA_PATTERNS];
// Rotations a pattern could take but shouldn't offer (by choice, not geometry)
PATTERNS[2].excludeRotations = [40, 140];     // 03 Hexagon Lattice
import { VERSION } from './version.js';
import { buildPattern, placeShapes, axisLines, allowedRotations, makeTransform, gapLimits, signedArea, roundedPath } from './geometry.js';
import * as COL from './color.js';
import { toSVG, toPNG, toPDF, download } from './export.js';
import * as PH from './photos.js';
import * as TX from './text.js';
import * as LG from './logos.js';

// Pattern size 100% = the size the tool starts each pattern at in an
// HD (1920 x 1080) zone: centred, with lines on the top and bottom edges.
// It scales with the zone's short edge, so 100% looks similar at any size.
// (Pattern units are the original 1920 x 1080 artboards.)
const BASE = { 1: 3.6198, 2: 2.2291, 3: 1.5463, 4: 1.6512, 5: 2.8896, 6: 2.4768, 7: 1.8576, 8: 3.1, 9: 3.4, 10: 1.85 };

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
  cs: 'gray', fam: 'B', acc: 'Y', pal: 'cool', seed: 1, colors: {}, manual: {}, photos: [], texts: [], box: null, box2: null, rc: false };
const HAD_HASH = location.hash.length > 1;
const S = { ...DEFAULTS, ...readHash() };
// a link may hold a rotation the pattern no longer offers: use the nearest one
{
  const pat = PATTERNS[S.n - 1], rots = pat ? allowedRotations(pat) : [0], sym = (pat && pat.symmetry) || 360;
  const dist = (a, b) => { const d = Math.abs(a - b) % sym; return Math.min(d, sym - d); };
  if (!rots.some(r => dist(r, S.rotation) < 1e-6)) S.rotation = rots.reduce((a, b) => (dist(b, S.rotation) < dist(a, S.rotation) ? b : a), rots[0]);
}
// Photos are kept in this browser (too big for the link). A photo placed on a
// different pattern than the one in the link waits, unplaced, in the list.
S.photos = PH.loadMeta().map(p => (p.frame || p.n === S.n ? p : { ...p, shapes: [] }));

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
// Rounded canvas: the background's corners are concentric with the corners
// of the shapes beside them (shape corner radius h = g/2, sitting g in from
// the edge), so radius h + g. 0 when the option is off.
const canvasRadius = (st = S) => (st.rc ? gapOf(st) * 1.5 : 0);
const engineState = (st = S) => ({ ...rawEngine(st), gap: gapOf(st),
  boxes: [st.box, st.box2, ...photoFrameRects(st)].map(b => (b ? { x: b.x, y: b.y, w: b.w, h: b.h } : null)) });
// Photo frames: rectangles drawn on the Photo tab. Each one cuts the pattern
// like a text frame and holds one photo. The frame being drawn (before its
// image is chosen) is `pendingFrame`.
let pendingFrame = null;
const framedPhotos = (st = S) => (st.photos || []).filter(p => p.frame);
const photoFrameRects = (st = S) => [...framedPhotos(st).map(p => p.frame), ...(pendingFrame ? [pendingFrame] : [])];
const frameSid = pid => 'f:' + pid;
const isStretched = (st = S) => Math.abs(st.sx - 1) > 1e-6 || Math.abs(st.sy - 1) > 1e-6;

let viewFit = { v: 1, x0: 0, y0: 0 };
let last = null;
let pick = null;           // shape picking: { mode: 'fit' | 'center', ids: [] } or null
let hoverId = null, lastHover = null;

// ---------------- tabs ----------------
// Internal tab numbers stay as they were (0 Pattern … 4 Export); Format,
// added later, is 5 but shows first. TAB_ORDER is the order on screen.
const TABS = ['pattern', 'color', 'photo', 'text', 'export', 'format'].map(id => $('tab-' + id));
const TAB_ORDER = [5, 0, 1, 2, 3, 4];
let activeTab = 5;                  // start on Format: decide what you're making first
function selectTab(i) {
  const t = TABS[i];
  if (!t) return;
  activeTab = i;
  if (i !== 0) exitPick();
  if (i !== 2) cancelPhotoMode();
  if (i !== 3) { textMode = null; }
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
$('brandLogo').innerHTML = (() => { const z = LG.logoSize('bsmh', 'h'); return `<svg viewBox="0 0 ${z.w} ${z.h}" aria-hidden="true">${LG.logoItems('bsmh', 'h', 0, 0, z.w, false).map(i => `<path d="${i.d}" fill="${i.fill.hex}"${i.evenodd ? ' fill-rule="evenodd"' : ''}/>`).join('')}</svg>`; })();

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
  // the text box and text sizes scale with the zone, so the layout looks the same
  const fx = unit === 'px' ? patch.W / S.W : f, fy = unit === 'px' ? patch.H / S.H : f;
  const scaleLogo = l => (l ? { ...l, width: Math.max(1, Math.round(l.width * f)) } : l);
  if (S.box) patch.box = { ...S.box, x: S.box.x * fx, y: S.box.y * fy, w: S.box.w * fx, h: S.box.h * fy, size: Math.max(1, Math.round(S.box.size * f)), logo: scaleLogo(S.box.logo) };
  if (S.box2) patch.box2 = { ...S.box2, x: S.box2.x * fx, y: S.box2.y * fy, w: S.box2.w * fx, h: S.box2.h * fy, logo: scaleLogo(S.box2.logo) };
  if (S.texts.length) patch.texts = S.texts.map(t => ({ ...t, size: Math.max(1, Math.round(t.size * f)) }));
  if (framedPhotos().length) patch.photos = S.photos.map(p => (p.frame ? { ...p, frame: { x: p.frame.x * fx, y: p.frame.y * fy, w: p.frame.w * fx, h: p.frame.h * fy } } : p));
  // switching back and forth without touching anything returns the same gap
  // and zone (whole points/pixels would otherwise drift, e.g. 10 px → 2 pt → 8 px)
  if (unitMemo && unitMemo.to === S.unit && unitMemo.after === JSON.stringify([S.W, S.H, S.gap])) {
    const { box, box2, texts, ...rest } = unitMemo.before;
    Object.assign(patch, rest);
    if (unitMemo.afterText === JSON.stringify([S.box, S.box2, S.texts])) Object.assign(patch, { box, box2, texts });
  }
  unitMemo = { to: unit, before: { W: S.W, H: S.H, gap: S.gap, box: S.box, box2: S.box2, texts: S.texts } };
  setState(patch);
  unitMemo.after = JSON.stringify([S.W, S.H, S.gap]);
  unitMemo.afterText = JSON.stringify([S.box, S.box2, S.texts]);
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
  $('rotHint').textContent = 'Only angles that keep the lines on the grid. Turns that look identical are skipped.';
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
$('btnStretch').onclick = () => stretchFourth();
$('btnFitH').onclick = () => fitNearest('y');
$('btnFitW').onclick = () => fitNearest('x');
$('btnShapes').onclick = () => (pick && pick.mode === 'fit' ? exitPick() : enterPick('fit'));
$('btnCenterShape').onclick = () => (pick && pick.mode === 'center' ? exitPick() : enterPick('center'));
document.querySelectorAll('.dp[data-edge]').forEach(b => { b.onclick = () => alignEdge(b.dataset.edge); });

function syncStretch() {
  const p = activeTab === 0 ? stretchPlan() : null;
  const b = $('btnStretch');
  b.disabled = !p;
  b.textContent = p ? `Stretch to ${p.edge} edge (${p.pct > 0 ? '+' : ''}${p.pct.toFixed(1)}% ${p.axis === 'x' ? 'wide' : 'tall'})` : isStretched() ? 'Stretched to 4th edge' : 'Stretch to 4th edge';
  b.title = p ? '' : isStretched() ? 'Moving, resizing or rotating removes the stretch.' : 'Available when exactly 3 edges line up and a line sits within 6% of the 4th.';
}
function syncControls() {
  document.querySelectorAll('#patternList button').forEach(b => b.setAttribute('aria-checked', +b.dataset.n === S.n));
  $('patternName').textContent = `Pattern ${String(S.n).padStart(2, '0')} · ${pattern().name}`;
  $('roundCorners').checked = !!S.rc;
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
  const hasText = new Set(activeTab === 3 ? S.texts.map(t => t.shape) : []);
  const rc = canvasRadius();
  // Export tab with a transparent background: show it as a checkerboard
  const clearBg = activeTab === 4 && EXP.clear && S.unit !== 'in';
  if (clearBg) {
    const c = 8 * px;
    html += `<defs><pattern id="checker" width="${2 * c}" height="${2 * c}" patternUnits="userSpaceOnUse"><rect width="${2 * c}" height="${2 * c}" fill="#fff"/><rect width="${c}" height="${c}" fill="#e3e4e4"/><rect x="${c}" y="${c}" width="${c}" height="${c}" fill="#e3e4e4"/></pattern></defs>`;
  }
  html += `<rect x="0" y="0" width="${S.W}" height="${S.H}" rx="${rc}" ry="${rc}" fill="${clearBg ? 'url(#checker)' : COL.backgroundOf(S.cs).hex}" stroke="#d6d7d7" stroke-width="${px}"/>`;
  html += '<g>' + res.segments.map(s => owner.has(s.shapeId)
    ? `<path data-sid="${s.shapeId}" data-photo="${owner.get(s.shapeId)}" d="${s.d}" fill="none" pointer-events="all"/>`
    : `<path data-sid="${s.shapeId}"${hasText.has(s.shapeId) ? ' data-hastext="1"' : ''} d="${s.d}" fill="${COL.colorHex(colorOf(s.shapeId))}"/>`).join('') + '</g>';
  for (const fs of frameSegs(res)) html += `<path data-sid="${fs.shapeId}" data-photo="${fs.frame}" d="${fs.d}" fill="${owner.has(fs.shapeId) ? 'none' : COL.colorHex('W')}" pointer-events="all"/>`;
  const pend = pendingFrame && res.boxes && res.boxes[2 + framedPhotos().length];
  if (pend) html += `<path d="${pend.d}" fill="#E6E7E8" stroke="#0033A0" stroke-width="${2 * px}" stroke-dasharray="${6 * px} ${4 * px}" pointer-events="none"/>`;
  html += photoLayer(placed);
  const lay = textLayout(res, colorOf, owner);
  last.text = lay;
  html += itemsSVG(textItems(lay, res), ' pointer-events="none"');
  // warnings and selection drawn on top (editor only, never exported)
  const tiny = activeTab === 0 ? res.segments.filter(s => s.tiny) : [];
  if (tiny.length) html += `<g fill="none" stroke="#E35205" stroke-width="${2 * px}" stroke-dasharray="${5 * px} ${3 * px}" pointer-events="none">` + tiny.map(s => `<path d="${s.d}"/>`).join('') + '</g>';
  if (activeTab === 1 && !drag && UI.conflicts) {
    const cf = colorConflicts();
    const soft = res.segments.filter(s => cf.soft.has(s.shapeId)), bad = res.segments.filter(s => cf.strong.has(s.shapeId));
    if (soft.length) html += `<g fill="none" stroke="#C98A00" stroke-width="${1.5 * px}" stroke-dasharray="${2 * px} ${3 * px}" stroke-linecap="round" pointer-events="none">` + soft.map(s => `<path d="${s.d}"/>`).join('') + '</g>';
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
  if (activeTab === 3) html += textOverlay(lay, res, px);
  html += `<g id="hoverLayer" fill="rgba(0,51,160,.12)" stroke="#93A9D7" stroke-width="${2 * px}" pointer-events="none"></g>`;
  if (activeTab === 5) html = formatCanvas(px);     // Format tab: just the canvas and its size
  view.innerHTML = html;
  hoverId = null; drawHover(lastHover);
  stage.classList.toggle('picking', !!pick);
  stage.classList.toggle('coloring', activeTab === 1 && S.cs !== 'gray');
  stage.classList.toggle('photoing', activeTab === 2);
  stage.classList.toggle('texting', activeTab === 3);
  stage.classList.toggle('drawing-box', activeTab === 3 && (textMode === 'box' || textMode === 'box2'));
  stage.classList.toggle('picking-shape', activeTab === 3 && textMode === 'shape');
  stage.classList.toggle('drawing-pframe', activeTab === 2 && photoMode === 'frame');
  stage.classList.toggle('photo-focus', activeTab === 2 && photoMode === 'focus');
  stage.classList.toggle('patterning', activeTab === 0);
  stage.classList.toggle('photo-adding', activeTab === 2 && (photoMode === 'add' || photoMode === 'shapes'));
  status(res);
  if (activeTab === 0) syncStretch();
  syncColorPanel();
  syncPhotoPanel();
  syncTextPanel();
  if (activeTab === 4) syncExport();
  gapHint();
  banner();
}

// The Format tab shows only the canvas: its shape (with rounded corners if
// on) and its size, so the choice being made is the canvas, not the pattern.
function formatCanvas(px) {
  const rc = canvasRadius(), inch = S.unit === 'in';
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const iw = Math.round(S.W * 100), ih = Math.round(S.H * 100);   // 1/100 px or pt: whole numbers for the ratio
  const g = gcd(iw, ih), rw = iw / g, rh = ih / g;
  const ratio = rw <= 40 && rh <= 40 ? `${rw}:${rh}` : (S.W / S.H).toFixed(2) + ':1';
  const size = inch ? `${+(S.W / PT).toFixed(3)} × ${+(S.H / PT).toFixed(3)} in` : `${S.W} × ${S.H} px`;
  const fs = Math.min(30 * px, S.W / 9, S.H / 4), cx = S.W / 2, cy = S.H / 2;
  return `<rect x="0" y="0" width="${S.W}" height="${S.H}" rx="${rc}" ry="${rc}" fill="#fff" stroke="#0033A0" stroke-width="${2 * px}"/>` +
    `<text x="${cx}" y="${cy}" text-anchor="middle" font-family="BSMH Sans Headline, BSMH Sans, sans-serif" font-weight="800" font-size="${fs}" fill="#0033A0">${size}</text>` +
    `<text x="${cx}" y="${cy + fs * 0.95}" text-anchor="middle" font-family="BSMH Sans, sans-serif" font-size="${fs * 0.5}" fill="#63666A">${ratio} · ${inch ? 'Print' : 'Digital'}</text>`;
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
  if (activeTab === 3) { textStatus(); return; }
  if (activeTab === 5) {
    const inch = S.unit === 'in';
    $('status').innerHTML = `<span><b>${inch ? +(S.W / PT).toFixed(3) + ' × ' + +(S.H / PT).toFixed(3) + ' in' : S.W + ' × ' + S.H + ' px'}</b></span>` +
      `<span>${inch ? 'Print · exports a CMYK PDF' : 'Digital · exports PNG or SVG'}</span>` + (S.rc ? '<span>Rounded corners</span>' : '');
    return;
  }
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
  el.textContent = capped ? `Using ${g} ${u}: this canvas and pattern size allow ${lim.min}–${lim.max} ${u} (you set ${S.gap} ${u}). It returns to ${S.gap} ${u} when that fits again.`
    : `${lim.min}–${lim.max} ${u} at this canvas size.`;
}

function banner() {
  const b = $('banner');
  if (activeTab === 3 && !!textMode) {
    b.className = 'banner info'; b.hidden = false;
    b.innerHTML = textMode === 'shape'
      ? `<span><b>Headline in a shape:</b> click a shape that’s big enough for a headline.</span><button id="pkX">Cancel</button>`
      : `<span><b>${textMode === 'box' ? 'Text frame' : 'Logo frame'}:</b> drag on the canvas to draw it. Edges snap to pattern lines; hold Alt to place freely.</span><button id="pkX">Cancel</button>`;
    $('pkX').onclick = () => { textMode = null; render(); };
    return;
  }
  if (activeTab === 2 && photoMode === 'focus') {
    b.className = 'banner info'; b.hidden = false;
    b.innerHTML = `<span><b>Focus point:</b> click an important part of the photo, like a face. The photo re-frames to keep every focus point clear of gaps and edges.</span><button id="pkX">Cancel</button>`;
    $('pkX').onclick = () => { photoMode = null; render(); };
    return;
  }
  if (activeTab === 2 && photoMode === 'add') {
    b.className = 'banner info'; b.hidden = false;
    const n = photoSel.length;
    b.innerHTML = `<span><b>New photo:</b> click a shape. Click more touching shapes to spread one photo across them (${n} selected).</span>` +
      `<button class="primary" id="pkA" ${n ? '' : 'disabled'}>Choose image…</button><button id="pkX">Cancel</button>`;
    $('pkA').onclick = () => { replaceTarget = null; $('photoFile').click(); };
    $('pkX').onclick = () => { cancelPhotoMode(); render(); };
    return;
  }
  if (activeTab === 2 && (photoMode === 'frame' || photoMode === 'frameImage')) {
    if (photoMode === 'frame' && redrawFrame) {
      b.className = 'banner info'; b.hidden = false;
      b.innerHTML = `<span><b>Redraw frame:</b> drag on the canvas to draw the photo’s new frame. Edges snap to pattern lines; hold Alt to place freely.</span><button id="pkX">Cancel</button>`;
      $('pkX').onclick = () => { cancelPhotoMode(); render(); };
      return;
    }
    b.className = 'banner info'; b.hidden = false;
    b.innerHTML = photoMode === 'frame'
      ? `<span><b>Photo frame:</b> drag on the canvas to draw it. Edges snap to pattern lines; hold Alt to place freely.</span><button id="pkX">Cancel</button>`
      : `<span><b>Photo frame:</b> choose an image for it.</span><button class="primary" id="pkA">Choose image…</button><button id="pkX">Cancel</button>`;
    if ($('pkA')) $('pkA').onclick = () => { replaceTarget = null; $('photoFile').click(); };
    $('pkX').onclick = () => { cancelPhotoMode(); render(); };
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
    b.innerHTML = `<span><b>Fit to shapes:</b> click one or two shapes (${n} selected), then choose how they should fill the canvas.</span>` +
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
  if ('n' in patch && patch.n !== S.n && !('texts' in patch) && S.texts.length) { patch = { ...patch, texts: [] }; setTimeout(() => flash('Headlines in shapes were removed with the pattern change. Undo brings them back.'), 0); }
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
const HIST_KEYS = ['rc', 'texts', 'box', 'box2', 'photos', 'unit', 'n', 'W', 'H', 'gap', 'size', 'rotation', 'ox', 'oy', 'sx', 'sy', 'cs', 'fam', 'acc', 'pal', 'seed', 'colors', 'manual'];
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

// Stretch to the 4th edge: when three edges line up, stretch along the open
// axis (anchored at the opposite, aligned edge) so the nearest line — just
// inside or just outside — meets the 4th edge. Limited to STRETCH_LIMIT.
const STRETCH_LIMIT = 0.10;
function stretchPlan(st = S) {
  if (isStretched(st)) return null;
  const e = edgeState(st);
  if (e.T + e.B + e.L + e.R !== 3) return null;
  const m = maskOf(st), L = linesAround(st, 0.3);
  const [axis, fixed, free, edge] = !e.R ? ['x', m[0], m[2], 'right'] : !e.L ? ['x', m[2], m[0], 'left'] : !e.B ? ['y', m[1], m[3], 'bottom'] : ['y', m[3], m[1], 'top'];
  let best = null;
  for (const v of (axis === 'x' ? snapX(L) : snapY(L))) {
    if ((v - fixed) * (free - fixed) <= 1e-9) continue;
    const r = (free - fixed) / (v - fixed);
    if (Math.abs(r - 1) > STRETCH_LIMIT || Math.abs(r - 1) < 1e-6) continue;
    if (!best || Math.abs(r - 1) < Math.abs(best - 1)) best = r;
  }
  if (!best) return null;
  const c = axis === 'x' ? st.W / 2 : st.H / 2;
  const sx = axis === 'x' ? best : 1, sy = axis === 'y' ? best : 1;
  const d = fixed - (c + (fixed - c) * best);
  return { patch: { sx, sy, ...shifted({ ...st, sx, sy }, axis === 'x' ? d : 0, axis === 'y' ? d : 0) }, pct: (best - 1) * 100, edge, axis };
}
function stretchFourth() {
  const p = stretchPlan();
  if (!p) { flash('Line up 3 edges first (Align nearest edges). The 4th needs a line within 10%.'); return; }
  setState(p.patch);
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
  const picking = pick || (activeTab === 1 && S.cs !== 'gray') || activeTab === 2 || activeTab === 3;
  const own = last.photos ? photoOwners(last.photos) : new Map();
  let ids = id ? [id] : [];
  if ((activeTab === 1 || activeTab === 3) && own.has(id)) ids = [];  // photo shapes take no colour or text
  if (activeTab === 3 && id && textSel && textSel.kind === 'shape' && textSel.id === id) ids = [];
  if (activeTab === 3 && textMode !== 'shape' && !S.texts.some(t => t.shape === id)) ids = [];  // empty shapes only light up after 'Add text to a shape'
  if (activeTab === 2 && !own.has(id) && photoMode !== 'add' && photoMode !== 'shapes') ids = [];  // empty shapes only light up after 'Add photo'
  if (activeTab === 2 && own.has(id) && photoMode !== 'shapes' && photoMode !== 'add') {    // hovering a photo outlines all of it
    const pid = own.get(id);
    ids = pid === activePhoto ? [] : [...own].filter(([, v]) => v === pid).map(([k]) => k);
  }
  const skip = pick ? pick.ids : activeTab === 1 ? colorSel : photoSel;
  // outline the finished (offset + rounded) shape, every visible piece of it
  const segs = picking ? (activeTab === 2 ? photoSegs(last.res) : last.res.segments).filter(s => ids.includes(s.shapeId) && !skip.includes(s.shapeId)) : [];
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
const colorOpts = () => ({ style: S.cs, fam: S.fam, acc: S.acc, pal: S.pal });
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
  if (!last || S.cs === 'gray') return { ids: new Set(), soft: new Set(), strong: new Set(), tint: 0, tintSoft: 0, same: 0, repeat: 0 };
  const { items, adj } = ruleData(last.res);
  const cols = Object.fromEntries(items.map(it => [it.id, effColor(it.id)]));
  const cf = COL.conflicts(items, adj, cols, S.cs);
  // 100 tints touching, matching colors and repeated 100s are warnings (orange);
  // lighter tints touching is only a caution (yellow)
  const strong = new Set([...cf.tintStrong, ...cf.same, ...cf.repeat]);
  const soft = new Set([...cf.tint].filter(id => !strong.has(id)));
  const tintSoft = [...cf.tint].filter(id => !cf.tintStrong.has(id)).length;
  return { ids: new Set([...strong, ...soft]), strong, soft, tint: cf.tintStrong.size, tintSoft, same: cf.same.size, repeat: cf.repeat.size };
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
  if (S.cs === 'mix') {
    if (S.pal === key) return;
    // swap palettes colour for colour (1st → 1st …), keeping every tint
    const from = COL.PALETTES[S.pal].fams, to = COL.PALETTES[key].fams;
    const map = c => { if (c === 'W') return c; const i = from.indexOf(c[0]); const k2 = (i >= 0 ? to[i] : to[0]) + c[1]; return k2 === 'N1' ? 'N2' : k2; };
    const swap = m => Object.fromEntries(Object.entries(m).map(([id, c]) => [id, map(c)]));
    setState({ pal: key, colors: swap(S.colors), manual: swap(S.manual) });
    return;
  }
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
    mix: ['A3', 'B1', 'C3', 'C2', 'B2', 'A2'],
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
  b.innerHTML = stylePreview(k) + `<span class="lbl">${i + 1}. ${st.label}${k === 'mix' ? ' <span class="adv-tag">Advanced</span>' : ''}</span>`;
  b.onclick = () => setStyle(k);
  $('styleList').appendChild(b);
});
$('btnRandom').onclick = () => randomizeColors();
$('btnAutoSel').onclick = () => autoSelected();
$('btnClearManual').onclick = () => setState({ manual: {} });

let panelKey = '';
function syncColorPanel() {
  document.querySelectorAll('#styleList button').forEach(b => { b.setAttribute('aria-checked', b.dataset.cs === S.cs); if (b.dataset.cs === 'mix') b.hidden = !advShown('paletteMix'); });
  const gray = S.cs === 'gray';
  $('familyGroup').hidden = !(S.cs === 'primary' || S.cs === 'mono' || S.cs === 'mix');
  $('randomGroup').hidden = gray;
  $('shapeGroup').hidden = gray;
  // families
  const keys = S.cs === 'primary' ? COL.PRIMARY_KEYS : S.cs === 'mix' ? Object.keys(COL.PALETTES) : COL.ACCENT_KEYS;
  const cur = S.cs === 'primary' ? S.fam : S.cs === 'mix' ? S.pal : S.acc;
  const fk = S.cs + '|' + cur;
  if (fk !== panelKey) {
    panelKey = fk;
    $('familyTitle').textContent = S.cs === 'primary' ? 'Primary color' : S.cs === 'mix' ? 'Palette' : 'Accent color';
    $('familyList').innerHTML = S.cs === 'mix'
      ? keys.map(k => { const P = COL.PALETTES[k]; return `<button type="button" role="radio" data-k="${k}" aria-checked="${k === cur}" title="${P.fams.map(f => COL.FAMILIES[f].name).join(', ')}"><span class="dots">${P.fams.map(f => `<i style="background:${COL.colorHex(f + (f === 'N' ? 2 : 1))}"></i>`).join('')}</span>${P.name}</button>`; }).join('')
      : (S.cs === 'primary' || S.cs === 'mono') ? keys.map(k =>
      `<button type="button" role="radio" data-k="${k}" aria-checked="${k === cur}"><span class="dots">${[1, 2, 3].map(t => `<i style="background:${COL.colorHex(k + t)}"></i>`).join('')}</span>${COL.FAMILIES[k].name}</button>`).join('') : '';
    $('familyList').querySelectorAll('button').forEach(b => { b.onclick = () => setFamily(b.dataset.k); });
  }
  $('randomHint').textContent = S.cs === 'mix'
    ? `${COL.PALETTES[S.pal].fams.map(f => COL.FAMILIES[f].name).join(', ')} in all three tints. Neighbours always step to a different tint; strong 100 tints stay sparing and off the biggest shapes.`
    : S.cs === 'harmony'
    ? 'Follows the brand rules: strong 100 tints sparingly, no Navy 100, Red 100 rarely and only on small shapes, Yellow 300 and Orange 300 favoured for big shapes, and neighbours avoid matching tints and colors.'
    : 'Follows the brand rules: strong 100 tints sparingly, 200 and 300 tints in near-equal parts, and neighbours avoid matching tints.';
  // swatches
  const grid = $('swatchGrid');
  if (gray) { grid.innerHTML = ''; return; }
  const allowed = COL.allowedColors(S.cs, S.fam, S.acc, S.pal);
  const selCols = new Set(colorSel.map(effColor));
  const fams = S.cs === 'harmony' ? COL.ACCENT_KEYS : S.cs === 'mix' ? COL.PALETTES[S.pal].fams : [S.cs === 'primary' ? S.fam : S.acc];
  grid.className = 'swatches' + (S.cs === 'harmony' ? '' : ' narrow');
  let h = '';
  for (const t of [1, 2, 3]) for (const f of fams) {
    const k = f + t, ok = allowed.includes(k);
    h += `<button type="button" data-k="${k}" title="${COL.colorName(k)}${ok ? '' : ' (not used here)'}" aria-label="${COL.colorName(k)}" aria-pressed="${colorSel.length > 0 && selCols.size === 1 && selCols.has(k)}" style="background:${COL.colorHex(k)}" ${ok && colorSel.length ? '' : 'disabled'}></button>`;
  }
  grid.innerHTML = h;
  grid.querySelectorAll('button').forEach(b => { b.onclick = () => assignColor(b.dataset.k); });
  const nManual = Object.keys(S.manual).length;
  $('selHint').textContent = colorSel.length
    ? `${colorSel.length} shape${colorSel.length > 1 ? 's' : ''} selected — pick a color${S.cs === 'harmony' || S.cs === 'mix' ? ' (rows are 100, 200 and 300 tints)' : ''}. Shift-click to add or remove shapes, Esc to clear.`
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
    (cf.tint ? `<span class="warn" title="Outlined in orange. Strong 100 tints shouldn’t touch. Try Randomize, or pick a different tint.">⚠ ${cf.tint} 100 tints touch</span>` : '') +
    (cf.tintSoft ? `<span class="caution" title="Dotted in yellow. Lighter tints touching is softer, but it’s better avoided. Try Randomize, or pick a different tint.">${cf.tintSoft} share a light tint</span>` : '') +
    (cf.same ? `<span class="warn" title="Outlined in orange. In harmony patterns neighbours should use different colors.">⚠ ${cf.same} share a color with a neighbour</span>` : '') +
    (cf.repeat ? `<span class="warn" title="Outlined in orange. Each color's 100 tint should appear only once per design.">⚠ ${cf.repeat} repeat a 100 tint</span>` : '');
}


// ---------------- editor preferences (this browser only, not in the link) ----------------
const UI = (() => { try { return { conflicts: true, photoWarn: true, advanced: false, ...JSON.parse(localStorage.getItem('bsmh-ui') || '{}') }; } catch { return { conflicts: true, photoWarn: true, advanced: false }; } })();
// Advanced features: options still waiting for brand approval. Hidden unless
// Settings > Advanced features is on (saved in this browser), or the design
// already uses one (so shared links still show what they use).
const ADVANCED = {
  paletteMix: { name: 'Palette mix color style', where: 'Color tab', inUse: () => S.cs === 'mix' },
};
const advShown = id => UI.advanced || ADVANCED[id].inUse();
const saveUI = () => { try { localStorage.setItem('bsmh-ui', JSON.stringify(UI)); } catch { /* private mode */ } };
$('roundCorners').onchange = e => setState({ rc: e.target.checked });
$('showConflicts').checked = UI.conflicts;
$('showConflicts').onchange = e => { UI.conflicts = e.target.checked; saveUI(); render(); };

// ---------------- photos ----------------
let photoSel = [];          // shape ids selected on the Photo tab
let activePhoto = null;     // id of the photo being edited
let photoMode = null;       // null | 'add' (choosing shapes for a new photo) | 'frame' (drawing a photo frame) | 'frameImage' (frame drawn, waiting for its image) | 'focus' (next click sets the focus point) | 'shapes' (choosing its shapes)
let redrawFrame = null;     // photo id whose frame is being redrawn
function cancelPhotoMode() {
  if (photoMode === 'frame' && redrawFrame) redrawFrame = null;
  photoMode = null; photoSel = []; pendingFrame = null;
}
let replaceTarget = null;   // photo id when the file picker is replacing an image

// Placed photos for this render: [{ p, pl }] (pl from PH.place)
// The frames' rounded rectangles, as segments a photo can fill.
function frameSegs(res) {
  const out = [];
  framedPhotos().forEach((p, i) => {
    const b = res.boxes && res.boxes[2 + i];
    if (b) out.push({ id: frameSid(p.id), shapeId: frameSid(p.id), poly: b.poly, d: b.d, rect: b.rect, frame: p.id });
  });
  return out;
}
const photoSegs = res => { const f = frameSegs(res); return f.length ? [...res.segments, ...f] : res.segments; };
function photoPlacements(res) {
  const out = [], segs = photoSegs(res);
  for (const p of S.photos) { const pl = PH.place(p, segs); if (pl) out.push({ p, pl }); }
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
  // tiny edge pieces: worth watching while placing a photo frame (as on the Text tab)
  const tiny = res.segments.filter(s => s.tiny);
  if (tiny.length) h += `<g fill="none" stroke="#E35205" stroke-width="${2 * px}" stroke-dasharray="${5 * px} ${3 * px}" pointer-events="none">${tiny.map(s => `<path d="${s.d}"/>`).join('')}</g>`;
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
    const fs = act.p.frame && act.pl.segs[0] && act.pl.segs[0].rect;
    if (fs && !drag && photoMode !== 'focus') h += moveGrip(fs, px, `data-pframe="${act.p.id}"`) + frameHandles(fs, px, `data-pframe="${act.p.id}"`);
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

async function addPhotoFile(file, shapes, replaceId = null, frame = null) {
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
    photos.push(frame ? { id, n: S.n, frame, shapes: [frameSid(id)], ...fresh } : { id, n: S.n, shapes: [...shapes], ...fresh });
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
  const nxt = PH.place({ ...p, zoom }, photoSegs(last.res));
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
  const a = PH.frame({ ...x.p, focus }, photoSegs(last.res));
  updatePhoto(id, { focus, ...(a || {}) });
}

function photoStatus() {
  const placed = last.photos || [];
  const nShapes = placed.reduce((a, x) => a + (x.p.frame ? 0 : x.pl.segs.length), 0);
  const nFrames = placed.filter(x => x.p.frame).length;
  const warn = placed.flatMap(x => PH.checks(x.p, x.pl, S.unit).filter(c => c.kind !== 'nofocus'));
  const unplaced = S.photos.length - placed.length;
  $('status').innerHTML =
    `<span><b>${placed.length}</b> photo${placed.length === 1 ? '' : 's'}${placed.length ? ' in ' + [nShapes && `<b>${nShapes}</b> shape${nShapes === 1 ? '' : 's'}`, nFrames && `<b>${nFrames}</b> frame${nFrames === 1 ? '' : 's'}`].filter(Boolean).join(' and ') : ''}</span>` +
    (unplaced ? `<span>${unplaced} not placed</span>` : '') +
    `<span>${last.res.segments.length} shapes in the pattern</span>` +
    (warn.length ? `<span class="warn" title="Outlined in orange. Select the photo for details.">⚠ ${warn.length} photo issue${warn.length > 1 ? 's' : ''}</span>` : '') +
    (last.res.tiny ? `<span class="warn" title="Outlined in orange. Move or resize the frame so its edges land on pattern lines.">⚠ ${last.res.tiny} tiny shape${last.res.tiny > 1 ? 's' : ''}</span>` : '');
}

let photoListKey = '';
function syncPhotoPanel() {
  if (activeTab !== 2) return;
  const placed = last.photos || [];
  const act = photoById(activePhoto);
  if (activePhoto && !act) activePhoto = null;
  $('photoAddGroup').hidden = !!act && !(['shapes', 'add', 'frameImage'].includes(photoMode) || (photoMode === 'frame' && !redrawFrame));
  $('photoEditGroup').hidden = !act || photoMode === 'shapes';
  const n = photoSel.length;
  const adding = photoMode === 'add';
  const moving = adding && photoSel.some(id => photoOwners(placed).has(id));
  $('photoSelHint').hidden = !moving;
  $('photoSelHint').textContent = moving ? 'Shapes that already hold a photo will move to the new one.' : '';
  const framing = (photoMode === 'frame' && !redrawFrame) || photoMode === 'frameImage';
  modeButton($('btnAddPhoto'), adding, 'Add photo to shapes');
  modeButton($('btnDrawPhotoFrame'), framing, 'Draw photo frame');
  modeHint($('photoModeHint'), adding ? 'Click a shape. Click more touching shapes to spread one photo across them, then choose an image.'
    : photoMode === 'frame' && !redrawFrame ? 'Drag on the canvas to draw the frame. Edges snap to pattern lines; hold Alt to place freely. Watch for tiny shapes outlined in orange.'
    : photoMode === 'frameImage' ? 'Now choose an image for the frame. You can also drop an image file onto it.' : '');
  $('btnChooseImage').hidden = !(adding || photoMode === 'frameImage');
  $('btnChooseImage').disabled = adding && !n;
  $('btnChooseImage').textContent = photoMode === 'frameImage' ? 'Choose image for this frame…' : n ? `Choose image for ${n > 1 ? `these ${n} shapes` : 'this shape'}…` : 'Choose image…';
  // a frame photo has no shapes to change; its frame can be redrawn instead
  const isFrame = !!(act && act.frame);
  modeButton($('btnPhotoShapes'), photoMode === 'frame' && !!redrawFrame, isFrame ? 'Redraw frame' : 'Change shapes');
  if (act) {
    const x = placed.find(q => q.p.id === act.id), f = PH.FILES.get(act.fid);
    $('photoThumb').src = f ? f.url : '';
    $('photoName').textContent = f ? f.name : 'Image missing';
    const k = x ? x.pl.segs.length : 0;
    $('photoMeta').textContent = !f ? 'The image file wasn’t found in this browser. Replace it.'
      : !x ? 'Not placed. Use Change shapes to place it.'
      : `${act.frame ? 'Photo frame' : `${k} shape${k > 1 ? 's' : ''}`} · ${f.w} × ${f.h} px`;
    const z = Math.round((act.zoom || 1) * 100);
    if (document.activeElement !== $('photoZoomNum')) $('photoZoomNum').value = z;
    $('photoZoom').value = z;
    $('photoZoom').disabled = $('photoZoomNum').disabled = !x;
    $('btnFocus').disabled = !x;
    modeHint($('focusModeHint'), photoMode === 'focus' && 'Click an important part of the photo, like a face.');
    const nf = (act.focus || []).length;
    modeButton($('btnFocus'), photoMode === 'focus', nf >= PH.MAX_FOCUS ? `${nf} of ${PH.MAX_FOCUS} focus points set` : nf ? `Add focus point (${nf} of ${PH.MAX_FOCUS})` : 'Set focus point');
    $('btnFocus').disabled = !x || (nf >= PH.MAX_FOCUS && photoMode !== 'focus');
    $('btnFocusClear').disabled = !nf;
    $('btnReframe').disabled = !x || !nf;
    if (x) {
      const r = PH.resolution(x.pl, S.unit);
      $('photoRes').innerHTML = S.unit === 'in'
        ? `Effective resolution <b>${Math.round(r.ppi)} dpi</b> at print size`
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
    const st = !f ? 'Image missing' : !x ? (p.shapes.length ? 'Out of view' : 'Not placed') : cks.length ? `⚠ ${cks.length} issue${cks.length > 1 ? 's' : ''}` : p.frame ? 'Photo frame' : `${x.pl.segs.length} shape${x.pl.segs.length > 1 ? 's' : ''}`;
    const nm = f ? f.name.replace(/[<&"]/g, '') : 'Photo ' + (i + 1);
    return `<li><button type="button" class="pick" data-id="${p.id}" aria-current="${p.id === activePhoto}"><img src="${f ? f.url : ''}" alt=""><span><span class="nm">${nm}</span><span class="st${cks.length || !x ? ' warn' : ''}">${st}</span></span></button>` +
      `<button type="button" class="del" data-del="${p.id}" aria-label="Delete ${nm}" title="Delete photo"><svg viewBox="0 0 20 20"><path d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10"/></svg></button></li>`;
  }).join('');
  $('photoList').querySelectorAll('button.pick').forEach(b => { b.onclick = () => selectPhoto(b.dataset.id); });
  $('photoList').querySelectorAll('button.del').forEach(b => { b.onclick = () => deletePhoto(b.dataset.del); });
}

function selectPhoto(id) {
  activePhoto = id; photoSel = []; photoMode = null;
  const x = (last.photos || []).find(q => q.p.id === id);
  if (!x) { photoMode = 'shapes'; flash('Click the shapes this photo should fill, then Apply.'); }
  render();
}

$('btnAddPhoto').onclick = () => {
  const was = photoMode === 'add';
  cancelPhotoMode();
  if (!was) { photoMode = 'add'; activePhoto = null; }
  render();
};
$('btnDrawPhotoFrame').onclick = () => {
  const was = photoMode === 'frame' || photoMode === 'frameImage';
  cancelPhotoMode();
  if (!was) { photoMode = 'frame'; activePhoto = null; }
  render();
};
$('btnChooseImage').onclick = () => { if (photoSel.length || photoMode === 'frameImage') { replaceTarget = null; $('photoFile').click(); } };
$('btnPhotoReplace').onclick = () => { replaceTarget = activePhoto; $('photoFile').click(); };
$('photoFile').onchange = e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  if (replaceTarget) addPhotoFile(file, null, replaceTarget);
  else if (photoMode === 'frameImage' && pendingFrame) { const f = pendingFrame; pendingFrame = null; photoMode = null; addPhotoFile(file, [], null, f); }
  else { const ids = photoSel; photoMode = null; addPhotoFile(file, ids); }
};
$('btnPhotoDelete').onclick = () => activePhoto && deletePhoto(activePhoto);
$('btnPhotoDone').onclick = () => { activePhoto = null; photoMode = null; render(); };
$('btnPhotoShapes').onclick = () => {
  const p = photoById(activePhoto);
  if (p && p.frame) {
    if (photoMode === 'frame' && redrawFrame) { redrawFrame = null; photoMode = null; }
    else { redrawFrame = p.id; photoMode = 'frame'; }
    render(); return;
  }
  const x = last.photos.find(q => q.p.id === activePhoto);
  photoSel = x ? x.pl.segs.map(sg => sg.shapeId).filter((v, i, a) => a.indexOf(v) === i) : [];
  photoMode = 'shapes'; render();
};
$('btnFocus').onclick = () => { photoMode = photoMode === 'focus' ? null : 'focus'; render(); };
$('btnFocusClear').onclick = () => activePhoto && updatePhoto(activePhoto, { focus: [] });
$('btnReframe').onclick = () => {
  const p = photoById(activePhoto), a = p && PH.frame(p, photoSegs(last.res));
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
  if (photoMode === 'frameImage' && pendingFrame) { const f = pendingFrame; pendingFrame = null; photoMode = null; addPhotoFile(file, [], null, f); return; }
  if (photoSel.length && activeTab === 2 && (!sid || photoSel.includes(sid))) { const ids = photoSel; photoMode = null; addPhotoFile(file, ids); return; }
  if (sid) { addPhotoFile(file, [sid]); return; }
  flash('Drop the photo onto a shape.');
});

// load stored images, then draw them
PH.loadFiles(S.photos).then(() => { photoListKey = ''; render(); });

// ---------------- text ----------------
// S.texts: headlines in shapes [{ shape, text, align, size, color }]
// S.box:   the text frame { x, y, w, h, fill, outline, align, size, label, headline, lead, body, colors, logo }
// S.box2:  the logo frame { x, y, w, h, fill, outline, logo }
// logo:    { brand: 'bsmh'|'bs'|'mh', lockup: 'h'|'s'|'y', width } (pt)
let textSel = null;          // { kind: 'shape', id } | { kind: 'box', which: 'box'|'box2' } | null
let textMode = null;         // 'box' | 'box2' while drawing that frame, 'shape' while picking a shape
const FRAMES = ['box', 'box2'];
const minShapeText = () => (S.unit === 'in' ? 14 : 24);       // smallest headline allowed in a shape
const defaultTextSize = () => Math.max(12, Math.round(Math.min(S.W, S.H) * 0.07));
const maxTextSize = () => Math.max(24, Math.round(Math.min(S.W, S.H) * 0.3));
const defaultLogoWidth = () => Math.max(24, Math.round(Math.min(S.W, S.H) * 0.22));
const maxLogoWidth = () => Math.max(48, Math.round(Math.max(S.W, S.H)));
const OUTLINE = { hex: '#C1C3C2', cmyk: [24, 18, 20, 0] };      // Gray 200
const outlineWidth = () => (S.unit === 'in' ? 1 : Math.max(1, Math.round(Math.min(S.W, S.H) / 540)));
// Brand headlines from the guidelines
const BRAND_HEADLINES = [
  'The strongest spirit in health care', 'Good will be done', 'Grow toward greatness',
  'Whatever you do, do it with your whole heart', 'Let’s put good to work',
  'Caring makes the heart grow stronger', 'Care and pride and joy', 'Big hearts wanted',
  'Where passion and purpose collide', 'Your best is yet to come',
];
const headlineOptions = () => '<option value="">Brand headlines…</option>' + BRAND_HEADLINES.map((h, i) => `<option value="${i}">${h}</option>`).join('');

// The biggest visible piece of a shape (a frame can cut a shape in two).
function shapeSeg(res, id) {
  let best = null, ba = -1;
  for (const sg of res.segments) if (sg.shapeId === id) { const a = Math.abs(signedArea(sg.poly)); if (a > ba) { ba = a; best = sg; } }
  return best;
}
const isWhiteOrStrong = key => key === 'W' || COL.tintOf(key) === 1;
// 100 tints a shape may be switched to so it can hold text, in this colour style
function strongColors() {
  if (S.cs === 'gray') return ['W'];
  return COL.allowedColors(S.cs, S.fam, S.acc, S.pal).filter(k => COL.tintOf(k) === 1);
}
function boxFills() { return ['W', ...(S.cs === 'gray' ? [] : strongColors())]; }
const frameRes = (res, which) => (res.boxes ? res.boxes[FRAMES.indexOf(which)] : null);

// cached fitting (it runs on every render while the pattern moves)
const fitCache = new Map();
function cached(key, fn) {
  if (fitCache.has(key)) return fitCache.get(key);
  const v = fn();
  if (fitCache.size > 400) fitCache.clear();
  fitCache.set(key, v);
  return v;
}
const polyKey = p => p.map(([x, y]) => x.toFixed(2) + ',' + y.toFixed(2)).join(';');
function canHoldText(seg) {
  if (!TX.isReady()) return true;
  const [ox, oy] = seg.poly[0], rel = seg.poly.map(([x, y]) => [x - ox, y - oy]);
  return !!cached('ok|' + minShapeText() + '|' + polyKey(rel), () => TX.fitShape('Headline', minShapeText(), rel, 'center', minShapeText()));
}

// ---- logos and brand colours ----
const logoBrands = () => [...new Set(FRAMES.map(k => S[k] && S[k].logo && S[k].logo.brand).filter(Boolean))];
// The headline blue that goes with the logos in this design (null if none / mixed)
function expectedBlue() { const b = logoBrands(); return b.length === 1 ? LG.BRAND_BLUE[b[0]] : null; }
// Headlines using the other blue: [{ kind: 'shape', id } | { kind: 'box' }]
function brandMismatches(lay) {
  const want = expectedBlue();
  if (!want) return [];
  const out = [];
  for (const s of lay.shapes) if (s.fit && s.okBg && (s.color === 'B1' || s.color === 'M1') && s.color !== want) out.push({ kind: 'shape', id: s.t.shape });
  if (lay.box && lay.box.blocks.some(b => b.style === 'headline' && (b.color === 'B1' || b.color === 'M1') && b.color !== want)) out.push({ kind: 'box' });
  return out;
}
function fixBrandColors() {
  const want = expectedBlue();
  if (!want) return;
  const patch = { texts: S.texts.map(t => ((t.color === 'B1' || t.color === 'M1') ? { ...t, color: want } : t)) };
  if (S.box) patch.box = { ...S.box, colors: { ...S.box.colors, headline: want } };
  setState(patch);
}

// Layout of everything textual for this render.
function textLayout(res, colorOf, owner) {
  const out = { shapes: [], box: null, box2: null };
  if (!TX.isReady()) return out;
  for (const t of S.texts) {
    if (!t.text.trim()) continue;
    const seg = shapeSeg(res, t.shape);
    if (!seg) { out.shapes.push({ t, missing: true }); continue; }
    const bg = colorOf(t.shape);
    const okBg = !owner.has(t.shape) && isWhiteOrStrong(bg);
    const allowed = TX.textColorsFor('headline', bg === 'W');
    const color = allowed.includes(t.color) ? t.color : allowed[0];
    // fit in the shape's own coordinates, so moving the pattern reuses the result
    const [ox, oy] = seg.poly[0], rel = seg.poly.map(([x, y]) => [x - ox, y - oy]);
    const f0 = cached(['s', t.text, t.size, t.align, minShapeText(), polyKey(rel)].join('|'), () => TX.fitShape(t.text, t.size, rel, t.align, minShapeText()));
    const fit = f0 && { ...f0, x: f0.x + ox, y: f0.y + oy };
    out.shapes.push({ t, seg, bg, okBg, color, fit });
  }
  const fr = frameRes(res, 'box');
  if (S.box && fr) {
    const b = S.box, fill = boxFills().includes(b.fill) ? b.fill : 'W';
    const blocks = TX.ORDER.filter(k => (b[k] || '').trim()).map(k => {
      const allowed = TX.textColorsFor(k, fill === 'W');
      return { style: k, text: b[k], color: allowed.includes(b.colors[k]) ? b.colors[k] : allowed[0] };
    });
    const logo = b.logo && LG.logoSize(b.logo.brand, b.logo.lockup);
    const lg = logo && { w: b.logo.width, h: b.logo.width * logo.h / logo.w };
    const [x0, y0] = fr.poly[0], [x1, y1] = fr.poly[2];
    const fit = blocks.length || lg ? cached(['b', JSON.stringify(blocks), b.size, b.align, JSON.stringify(b.logo || null), x0, y0, x1, y1].join('|'), () => TX.fitBox(blocks, b.size, [x0, y0, x1, y1], b.align, 4, lg)) : null;
    out.box = { fill, fit, blocks };
  }
  const f2 = frameRes(res, 'box2');
  if (S.box2 && f2) {
    const b = S.box2, fill = boxFills().includes(b.fill) ? b.fill : 'W';
    const [x0, y0] = f2.poly[0], [x1, y1] = f2.poly[2];
    let logo = null;
    const sz = b.logo && LG.logoSize(b.logo.brand, b.logo.lockup);
    if (sz) {
      const pad = Math.max(gapOf(), 0.1 * Math.min(x1 - x0, y1 - y0));
      const w = Math.max(1, Math.min(b.logo.width, x1 - x0 - 2 * pad, (y1 - y0 - 2 * pad) * sz.w / sz.h));
      const h = w * sz.h / sz.w;
      logo = { x: (x0 + x1 - w) / 2, y: (y0 + y1 - h) / 2, w, h, scaled: w < b.logo.width - 1e-6 };
    }
    out.box2 = { fill, logo };
  }
  return out;
}

// A frame's outline is stroked inside its edge: the same rounded rectangle
// inset by half the stroke.
function insideOutline(fr, w) {
  const h = gapOf() / 2, i = w / 2;
  const [a, b] = fr.poly[0], [c, d] = fr.poly[2];
  const poly = [[a + i, b + i], [c - i, b + i], [c - i, d - i], [a + i, d - i]];
  return roundedPath(poly, Math.max(0, h - i));
}

// Drawing items [{ d, fill?, stroke?, width?, evenodd? }] for the frames, logos and text.
function textItems(lay, res) {
  const items = [];
  const frame = (which, L) => {
    const fr = frameRes(res, which);
    items.push({ d: fr.d, fill: { hex: COL.colorHex(L.fill), cmyk: COL.colorCmyk(L.fill) } });
    if (S[which].outline && L.fill === 'W') items.push({ d: insideOutline(fr, outlineWidth()), stroke: OUTLINE, width: outlineWidth() });
  };
  if (lay.box) {
    frame('box', lay.box);
    const f = lay.box.fit;
    if (f) {
      for (const p of TX.stackPaths(f.stack, f.x, f.y)) items.push({ d: p.d, fill: TX.TEXT_COLORS[p.color] });
      if (f.logo && S.box.logo) items.push(...LG.logoItems(S.box.logo.brand, S.box.logo.lockup, f.logo.x, f.logo.y, f.logo.w, lay.box.fill !== 'W'));
    }
  }
  if (lay.box2) {
    frame('box2', lay.box2);
    const l = lay.box2.logo;
    if (l) items.push(...LG.logoItems(S.box2.logo.brand, S.box2.logo.lockup, l.x, l.y, l.w, lay.box2.fill !== 'W'));
  }
  for (const s of lay.shapes) {
    if (!s.fit || !s.okBg) continue;
    const st = { ...s.fit.st, lines: s.fit.st.lines.map(l => ({ ...l, color: s.color })) };
    for (const p of TX.stackPaths(st, s.fit.x, s.fit.y)) items.push({ d: p.d, fill: TX.TEXT_COLORS[p.color] });
  }
  return items;
}
const itemsSVG = (items, attrs = '') => items.map(it => it.stroke
  ? `<path d="${it.d}" fill="none" stroke="${it.stroke.hex}" stroke-width="${it.width}"${attrs}/>`
  : `<path d="${it.d}" fill="${it.fill.hex}"${it.evenodd ? ' fill-rule="evenodd"' : ''}${attrs}/>`).join('');

// A round grip above a photo frame for moving the frame itself (dragging
// inside a photo moves the image, so the frame needs its own handle).
function moveGrip([x0, y0, x1], px, attr) {
  const cx = (x0 + x1) / 2, cy = y0 - 22 * px, r = 10 * px, a = 5 * px, t = 2 * px;
  const arrows = `M${cx - a} ${cy}H${cx + a}M${cx} ${cy - a}V${cy + a}` +
    `M${cx - a + t} ${cy - t}L${cx - a} ${cy}L${cx - a + t} ${cy + t}M${cx + a - t} ${cy - t}L${cx + a} ${cy}L${cx + a - t} ${cy + t}` +
    `M${cx - t} ${cy - a + t}L${cx} ${cy - a}L${cx + t} ${cy - a + t}M${cx - t} ${cy + a - t}L${cx} ${cy + a}L${cx + t} ${cy + a - t}`;
  return `<line x1="${cx}" y1="${cy + r}" x2="${cx}" y2="${y0}" stroke="#0033A0" stroke-width="${1.5 * px}" pointer-events="none"/>` +
    `<g data-handle="move" ${attr} style="cursor:move"><title>Drag to move the frame</title><circle data-handle="move" ${attr} cx="${cx}" cy="${cy}" r="${r}" fill="#fff" stroke="#0033A0" stroke-width="${1.5 * px}"/>` +
    `<path d="${arrows}" fill="none" stroke="#0033A0" stroke-width="${1.3 * px}" stroke-linecap="round" stroke-linejoin="round" pointer-events="none"/></g>`;
}
// Eight resize handles around a frame rectangle.
function frameHandles([x0, y0, x1, y1], px, attr) {
  const hs = 9 * px, pts = { nw: [x0, y0], n: [(x0 + x1) / 2, y0], ne: [x1, y0], e: [x1, (y0 + y1) / 2], se: [x1, y1], s: [(x0 + x1) / 2, y1], sw: [x0, y1], w: [x0, (y0 + y1) / 2] };
  const cur = { nw: 'nwse', se: 'nwse', ne: 'nesw', sw: 'nesw', n: 'ns', s: 'ns', e: 'ew', w: 'ew' };
  let h = '';
  for (const [k, [x, y]] of Object.entries(pts)) h += `<rect data-handle="${k}" ${attr} x="${x - hs / 2}" y="${y - hs / 2}" width="${hs}" height="${hs}" fill="#fff" stroke="#0033A0" stroke-width="${1.5 * px}" style="cursor:${cur[k]}-resize"/>`;
  return h;
}
function textOverlay(lay, res, px) {
  let h = '';
  // tiny edge pieces: worth watching while placing a frame
  const tiny = res.segments.filter(s => s.tiny);
  const bad = lay.shapes.filter(s => s.seg && (!s.okBg || !s.fit));
  const warn = [...tiny.map(s => s.d), ...bad.map(s => s.seg.d)];
  if (warn.length) h += `<g fill="none" stroke="#E35205" stroke-width="${2 * px}" stroke-dasharray="${5 * px} ${3 * px}" pointer-events="none">${warn.map(d => `<path d="${d}"/>`).join('')}</g>`;
  // frames take clicks on the Text tab (select / move)
  for (const which of FRAMES) { const fr = frameRes(res, which); if (fr) h += `<path data-box="${which}" d="${fr.d}" fill="transparent" pointer-events="all"/>`; }
  if (textSel && textSel.kind === 'shape') {
    const seg = shapeSeg(res, textSel.id);
    if (seg) h += `<path d="${seg.d}" fill="none" stroke="#0033A0" stroke-width="${3 * px}" pointer-events="none"/>`;
  }
  const fr = textSel && textSel.kind === 'box' && frameRes(res, textSel.which);
  if (fr) {
    const [x0, y0, x1, y1] = fr.rect, which = textSel.which;
    h += `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="none" stroke="#0033A0" stroke-width="${2 * px}" stroke-dasharray="${6 * px} ${4 * px}" pointer-events="none"/>`;
    h += frameHandles(fr.rect, px, `data-which="${which}"`);
  }
  return h;
}

// ---- snapping and dragging frames ----
let boxSnap = null;
function snapTargets(which) {
  const st = engineState({ ...S, box: null, box2: null, photos: [] });
  const m = maskOf(S);
  const L = axisLines(st, m);
  const xs = [...L.xs, ...L.vx, m[0], m[2]], ys = [...L.ys, ...L.vy, m[1], m[3]];
  // the other frames' edges too, so they line up
  for (const o of allFrames(which)) { xs.push(o.x, o.x + o.w); ys.push(o.y, o.y + o.h); }
  return { xs: [...new Set(xs)], ys: [...new Set(ys)], m };
}
function snapVal(v, arr, thr) {
  let best = v, bd = thr;
  for (const a of arr) { const d = Math.abs(a - v); if (d < bd) { bd = d; best = a; } }
  return best;
}
const boxThr = () => 8 / viewFit.v;
function newFrame(which, r) {
  const base = { x: r[0], y: r[1], w: r[2] - r[0], h: r[3] - r[1], fill: 'W', outline: false };
  const brand = logoBrands()[0] || 'bsmh';
  if (which === 'box2') return { ...base, logo: { brand, lockup: 's', width: defaultLogoWidth() } };
  return { ...base, align: 'tl', size: Math.max(12, Math.round(Math.min(S.W, S.H) * 0.06)), logo: null,
    label: '', headline: 'Headline', lead: '', body: '', colors: { label: 'K', headline: expectedBlue() || 'B1', lead: 'K', body: 'K' } };
}
function rectFromDrag(d, p, free) {
  const T = boxSnap, thr = free ? 0 : boxThr();
  const m = T.m, cl = (v, a, b) => Math.min(b, Math.max(a, v));
  let [x0, y0, x1, y1] = d.rect;
  const sx = v => cl(snapVal(v, T.xs, thr), m[0], m[2]), sy = v => cl(snapVal(v, T.ys, thr), m[1], m[3]);
  if (d.mode === 'draw') {
    const a = d.start, b = [sx(p[0]), sy(p[1])];
    return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  }
  const dx = p[0] - d.p0[0], dy = p[1] - d.p0[1];
  if (d.mode === 'move') {
    const w = x1 - x0, hh = y1 - y0;
    let nx = cl(x0 + dx, m[0], m[2] - w), ny = cl(y0 + dy, m[1], m[3] - hh);
    if (!free) {
      const a = snapVal(nx, T.xs, thr) - nx, b = snapVal(nx + w, T.xs, thr) - (nx + w);
      nx += Math.abs(a) <= Math.abs(b) ? (a || b) : (b || a);
      const c = snapVal(ny, T.ys, thr) - ny, e = snapVal(ny + hh, T.ys, thr) - (ny + hh);
      ny += Math.abs(c) <= Math.abs(e) ? (c || e) : (e || c);
      nx = cl(nx, m[0], m[2] - w); ny = cl(ny, m[1], m[3] - hh);
    }
    return [nx, ny, nx + w, ny + hh];
  }
  const hd = d.mode;   // resize by handle
  if (hd.includes('w')) x0 = sx(x0 + dx);
  if (hd.includes('e')) x1 = sx(x1 + dx);
  if (hd.includes('n')) y0 = sy(y0 + dy);
  if (hd.includes('s')) y1 = sy(y1 + dy);
  return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
}
const minBoxSide = () => Math.max(gapOf() * 4, Math.min(S.W, S.H) * 0.06);
const rectOf = b => [b.x, b.y, b.x + b.w, b.y + b.h];
// Every frame on the canvas except one: 'box', 'box2', a photo id, or 'pending'.
function allFrames(skip) {
  const out = [];
  if (S.box && skip !== 'box') out.push(S.box);
  if (S.box2 && skip !== 'box2') out.push(S.box2);
  for (const p of framedPhotos()) if (p.id !== skip) out.push(p.frame);
  if (pendingFrame && skip !== 'pending') out.push(pendingFrame);
  return out;
}
// frames may touch but not overlap (their gap would be lost)
function overlapsFrame(f, skip) {
  if (!f) return false;
  const a = rectOf(f), e = 1e-6;
  return allFrames(skip).some(o => { const b = rectOf(o); return a[0] < b[2] - e && b[0] < a[2] - e && a[1] < b[3] - e && b[1] < a[3] - e; });
}
const framesOverlap = which => overlapsFrame(S[which], which);

function textPointerDown(e) {
  const p = zonePoint(e);
  const handle = e.target.getAttribute && e.target.getAttribute('data-handle');
  const onBox = e.target.getAttribute && e.target.getAttribute('data-box');
  const sid = e.target.getAttribute && e.target.getAttribute('data-sid');
  if (textMode === 'shape') {
    if (!sid) { textMode = null; render(); return; }
    if (e.target.getAttribute('data-photo')) { flash('This shape holds a photo, so it can’t hold text.'); return; }
    const seg = shapeSeg(last.res, sid);
    if (seg && !S.texts.some(t => t.shape === sid) && !canHoldText(seg)) { flash('This shape is too small for a headline. Try a bigger one.'); return; }
    textMode = null;
    textSel = { kind: 'shape', id: sid };
    render();
    setTimeout(() => { const ta = $('txtShapeText'); if (ta && !$('txtShapeGroup').hidden && !$('txtShapeEdit').hidden) ta.focus(); }, 0);
    return;
  }
  if (textMode) {
    const which = textMode;
    boxSnap = snapTargets(which);
    const start = [snapVal(p[0], boxSnap.xs, e.altKey ? 0 : boxThr()), snapVal(p[1], boxSnap.ys, e.altKey ? 0 : boxThr())];
    drag = { text: true, which, mode: 'draw', start, rect: [start[0], start[1], start[0], start[1]], prev: S[which], moved: false };
    stage.setPointerCapture(e.pointerId);
    return;
  }
  if (handle || onBox) {
    const which = handle ? e.target.getAttribute('data-which') : onBox;
    if (!S[which]) return;
    textSel = { kind: 'box', which };
    boxSnap = snapTargets(which);
    drag = { text: true, which, mode: handle || 'move', p0: p, rect: rectOf(S[which]), prev: S[which], moved: false };
    stage.setPointerCapture(e.pointerId); stage.classList.add('dragging');
    render();
    return;
  }
  if (e.target.getAttribute && e.target.getAttribute('data-photo')) { jumpTo({ kind: 'photo', id: e.target.getAttribute('data-photo') }); return; }
  if (sid && S.texts.some(t => t.shape === sid)) {
    const seg = shapeSeg(last.res, sid);
    if (seg && !S.texts.some(t => t.shape === sid) && !canHoldText(seg)) { flash('This shape is too small for a headline. Try a bigger one.'); return; }
    textSel = { kind: 'shape', id: sid };
    render();
    setTimeout(() => { const ta = $('txtShapeText'); if (ta && !$('txtShapeGroup').hidden && !$('txtShapeEdit').hidden) ta.focus(); }, 0);
    return;
  }
  textSel = null; render();
}
function textPointerMove(e) {
  const p = zonePoint(e);
  if (!drag.moved && drag.mode !== 'draw' && Math.hypot(p[0] - drag.p0[0], p[1] - drag.p0[1]) * viewFit.v < 3) return;
  drag.moved = true;
  const r = rectFromDrag(drag, p, e.altKey), which = drag.which;
  const base = S[which] || newFrame(which, r);
  setState({ [which]: { ...base, x: r[0], y: r[1], w: r[2] - r[0], h: r[3] - r[1] } }, { hash: false, record: false });
}
function textPointerUp(d) {
  const which = d.which, f = S[which];
  if (d.mode === 'draw') {
    textMode = null;
    if (!f || f.w < minBoxSide() || f.h < minBoxSide()) { setState({ [which]: d.prev }, { record: false }); flash('Drag to draw a bigger frame.'); render(); return; }
  } else if (!d.moved) { render(); return; }
  if (framesOverlap(which)) {
    setState({ [which]: d.prev }, { record: false });
    flash('Frames can’t overlap each other.');
    render();
    return;
  }
  if (f.w < minBoxSide() || f.h < minBoxSide()) setState({ [which]: { ...f, w: Math.max(f.w, minBoxSide()), h: Math.max(f.h, minBoxSide()) } }, { record: false });
  if (d.mode === 'draw') { textSel = { kind: 'box', which }; flash(which === 'box' ? 'Text frame added. Type your text in the panel.' : 'Logo frame added. Pick the logo in the panel.'); }
  commit(); writeHash(); render();
}

// ---- panel ----
const setText = (shape, patch) => {
  const has = S.texts.some(t => t.shape === shape);
  const texts = has ? S.texts.map(t => (t.shape === shape ? { ...t, ...patch } : t))
    : [...S.texts, { shape, text: '', align: 'left', size: defaultTextSize(), color: expectedBlue() || 'B1', ...patch }];
  setState({ texts: texts.filter(t => t.text.trim() || t.shape === shape) });
};
const curFrame = () => (textSel && textSel.kind === 'box' ? textSel.which : null);
const setFrame = patch => { const w = curFrame(); if (w && S[w]) setState({ [w]: { ...S[w], ...patch } }); };
const setLogo = patch => {
  const w = curFrame(); if (!w || !S[w]) return;
  const cur = S[w].logo || { brand: logoBrands()[0] || 'bsmh', lockup: 's', width: defaultLogoWidth() };
  const logo = patch === null ? null : { ...cur, ...patch };
  const next = { ...S[w], logo };
  // picking a brand sets the text frame's headline to that brand's blue
  if (logo && patch.brand && S.box && (S.box.colors.headline === 'B1' || S.box.colors.headline === 'M1')) {
    const want = LG.BRAND_BLUE[logo.brand];
    if (w === 'box') next.colors = { ...next.colors, headline: want };
    else setTimeout(() => S.box && setState({ box: { ...S.box, colors: { ...S.box.colors, headline: want } } }), 0);
  }
  setState({ [w]: next });
};
const chip = (v, label, on) => `<button type="button" role="radio" data-v="${v}" aria-checked="${on}">${label}</button>`;
const colorChip = (k, on) => `<button type="button" role="radio" data-v="${k}" aria-checked="${on}"><i style="background:${TX.TEXT_COLORS[k].hex}"></i>${TX.TEXT_COLORS[k].name}</button>`;
const swatchBtn = (k, on) => `<button type="button" data-v="${k}" aria-pressed="${on}" title="${COL.colorName(k)}" aria-label="${COL.colorName(k)}" style="background:${COL.colorHex(k)}"></button>`;

function brandWarnHTML(lay) {
  const b = logoBrands();
  if (b.length > 1) return `<p class="hint warn-box">⚠ The two frames use logos from different brands (${b.map(x => LG.BRANDS[x]).join(', ')}).</p>`;
  const mm = brandMismatches(lay);
  if (!mm.length) return '';
  const want = expectedBlue();
  return `<p class="hint warn-box">⚠ With the ${LG.BRANDS[b[0]]} logo, headlines should be ${TX.TEXT_COLORS[want].name}. ${mm.length} headline${mm.length > 1 ? 's use' : ' uses'} the other blue. <button type="button" class="linkbtn" data-fixbrand="1">Match all</button></p>`;
}

// Buttons that start a click-on-the-canvas step all work the same way: light
// at rest; while the step runs the button reads "Cancel" (light blue) and the
// instructions sit as plain text under the buttons.
function modeButton(btn, on, label) {
  btn.textContent = on ? 'Cancel' : label;
  btn.classList.toggle('mode-on', on);
  btn.setAttribute('aria-pressed', on);
}
function modeHint(el, text) { el.hidden = !text; el.textContent = text || ''; }

function syncTextPanel() {
  if (activeTab !== 3) return;
  if (textSel && textSel.kind === 'box' && !S[textSel.which]) textSel = null;
  const lay = last.text || { shapes: [], box: null, box2: null };
  modeButton($('btnAddShapeText'), textMode === 'shape', 'Add text to a shape');
  modeButton($('btnDrawBox'), textMode === 'box', S.box ? 'Redraw text frame' : 'Draw text frame');
  modeButton($('btnDrawLogo'), textMode === 'box2', S.box2 ? 'Redraw logo frame' : 'Draw logo frame');
  modeHint($('drawBoxHint'), textMode && {
    shape: 'Click a shape that’s big enough for a headline. Headlines sit on white or a 100 tint, so if the shape is lighter you can switch its color next.',
    box: 'Drag on the canvas to draw the text frame. Edges snap to pattern lines; hold Alt to place freely. Watch for tiny shapes outlined in orange.',
    box2: 'Drag on the canvas to draw the logo frame. Edges snap to pattern lines; hold Alt to place freely.',
  }[textMode]);
  $('txtShapeGroup').hidden = !(textSel && textSel.kind === 'shape');
  $('txtBoxGroup').hidden = !(textSel && textSel.kind === 'box');
  $('txtBrandWarn').innerHTML = brandWarnHTML(lay);
  if (textSel && textSel.kind === 'shape') {
    const id = textSel.id, t = S.texts.find(x => x.shape === id);
    const L = lay.shapes.find(s => s.t.shape === id);
    const bg = ensureColors(last.res)(id);
    const ok = isWhiteOrStrong(bg);
    $('txtRecolor').hidden = ok;
    $('txtShapeEdit').hidden = !ok;
    if (!ok) $('txtRecolorSw').innerHTML = strongColors().map(k => `<button type="button" data-v="${k}" class="named" style="background:${COL.colorHex(k)}">${COL.colorName(k)}</button>`).join('');
    const ta = $('txtShapeText');
    if (document.activeElement !== ta) ta.value = t ? t.text : '';
    if (!$('txtShapeHeadlines').options.length) $('txtShapeHeadlines').innerHTML = headlineOptions();
    const align = t ? t.align : 'left';
    $('txtShapeAlign').querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', b.dataset.v === align));
    const allowed = TX.textColorsFor('headline', bg === 'W');
    const color = t && allowed.includes(t.color) ? t.color : allowed[0];
    $('txtShapeColorWrap').hidden = allowed.length < 2;
    $('txtShapeColor').innerHTML = allowed.map(k => colorChip(k, k === color)).join('');
    const size = t ? t.size : defaultTextSize();
    for (const el of [$('txtShapeSize'), $('txtShapeSizeNum')]) { el.min = minShapeText(); el.max = maxTextSize(); if (document.activeElement !== el) el.value = size; }
    $('txtShapeFit').textContent = !t || !t.text.trim() ? `Fills the shape at up to this size; never smaller than ${minShapeText()} pt.`
      : !L || !L.fit ? `⚠ Doesn't fit at ${minShapeText()} pt. Shorten the text or pick a bigger shape.`
      : L.fit.scaled ? `Scaled to ${Math.round(L.fit.S)} pt to fit the shape.` : `${Math.round(L.fit.S)} pt.`;
    $('btnTxtRemove').disabled = !t;
  }
  const w = curFrame();
  if (w && S[w]) {
    const b = S[w], fills = boxFills(), fill = fills.includes(b.fill) ? b.fill : 'W';
    const isText = w === 'box';
    $('txtBoxTitle').textContent = isText ? 'Text frame' : 'Logo frame';
    $('boxFill').innerHTML = fills.map(k => swatchBtn(k, k === fill)).join('');
    $('boxFill').className = 'swatches' + (fills.length > 4 ? '' : ' narrow');
    $('boxOutlineWrap').hidden = fill !== 'W';
    $('boxOutline').checked = !!b.outline;
    $('boxTextOnly').hidden = !isText;
    $('btnBoxDelete').textContent = isText ? 'Delete text frame' : 'Delete logo frame';
    // logo
    const logo = b.logo;
    $('logoBrand').innerHTML = (isText ? chip('', 'None', !logo) : '') + Object.entries(LG.BRANDS).map(([k, n]) => chip(k, n, !!logo && logo.brand === k)).join('');
    $('logoOpts').hidden = !logo;
    if (logo) {
      $('logoLockup').innerHTML = Object.entries(LG.LOCKUPS).map(([k, n]) => chip(k, n, logo.lockup === k)).join('');
      for (const el of [$('logoWidth'), $('logoWidthNum')]) { el.max = maxLogoWidth(); if (document.activeElement !== el) el.value = Math.round(logo.width); }
      const scaled = isText ? (lay.box && lay.box.fit && lay.box.fit.logo && lay.box.fit.logo.w < logo.width - 1e-6) : (lay.box2 && lay.box2.logo && lay.box2.logo.scaled);
      $('logoFit').textContent = (fill === 'W' ? 'Full-color logo on white.' : 'White logo on a color fill.') + (scaled ? ' Scaled down to fit the frame.' : '') +
        (isText ? { tl: ' Sits at the bottom left of the frame.', ml: ' Sits under the text, left aligned.', cc: ' Sits under the text, centered.' }[b.align] : ' Always centered in the frame.');
    }
    if (isText) {
      $('boxAlign').querySelectorAll('button').forEach(x => x.setAttribute('aria-checked', x.dataset.v === b.align));
      for (const el of [$('boxSize'), $('boxSizeNum')]) { el.max = maxTextSize(); if (document.activeElement !== el) el.value = b.size; }
      const f = lay.box && lay.box.fit;
      const sizes = f && f.stack.lines.length ? TX.ORDER.filter(k => (b[k] || '').trim()).map(k => `${TX.STYLES[k].name} ${+(f.S * TX.RATIO[k]).toFixed(1)}`).join(' · ') + ' pt' : '';
      $('boxFit').textContent = !sizes ? 'Type some text below.' : f.scaled === 'overflow' ? `⚠ The text doesn't fit. Make the frame bigger or shorten the text. (${sizes})`
        : f.scaled ? `Scaled down to fit: ${sizes}` : sizes;
      // fields: rebuild only when the fill (and so the colour choices) changes
      if ($('boxFields').dataset.key !== fill) {
        $('boxFields').dataset.key = fill;
        $('boxFields').innerHTML = TX.ORDER.map(k => {
          const allowed = TX.textColorsFor(k, fill === 'W');
          const input = k === 'label' ? `<input type="text" id="bf_${k}" placeholder="Optional">` : `<textarea id="bf_${k}" rows="${k === 'body' ? 4 : 2}" placeholder="Optional"></textarea>`;
          return `<div class="tfield"><span>${TX.STYLES[k].name}<small>${{ label: 'Bold, all caps', headline: 'Headline ExtraBold', lead: 'Narrow SemiBold', body: 'Regular' }[k]}</small></span>` +
            (k === 'headline' ? `<select class="headlines" id="bf_headlines">${headlineOptions()}</select>` : '') + input +
            (allowed.length > 1 ? `<div class="chips colors" data-style="${k}" role="radiogroup" aria-label="${TX.STYLES[k].name} color"></div>` : '') + '</div>';
        }).join('');
        for (const k of TX.ORDER) $('bf_' + k).oninput = e => setFrame({ [k]: e.target.value });
        $('bf_headlines').onchange = e => { if (e.target.value !== '') { setFrame({ headline: BRAND_HEADLINES[+e.target.value] }); e.target.value = ''; } };
        $('boxFields').querySelectorAll('.chips').forEach(c => { c.onclick = e => { const x = e.target.closest('button'); if (x) setFrame({ colors: { ...S.box.colors, [c.dataset.style]: x.dataset.v } }); }; });
      }
      for (const k of TX.ORDER) {
        const el = $('bf_' + k);
        if (document.activeElement !== el) el.value = b[k] || '';
        const c = $('boxFields').querySelector(`.chips[data-style="${k}"]`);
        if (c) { const allowed = TX.textColorsFor(k, fill === 'W'); const cur = allowed.includes(b.colors[k]) ? b.colors[k] : allowed[0]; c.innerHTML = allowed.map(x => colorChip(x, x === cur)).join(''); }
      }
    }
  }
}

function textStatus() {
  const lay = last.text || { shapes: [] };
  const n = S.texts.filter(t => t.text.trim()).length;
  const issues = lay.shapes.filter(s => s.seg && s.t.text.trim() && (!s.okBg || !s.fit)).length + (lay.box && lay.box.fit && lay.box.fit.scaled === 'overflow' ? 1 : 0);
  const scaled = lay.shapes.filter(s => s.fit && s.fit.scaled).length + (lay.box && lay.box.fit && lay.box.fit.scaled === true ? 1 : 0);
  const brand = (logoBrands().length > 1 ? 1 : 0) + brandMismatches(lay).length;
  const tiny = last.res.tiny;
  const frames = [S.box && 'text frame', S.box2 && 'logo frame'].filter(Boolean);
  $('status').innerHTML = `<span><b>${n}</b> headline${n === 1 ? '' : 's'} in shapes</span><span>${frames.length ? frames.join(' + ').replace(/^./, c => c.toUpperCase()) : 'No frames'}</span>` +
    (scaled ? `<span>${scaled} scaled to fit</span>` : '') +
    (issues ? `<span class="warn" title="Outlined in orange. Select it for details.">⚠ ${issues} text issue${issues > 1 ? 's' : ''}</span>` : '') +
    (brand ? `<span class="warn" title="Headline blue should match the logo: MH Blue with Mercy Health, BS Blue with BSMH and Bon Secours.">⚠ Headline color vs logo</span>` : '') +
    (tiny ? `<span class="warn" title="Outlined in orange. Move or resize the frame so its edges land on pattern lines.">⚠ ${tiny} tiny shape${tiny > 1 ? 's' : ''}</span>` : '');
}

$('btnAddShapeText').onclick = () => { textMode = textMode === 'shape' ? null : 'shape'; textSel = null; render(); };
$('btnDrawBox').onclick = () => { textMode = textMode === 'box' ? null : 'box'; textSel = null; render(); };
$('btnDrawLogo').onclick = () => { textMode = textMode === 'box2' ? null : 'box2'; textSel = null; render(); };
$('txtBrandWarn').onclick = e => { if (e.target.closest('[data-fixbrand]')) fixBrandColors(); };
$('txtShapeText').oninput = e => textSel && setText(textSel.id, { text: e.target.value });
$('txtShapeHeadlines').onchange = e => { if (textSel && e.target.value !== '') { setText(textSel.id, { text: BRAND_HEADLINES[+e.target.value] }); e.target.value = ''; } };
$('txtShapeAlign').onclick = e => { const b = e.target.closest('button'); if (b && textSel) setText(textSel.id, { align: b.dataset.v }); };
$('txtShapeColor').onclick = e => { const b = e.target.closest('button'); if (b && textSel) setText(textSel.id, { color: b.dataset.v }); };
$('txtShapeSize').oninput = e => textSel && setText(textSel.id, { size: +e.target.value });
$('txtShapeSizeNum').onchange = e => textSel && setText(textSel.id, { size: clamp(Math.round(+e.target.value || defaultTextSize()), minShapeText(), maxTextSize()) });
$('txtRecolorSw').onclick = e => {
  const b = e.target.closest('button'); if (!b || !textSel) return;
  setState({ manual: { ...S.manual, [textSel.id]: b.dataset.v } });
  setTimeout(() => $('txtShapeText').focus(), 0);
};
$('btnTxtRemove').onclick = () => { if (!textSel) return; setState({ texts: S.texts.filter(t => t.shape !== textSel.id) }); textSel = null; render(); };
$('btnTxtDone').onclick = () => { textSel = null; render(); };
$('boxFill').onclick = e => { const b = e.target.closest('button'); if (b) setFrame({ fill: b.dataset.v }); };
$('boxOutline').onchange = e => setFrame({ outline: e.target.checked });
$('boxAlign').onclick = e => { const b = e.target.closest('button'); if (b) setFrame({ align: b.dataset.v }); };
$('boxSize').oninput = e => setFrame({ size: +e.target.value });
$('boxSizeNum').onchange = e => setFrame({ size: clamp(Math.round(+e.target.value || 40), 4, maxTextSize()) });
$('logoBrand').onclick = e => { const b = e.target.closest('button'); if (b) setLogo(b.dataset.v ? { brand: b.dataset.v } : null); };
$('logoLockup').onclick = e => { const b = e.target.closest('button'); if (b) setLogo({ lockup: b.dataset.v }); };
$('logoWidth').oninput = e => setLogo({ width: +e.target.value });
$('logoWidthNum').onchange = e => setLogo({ width: clamp(Math.round(+e.target.value || defaultLogoWidth()), 4, maxLogoWidth()) });
$('btnBoxDelete').onclick = () => { const w = curFrame(); if (!w) return; textSel = null; setState({ [w]: null }); flash((w === 'box' ? 'Text' : 'Logo') + ' frame deleted. Undo brings it back.'); };
$('btnBoxDone').onclick = () => { textSel = null; render(); };
TX.ready.then(() => render());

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
  const style = { gray: 'gray300', primary: 'primary-' + COL.FAMILIES[S.fam].name, mono: 'mono-' + COL.FAMILIES[S.acc].name, harmony: 'harmony', mix: 'palette-' + COL.PALETTES[S.pal].name }[S.cs];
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
  $('bgOpts').hidden = EXP.fmt === 'pdf';
  $('expClear').checked = !!EXP.clear;
  const mm = v => (v / PT * 25.4).toFixed(1);
  $('fmtHint').textContent = {
    png: `Image for screens, ${S.W * EXP.scale} × ${S.H * EXP.scale} px.`,
    svg: 'Vector file for the web or to edit in Illustrator or Figma. Screen (RGB) colors.',
    pdf: `Vector PDF for print at ${fmtIn(S.W)} × ${fmtIn(S.H)} in (${mm(S.W)} × ${mm(S.H)} mm), using the brand CMYK values from the guidelines. For PNG or SVG, switch to Digital at the top of the panel.`,
  }[EXP.fmt] + (S.unit === 'px' ? ' For a print PDF, choose Print on the Format tab.' : '') +
    (EXP.fmt === 'pdf' && last.photos && last.photos.length ? ' Photos are included in RGB with an sRGB profile; the printer converts them to CMYK.' : '');
  const nWarn = last.photos ? last.photos.filter(x => PH.checks(x.p, x.pl, S.unit).some(c => c.kind !== 'nofocus')).length : 0;
  const tl = last.text || { shapes: [], box: null };
  const tWarn = tl.shapes.filter(s => s.seg && (!s.okBg || !s.fit)).length + (tl.box && tl.box.fit && tl.box.fit.scaled === 'overflow' ? 1 : 0);
  const msgs = [];
  if (nWarn) msgs.push(`${nWarn} photo${nWarn > 1 ? 's need' : ' needs'} a look (Photo tab)`);
  if (tWarn) msgs.push(`${tWarn} text${tWarn > 1 ? 's don\u2019t' : ' doesn\u2019t'} fit or ${tWarn > 1 ? 'sit' : 'sits'} on a color that can\u2019t hold text (Text tab) and won\u2019t be exported`);
  $('exportWarn').hidden = !msgs.length;
  $('exportWarn').textContent = msgs.length ? '⚠ ' + msgs.join('; ') + '.' : '';
  $('exportName').textContent = exportName(EXP.fmt);
}
document.querySelectorAll('#fmtList button').forEach(b => { b.onclick = () => { EXP.fmt = b.dataset.fmt; saveExp(); syncExport(); }; });
document.querySelectorAll('#scaleList button').forEach(b => { b.onclick = () => { EXP.scale = +b.dataset.scale; saveExp(); syncExport(); }; });
$('expClear').onchange = e => { EXP.clear = e.target.checked; saveExp(); syncExport(); render(); };
async function exportBlob(fmt = EXP.fmt) {
  const shapes = exportShapes(), bg = COL.backgroundOf(S.cs);
  const title = `BSMH pattern ${String(S.n).padStart(2, '0')}`;
  await TX.ready;
  const extras = textItems(textLayout(last.res, ensureColors(last.res), photoOwners(photoPlacements(last.res))), last.res);
  const radius = canvasRadius(), clear = !!EXP.clear && fmt !== 'pdf';
  if (fmt === 'svg') return new Blob([toSVG({ W: S.W, H: S.H, bg, radius, clear, shapes, extras, photos: await exportPhotos(2), title })], { type: 'image/svg+xml' });
  if (fmt === 'png') return toPNG(toSVG({ W: S.W, H: S.H, bg, radius, clear, shapes, extras, title }), S.W, S.H, EXP.scale, await exportPhotos(EXP.scale));
  return toPDF({ W: S.W, H: S.H, bg, radius, shapes, extras, photos: await exportPhotos(300 / PT), ppi: PT, title });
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
// Clicking a photo, a text or logo frame, or a headline's shape on a tab
// that doesn't edit it jumps to the tab that does, with that item selected.
function hitItem(target, p) {
  const pid = target && target.getAttribute && target.getAttribute('data-photo');
  if (pid) return { kind: 'photo', id: pid };
  for (const which of ['box', 'box2']) {
    const b = S[which];
    if (b && p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + b.h) return { kind: 'box', which };
  }
  const sid = target && target.getAttribute && target.getAttribute('data-sid');
  if (sid && S.texts.some(t => t.shape === sid)) return { kind: 'shape', id: sid };
  return null;
}
function jumpTo(hit) {
  if (hit.kind === 'photo') { selectTab(2); selectPhoto(hit.id); return; }
  selectTab(3);
  textSel = hit.kind === 'box' ? { kind: 'box', which: hit.which } : { kind: 'shape', id: hit.id };
  render();
  if (hit.kind === 'shape') setTimeout(() => { const ta = $('txtShapeText'); if (ta && !$('txtShapeGroup').hidden && !$('txtShapeEdit').hidden) ta.focus(); }, 0);
}

let drag = null;
stage.addEventListener('pointerdown', e => {
  if (activeTab !== 0) {
    // outside the Pattern tab the pattern stays put; on the Color tab a click picks shapes
    if (activeTab === 2) { photoPointerDown(e); return; }
    if (activeTab === 3) { textPointerDown(e); return; }
    if (activeTab === 4) { const hit = hitItem(e.target, zonePoint(e)); if (hit) jumpTo(hit); return; }
    if (activeTab === 1) {
      // photos and frames aren't colored here: jump to them (headline shapes stay colorable)
      const hit = hitItem(e.target, zonePoint(e));
      if (hit && hit.kind !== 'shape') { jumpTo(hit); return; }
    }
    if (activeTab === 1 && S.cs !== 'gray') {
      const sid = e.target.getAttribute && e.target.getAttribute('data-sid');
      if (!sid) colorSel = [];
      else if (e.shiftKey) colorSel = colorSel.includes(sid) ? colorSel.filter(x => x !== sid) : [...colorSel, sid];
      else colorSel = colorSel.length === 1 && colorSel[0] === sid ? [] : [sid];
      render();
    }
    return;
  }
  stage.setPointerCapture(e.pointerId); stage.classList.add('dragging'); stage.focus();
  drag = { x: e.clientX, y: e.clientY, st: { ...S, sx: 1, sy: 1 }, moved: false, target: e.target, p: zonePoint(e), lines: linesAround(S, 0.6) };
});
stage.addEventListener('pointermove', e => {
  if (!drag) {
    if (pick || (activeTab === 1 && S.cs !== 'gray') || activeTab === 2 || (activeTab === 3 && (!textMode || textMode === 'shape'))) drawHover(e.target.getAttribute && e.target.getAttribute('data-sid'));
    return;
  }
  if (drag.pframe) { photoFrameMove(e); return; }
  if (drag.photo) { photoPointerMove(e); return; }
  if (drag.text) { textPointerMove(e); return; }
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
  if (d.pframe) { photoFrameUp(d); return; }
  if (d.photo) { if (d.moved) { PH.saveMeta(S.photos); commit(); } render(); return; }
  if (d.text) { textPointerUp(d); return; }
  if (!d.moved && pick) {
    const sid = d.target && d.target.getAttribute && d.target.getAttribute('data-sid');
    if (sid) togglePick(sid);
  } else if (!d.moved) {
    const hit = hitItem(d.target, d.p);   // a click (no drag) on a photo or text: go edit it
    if (hit) { jumpTo(hit); return; }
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
  const handle = e.target.getAttribute && e.target.getAttribute('data-handle');
  const p = zonePoint(e);
  if (photoMode === 'frame') {
    boxSnap = snapTargets(redrawFrame || 'pending');
    const start = [snapVal(p[0], boxSnap.xs, e.altKey ? 0 : boxThr()), snapVal(p[1], boxSnap.ys, e.altKey ? 0 : boxThr())];
    drag = { pframe: redrawFrame || 'new', mode: 'draw', start, rect: [...start, ...start], moved: false, prev: redrawFrame ? photoById(redrawFrame).frame : null };
    stage.setPointerCapture(e.pointerId);
    return;
  }
  if (handle && e.target.getAttribute('data-pframe')) {
    const id = e.target.getAttribute('data-pframe'), f = photoById(id).frame;
    boxSnap = snapTargets(id);
    drag = { pframe: id, mode: handle, p0: p, rect: rectOf(f), prev: f, moved: false };
    stage.setPointerCapture(e.pointerId); stage.classList.add('dragging');
    return;
  }
  if (photoMode === 'focus') {
    if (pid === activePhoto) { const [x, y] = zonePoint(e); setFocusAt(activePhoto, x, y); }
    else flash('Click inside the selected photo to set its focus point.');
    return;
  }
  if (photoMode === 'shapes' || photoMode === 'add') { if (sid) { togglePhotoShape(sid); render(); } return; }
  if (pid && !e.shiftKey) {
    // select the photo and start moving it
    if (activePhoto !== pid) { activePhoto = pid; photoSel = []; }
    const x = last.photos.find(q => q.p.id === pid);
    stage.setPointerCapture(e.pointerId); stage.classList.add('dragging');
    drag = { photo: pid, x: e.clientX, y: e.clientY, X: x.pl.X, Y: x.pl.Y, moved: false };
    render();
    return;
  }
  const hit = hitItem(e.target, zonePoint(e));
  if (hit && hit.kind !== 'photo') { jumpTo(hit); return; }
  photoSel = []; activePhoto = null;   // empty shapes take a photo only after 'Add photo'
  render();
}
function photoFrameMove(e) {
  const p = zonePoint(e);
  if (!drag.moved && drag.mode !== 'draw' && Math.hypot(p[0] - drag.p0[0], p[1] - drag.p0[1]) * viewFit.v < 3) return;
  drag.moved = true;
  const r = rectFromDrag(drag, p, e.altKey), f = { x: r[0], y: r[1], w: r[2] - r[0], h: r[3] - r[1] };
  if (drag.pframe === 'new') { pendingFrame = f; render(); }
  else updatePhoto(drag.pframe, { frame: f }, { hash: false, record: false });
}
function photoFrameUp(d) {
  const id = d.pframe, f = id === 'new' ? pendingFrame : photoById(id) && photoById(id).frame;
  const small = !f || f.w < minBoxSide() || f.h < minBoxSide();
  if (d.mode === 'draw') {
    redrawFrame = null;
    if (small || overlapsFrame(f, id === 'new' ? 'pending' : id)) {
      if (id === 'new') pendingFrame = null; else updatePhoto(id, { frame: d.prev }, { record: false });
      photoMode = null;
      flash(small ? 'Drag to draw a bigger frame.' : 'Frames can’t overlap each other.');
      render(); return;
    }
    if (id === 'new') { photoMode = 'frameImage'; render(); flash('Frame drawn. Now choose an image for it.'); return; }
    photoMode = null;
  } else if (!d.moved) { render(); return; }
  else if (overlapsFrame(f, id)) { updatePhoto(id, { frame: d.prev }, { record: false }); flash('Frames can’t overlap each other.'); render(); return; }
  else if (small) updatePhoto(id, { frame: { ...f, w: Math.max(f.w, minBoxSide()), h: Math.max(f.h, minBoxSide()) } }, { record: false });
  PH.saveMeta(S.photos); commit(); render();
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
    [kb(ALT, '1') + '–' + kb('6'), 'Switch tabs (Format, Pattern, Color, Photo, Text, Export)'],
    [kb('?'), 'Show these shortcuts'],
    [kb('Esc'), 'Close dialogs / leave Fit to shapes / clear selection'],
  ]],
  ['Color tab', [
    [kb('1') + '–' + kb('5'), 'Choose the color style', 'styles'],
    [kb('R'), 'Randomize colors'],
    ['Click / ' + kb(SHIFT) + ' + click', 'Select a shape / add to the selection'],
    [kb('1') + kb('2') + kb('3'), 'With shapes selected: set their tint to 100, 200 or 300'],
    [kb('⌫'), 'Selected shapes back to auto color'],
  ]],
  ['Photo tab', [
    [kb('P'), 'Add a photo to shapes'],
    [kb('B'), 'Draw a photo frame'],
    ['Click', 'Select a photo'],
    ['Drag', 'Move the image inside its shapes or frame'],
    ['Scroll', 'Zoom the photo under the pointer'],
    ['Grip / handles', 'Move / resize a photo frame'],
    [kb('Alt') + ' + drag', 'Place a frame without snapping'],
    [kb('F'), 'Add a focus point (up to 3)'],
    [kb('⌫'), 'Delete the selected photo'],
  ]],
  ['Text tab', [
    [kb('H'), 'Add text to a shape'],
    ['Click', 'Edit a headline, or select a frame'],
    [kb('B') + ' / ' + kb('L'), 'Draw the text / logo frame'],
    ['Drag frame / handles', 'Move / resize a frame'],
    [kb('Alt') + ' + drag', 'Place a frame without snapping'],
    [kb('⌫'), 'Delete the selected frame'],
  ]],
  ['Pattern tab', [
    [kb('1') + '–' + kb('9') + ', ' + kb('0'), 'Choose pattern 01–10'],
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
function renderKeys() {
  // the style keys run to 5 only while Palette mix is shown
  for (const [, rows] of SHORTCUTS) for (const r of rows) if (r[2] === 'styles') r[0] = kb('1') + '–' + kb(advShown('paletteMix') ? '5' : '4');
  $('keysBody').innerHTML = `<div class="col">${[0, 4, 5].map(i => keySection(SHORTCUTS[i])).join('')}</div><div class="col">${[1, 2, 3, 6].map(i => keySection(SHORTCUTS[i])).join('')}</div>`;
}
renderKeys();
const keysDialog = $('keysDialog');
const DTABS = ['about', 'keys', 'settings'];
function dialogTab(name) {
  for (const t of DTABS) { $('dtab-' + t).setAttribute('aria-selected', t === name); $('dpane-' + t).hidden = t !== name; }
}
DTABS.forEach(t => { $('dtab-' + t).onclick = () => dialogTab(t); });
function syncSettings() {
  $('advToggle').checked = !!UI.advanced;
  $('advList').innerHTML = Object.values(ADVANCED).map(f => `<li>${f.name} <span>(${f.where})</span></li>`).join('');
}
$('advToggle').onchange = e => { UI.advanced = e.target.checked; saveUI(); syncSettings(); renderKeys(); render(); };
$('aboutVersion').textContent = 'Version ' + VERSION + '.';
const openKeys = (tab = 'about') => { dialogTab(tab); syncSettings(); renderKeys(); if (!keysDialog.open) keysDialog.showModal(); };
$('btnKeys').onclick = () => openKeys('about');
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
  if (e.altKey && !mod && /^Digit[1-6]$/.test(e.code)) { e.preventDefault(); selectTab(TAB_ORDER[+e.code.slice(5) - 1]); return; }
  if (e.key === 'Escape') {
    if (pick) exitPick();
    if (colorSel.length) { colorSel = []; render(); }
    if (activeTab === 2) { if (photoMode) cancelPhotoMode(); else { photoSel = []; activePhoto = null; } render(); }
    if (activeTab === 3) { if (textMode) textMode = null; else textSel = null; if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); render(); }
    return;
  }
  if (typing || mod || keysDialog.open) return;
  if ((e.key === '?' || (e.key === '/' && e.shiftKey))) { e.preventDefault(); openKeys('keys'); return; }
  if (activeTab === 1) {
    const k = e.key.toLowerCase();
    if (k === 'r' && !e.altKey) { e.preventDefault(); randomizeColors(); return; }
    if (/^[1-5]$/.test(e.key) && !colorSel.length && (e.key !== '5' || advShown('paletteMix'))) { e.preventDefault(); setStyle(Object.keys(COL.STYLES)[+e.key - 1]); return; }
    if (/^[1-3]$/.test(e.key) && colorSel.length && S.cs !== 'gray') {
      // set the tint of the selected shapes, keeping each one's colour
      e.preventDefault();
      const manual = { ...S.manual };
      for (const id of colorSel) { const c = effColor(id); if (c) manual[id] = c[0] + e.key; }
      if ((S.cs === 'harmony' || S.cs === 'mix') && e.key === '1') for (const id of colorSel) if (manual[id] === 'N1') manual[id] = 'N2';
      setState({ manual });
      return;
    }
    if ((e.key === 'Backspace' || e.key === 'Delete') && colorSel.length) { e.preventDefault(); autoSelected(); return; }
    return;
  }
  if (activeTab === 3) {
    if ((e.key === 'Backspace' || e.key === 'Delete') && textSel && textSel.kind === 'box') { e.preventDefault(); $('btnBoxDelete').click(); return; }
    if (e.key.toLowerCase() === 'h' && !e.altKey) { e.preventDefault(); $('btnAddShapeText').click(); return; }
    if (e.key.toLowerCase() === 'b' && !e.altKey) { e.preventDefault(); $('btnDrawBox').click(); return; }
    if (e.key.toLowerCase() === 'l' && !e.altKey) { e.preventDefault(); $('btnDrawLogo').click(); return; }
    return;
  }
  if (activeTab === 2) {
    if ((e.key === 'Backspace' || e.key === 'Delete') && activePhoto) { e.preventDefault(); deletePhoto(activePhoto); return; }
    if (e.key.toLowerCase() === 'f' && activePhoto && !e.altKey) { e.preventDefault(); $('btnFocus').click(); return; }
    if (e.key.toLowerCase() === 'p' && !e.altKey) { e.preventDefault(); $('btnAddPhoto').click(); return; }
    if (e.key.toLowerCase() === 'b' && !e.altKey) { e.preventDefault(); $('btnDrawPhotoFrame').click(); return; }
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
  const digit = /^Digit([0-9])$/.exec(e.code);
  if (digit && !e.shiftKey) {
    const n = digit[1] === '0' ? 10 : +digit[1];
    const btn = document.querySelector(`#patternList button[data-n="${n}"]`);
    if (btn) { e.preventDefault(); btn.click(); }
    return;
  }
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
    q += `&cs=${S.cs}&fam=${S.fam}&acc=${S.acc}${S.cs === 'mix' ? '&pal=' + S.pal : ''}&seed=${S.seed}&col=${encMap(S.colors)}`;
    if (Object.keys(S.manual).length) q += `&man=${encMap(S.manual)}`;
  }
  if (S.rc) q += '&rc=1';
  if (S.texts.length) q += `&tx=${b64e(S.texts)}`;
  if (S.box) q += `&bx=${b64e(S.box)}`;
  if (S.box2) q += `&bx2=${b64e(S.box2)}`;
  history.replaceState(null, '', '#' + q);
}
function readHash() {
  const o = {};
  for (const part of location.hash.replace(/^#/, '').split('&')) {
    const [k, v] = part.split('=');
    if (!k || v === undefined) continue;
    if (NUM_KEYS.includes(k) && isFinite(+v)) o[k] = +v;
    else if (k === 'unit' && (v === 'in' || v === 'px')) o.unit = v;
    else if (k === 'cs' && ['gray', 'primary', 'mono', 'harmony', 'mix'].includes(v)) o.cs = v;
    else if (k === 'rc') o.rc = v !== '0';
    else if (k === 'pal' && COL.PALETTES[v]) o.pal = v;
    else if (k === 'fam' && /^[BMG]$/.test(v)) o.fam = v;
    else if (k === 'acc' && /^[YORVNAC]$/.test(v)) o.acc = v;
    else if (k === 'seed' && isFinite(+v)) o.seed = +v;
    else if (k === 'col') o.colors = decMap(v);
    else if (k === 'man') o.manual = decMap(v);
    else if (k === 'tx') { const t = b64d(v); if (Array.isArray(t)) o.texts = t; }
    else if (k === 'bx') { const b = b64d(v); if (b && isFinite(b.x)) o.box = { logo: null, ...b }; }
    else if (k === 'bx2') { const b = b64d(v); if (b && isFinite(b.x)) o.box2 = b; }
  }
  if (o.n && !PATTERNS[o.n - 1]) delete o.n;
  if ('gap' in o) o.gap = Math.round(o.gap);
  for (const k of ['sx', 'sy']) if (k in o) o[k] = clamp(o[k], 1 - MAX_STRETCH, 1 + MAX_STRETCH);
  return o;
}

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
// text and the box travel in the link as base64url JSON
function b64e(o) { const b = new TextEncoder().encode(JSON.stringify(o)); let s = ''; b.forEach(c => { s += String.fromCharCode(c); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function b64d(v) { try { const s = atob(v.replace(/-/g, '+').replace(/_/g, '/')); return JSON.parse(new TextDecoder().decode(Uint8Array.from(s, c => c.charCodeAt(0)))); } catch { return null; } }

// Small scripting hook (handy for testing and for agents).
window.PatternStudio = {
  version: VERSION,
  get: () => ({ ...S }),
  set: patch => setState(patch),
  svg: () => toSVG({ W: S.W, H: S.H, bg: COL.backgroundOf(S.cs), radius: canvasRadius(), shapes: exportShapes() }),
  pdf: ppi => toPDF({ W: S.W, H: S.H, bg: COL.backgroundOf(S.cs), radius: canvasRadius(), shapes: exportShapes(), ppi: ppi || (S.unit === 'in' ? PT : CONVERT_PPI) }),
  setUnit,
  randomizeColors, setStyle, selectTab, colorConflicts: () => { const c = colorConflicts(); return { tint: c.tint, tintSoft: c.tintSoft, same: c.same, repeat: c.repeat, soft: [...c.soft], strong: [...c.strong] }; },
  info: () => { const r = last.res; return { shapes: r.segments.length, tiny: r.tiny, removed: r.removed, maxGap: r.maxGap, gapTooBig: r.gapTooBig, edges: edgeState() }; },
  alignEdges: () => alignBest(), alignEdge, undo, redo, history: () => ({ steps: hist.list.length, at: hist.i }), fitHeight: () => fitNearest('y'), fitWidth: () => fitNearest('x'),
  stretchToEdges, rotations: () => allowedRotations(pattern()),
  pickShapes: ids => { pick = { mode: 'fit', ids: ids.slice(0, 2) }; render(); }, fitShapes, centerOnShape,
  shapesInFrame: () => last.res.shapes.map(s => s.id),
  stretchPlan: () => stretchPlan(),
  segmentsInFrame: () => [...new Set(last.res.segments.map(s => s.shapeId))],
  exportBlob,
  addPhoto: async (blob, shapes, name = 'photo.jpg') => addPhotoFile(new File([blob], name, { type: blob.type || 'image/jpeg' }), shapes),
  photos: () => (last.photos || []).map(({ p, pl }) => ({ ...p, X: pl.X, Y: pl.Y, w: pl.w, h: pl.h, B: pl.B, checks: PH.checks(p, pl, S.unit) })),
  setFocus: (id, ...pts) => { const p = photoById(id); const a = PH.frame({ ...p, focus: pts }, photoSegs(last.res)); updatePhoto(id, { focus: pts, ...(a || {}) }); },
  setPhotoZoom: (id, z) => setPhotoZoom(id, z),
  setText: (shape, patch) => setText(shape, patch),
  setBox: b => setState({ box: b ? { ...(S.box || newFrame('box', [b.x, b.y, b.x + b.w, b.y + b.h])), ...b } : null }),
  setBox2: b => setState({ box2: b ? { ...(S.box2 || newFrame('box2', [b.x, b.y, b.x + b.w, b.y + b.h])), ...b } : null }),
  brandCheck: () => ({ brands: logoBrands(), expected: expectedBlue(), mismatches: brandMismatches(last.text || { shapes: [], box: null }) }),
  textInfo: () => { const l = last.text || { shapes: [], box: null }; return { shapes: l.shapes.map(s => ({ shape: s.t.shape, ok: s.okBg, S: s.fit && s.fit.S, lines: s.fit && s.fit.st.lines.map(x => x.s) })), box: l.box && l.box.fit && { S: l.box.fit.S, scaled: l.box.fit.scaled, logo: l.box.fit.logo }, box2: l.box2 && l.box2.logo }; },
  canHoldText: id => { const sg = shapeSeg(last.res, id); return !!sg && canHoldText(sg); },
  textReady: () => TX.ready.then(() => true),
  deletePhoto, adjacency: id => [...(colorAdj(last.res).get(id) || [])],
};

buildPatternList();
S.gap = clamp(Math.round(S.gap), 1, 1000);
syncControls();
if (!HAD_HASH) autoFit();
// Section descriptions live in small "?" pop-ups beside each heading, so the
// panel stays clean. Hints marked data-help move (live, so their text still
// updates) into the pop-up of their section's heading, or the heading named.
function initHelp() {
  const groups = new Map();
  document.querySelectorAll('[data-help]').forEach(el => {
    const head = el.dataset.help ? $(el.dataset.help) : el.closest('section').querySelector('h2');
    if (!groups.has(head)) groups.set(head, []);
    groups.get(head).push(el);
  });
  let open = null;
  const close = () => { if (!open) return; open.pop.hidden = true; open.btn.setAttribute('aria-expanded', 'false'); open = null; };
  let n = 0;
  for (const [head, els] of groups) {
    const id = 'help' + (++n);
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'help-btn'; btn.textContent = '?';
    btn.setAttribute('aria-label', 'About ' + head.textContent.trim().toLowerCase());
    btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', id);
    const pop = document.createElement('div');
    pop.className = 'help-pop'; pop.id = id; pop.hidden = true; pop.setAttribute('role', 'note');
    els.forEach(el => pop.appendChild(el));
    head.classList.add('has-help');
    head.appendChild(btn);
    head.insertAdjacentElement('afterend', pop);
    btn.onclick = e => {
      e.stopPropagation();
      const was = open && open.btn === btn;
      close();
      if (!was) { pop.style.setProperty('--arrow', (btn.offsetLeft + btn.offsetWidth / 2 - 5 - pop.offsetLeft) + 'px'); pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); open = { btn, pop }; }
    };
  }
  document.addEventListener('pointerdown', e => { if (open && !open.pop.contains(e.target) && e.target !== open.btn) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && open) { close(); e.stopPropagation(); } }, true);
  document.querySelectorAll('[role=tab]').forEach(t => t.addEventListener('click', close));
}
initHelp();
render();
commit();
