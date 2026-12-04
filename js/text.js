// Text: the brand's four type styles, measured and drawn as outlines from the
// BSMH Sans font data (js/fontdata.js), so the editor and every export match
// exactly and nobody needs the fonts installed.
//
// Sizes are in points. Zone units are points in Print and pixels in Digital,
// where 1 pt = 1 px.

import { inPoly, centroid } from './photos.js';

// ---------------- styles (guidelines §3.3, text hierarchy) ----------------
// Leading and tracking sit in the middle of each allowed range.
export const STYLES = {
  label:    { name: 'Label',    font: 'label',    caps: true, leading: 1.0,  track: 40 },
  headline: { name: 'Headline', font: 'headline', leading: 0.9,  track: -5 },
  lead:     { name: 'Lead',     font: 'lead',     leading: 1.05, track: -5 },
  body:     { name: 'Body',     font: 'body',     leading: 1.4,  track: 5 },
};
export const ORDER = ['label', 'headline', 'lead', 'body'];
// Sizes relative to the headline (measured from the guidelines' example), and
// the space between styles: last baseline to next cap height, × headline size.
export const RATIO = { label: 0.22, headline: 1, lead: 0.4, body: 0.2 };
const SPACE_AFTER = { label: 0.32, headline: 0.34, lead: 0.28 };

// ---------------- text colours (guidelines §3.4) ----------------
export const TEXT_COLORS = {
  W:   { name: 'White',    hex: '#FFFFFF', cmyk: [0, 0, 0, 0] },
  K:   { name: 'Black',    hex: '#000000', cmyk: [20, 20, 30, 100] },
  B1:  { name: 'BS Blue',  hex: '#0033A0', cmyk: [100, 75, 0, 0] },
  M1:  { name: 'MH Blue',  hex: '#005EB8', cmyk: [99, 50, 0, 0] },
  G1:  { name: 'Green',    hex: '#009A44', cmyk: [93, 0, 100, 0] },
  CY:  { name: 'Cyan',     hex: '#009CDE', cmyk: [85, 21, 0, 0] },
  GY1: { name: 'Gray 100', hex: '#707372', cmyk: [30, 20, 19, 58] },
};
// Which colours each style may use on a white background. On a 100-tint
// background all text is white (accessibility page: only white on colour).
const ON_WHITE = { label: ['K', 'G1', 'CY'], headline: ['B1', 'M1'], lead: ['K', 'CY'], body: ['K', 'GY1'] };
export const textColorsFor = (style, onWhite) => (onWhite ? ON_WHITE[style] : ['W']);

// ---------------- font data ----------------
let F = null;
export const ready = import('./fontdata.js').then(m => { F = prepare(m.FONTS); });
export const isReady = () => !!F;

function prepare(fonts) {
  const out = {};
  for (const [key, f] of Object.entries(fonts)) {
    const glyphs = {};
    for (const [ch, [adv, d]] of Object.entries(f.glyphs)) glyphs[ch] = { adv, cmds: parsePath(d) };
    out[key] = { ...f, glyphs };
  }
  return out;
}
// Absolute M/L/H/V/Q/C/Z only (what fontTools' SVG pen writes).
function parsePath(d) {
  const tok = d.match(/[MLHVQCZ]|-?\d*\.?\d+/gi) || [];
  const cmds = []; let i = 0, cmd = null, x = 0, y = 0;
  while (i < tok.length) {
    if (/[A-Za-z]/.test(tok[i])) cmd = tok[i++];
    const n = () => +tok[i++];
    if (cmd === 'M') { x = n(); y = n(); cmds.push(['M', x, y]); cmd = 'L'; }
    else if (cmd === 'L') { x = n(); y = n(); cmds.push(['L', x, y]); }
    else if (cmd === 'H') { x = n(); cmds.push(['L', x, y]); }
    else if (cmd === 'V') { y = n(); cmds.push(['L', x, y]); }
    else if (cmd === 'Q') { const a = n(), b = n(); x = n(); y = n(); cmds.push(['Q', a, b, x, y]); }
    else if (cmd === 'C') { const a = n(), b = n(), c = n(), e = n(); x = n(); y = n(); cmds.push(['C', a, b, c, e, x, y]); }
    else if (cmd === 'Z' || cmd === 'z') { cmds.push(['Z']); cmd = null; }
    else i++;
  }
  return cmds;
}

const glyph = (f, ch) => f.glyphs[ch] || f.glyphs['?'];
const prepText = (style, text) => (STYLES[style].caps ? text.toUpperCase() : text);

// Width of a run of text at `size`, with kerning and tracking (tracking only
// between letters, so alignment isn't thrown off by trailing space).
// Everything scales with size, so widths are measured once at size 1.
const unitW = new Map();
export function measure(style, size, str) {
  const key = style + '\u0000' + str;
  let w = unitW.get(key);
  if (w === undefined) {
    const f = F[STYLES[style].font], k = 1 / f.upm, tr = STYLES[style].track / 1000;
    w = 0;
    for (let i = 0; i < str.length; i++) {
      w += glyph(f, str[i]).adv * k;
      if (i < str.length - 1) w += (f.kern[str[i] + str[i + 1]] || 0) * k + tr;
    }
    if (unitW.size > 5000) unitW.clear();
    unitW.set(key, w);
  }
  return w * size;
}

// Greedy word wrap. Keeps typed line breaks. `overflow` when a single word is
// wider than the line.
export function wrap(style, size, text, maxW) {
  const lines = []; let overflow = false;
  for (const para of prepText(style, text).split('\n')) {
    const words = para.split(/ +/).filter(Boolean);
    if (!words.length) { lines.push({ s: '', w: 0 }); continue; }
    let cur = '';
    for (const w of words) {
      const t = cur ? cur + ' ' + w : w;
      if (!cur || measure(style, size, t) <= maxW + 1e-6) cur = t;
      else { lines.push({ s: cur, w: measure(style, size, cur) }); cur = w; }
      if (measure(style, size, w) > maxW + 1e-6) overflow = true;
    }
    lines.push({ s: cur, w: measure(style, size, cur) });
  }
  return { lines, overflow };
}

// Vertical metrics in units of size: cap height, line height.
const capOf = style => F[STYLES[style].font].cap / F[STYLES[style].font].upm;

// Stack blocks [{ style, text, color }] at headline size S, wrapped to maxW.
// Returns lines with x (from the block's left) and baseline y (from the top of
// the first capital), plus the block's width and height (cap top to last
// baseline, the optical box used for centring).
export function stack(blocks, S, maxW, align) {
  const out = []; let y = 0, width = 0, overflow = false, prev = null;
  for (const b of blocks) {
    const size = S * RATIO[b.style], st = STYLES[b.style];
    const { lines, overflow: o } = wrap(b.style, size, b.text, maxW);
    overflow = overflow || o;
    if (prev) y += SPACE_AFTER[prev] * S;
    const cap = capOf(b.style) * size;
    lines.forEach((ln, i) => {
      const base = y + cap + i * size * st.leading;
      out.push({ ...ln, style: b.style, size, color: b.color, base });
      width = Math.max(width, ln.w);
    });
    y = out[out.length - 1].base;
    prev = b.style;
  }
  for (const ln of out) ln.x = align === 'center' ? (width - ln.w) / 2 : 0;
  return { lines: out, width, height: y, overflow };
}

// Outline path for one line of text with its baseline at (x, y).
function linePath(style, size, str, x, y, fmt) {
  const f = F[STYLES[style].font], k = size / f.upm, tr = STYLES[style].track / 1000 * size;
  let d = '', cx = x;
  for (let i = 0; i < str.length; i++) {
    const g = glyph(f, str[i]);
    const X = v => fmt(cx + v * k), Y = v => fmt(y - v * k);
    for (const c of g.cmds) {
      if (c[0] === 'M' || c[0] === 'L') d += `${c[0]}${X(c[1])} ${Y(c[2])}`;
      else if (c[0] === 'Q') d += `Q${X(c[1])} ${Y(c[2])} ${X(c[3])} ${Y(c[4])}`;
      else if (c[0] === 'C') d += `C${X(c[1])} ${Y(c[2])} ${X(c[3])} ${Y(c[4])} ${X(c[5])} ${Y(c[6])}`;
      else d += 'Z';
    }
    cx += g.adv * k + (i < str.length - 1 ? (f.kern[str[i] + str[i + 1]] || 0) * k + tr : 0);
  }
  return d;
}
// Paths grouped by colour: [{ color, d }], for a stack placed with its top-left at (x0, y0).
export function stackPaths(st, x0, y0) {
  const fmt = v => +v.toFixed(2);
  const by = new Map();
  for (const ln of st.lines) {
    if (!ln.s) continue;
    by.set(ln.color, (by.get(ln.color) || '') + linePath(ln.style, ln.size, ln.s, x0 + ln.x, y0 + ln.base, fmt));
  }
  return [...by].map(([color, d]) => ({ color, d }));
}

// ---------------- fitting ----------------
// Largest headline size ≤ want for which `fits(S)` holds (binary search).
function largest(want, min, fits) {
  if (fits(want)) return want;
  let lo = min, hi = want;
  if (!fits(lo)) return null;
  for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (fits(m)) lo = m; else hi = m; }
  return lo;
}

// Text box: blocks stacked inside a rectangle with padding that scales with
// the text. align: 'tl' top left, 'ml' middle left, 'cc' centred.
export const boxPad = S => S * 0.5;
export function fitBox(blocks, want, rect, align, min = 1, logo = null) {
  // logo: { w, h } wanted size. Top left: the logo sits at the bottom left of
  // the frame. Middle left / centred: it sits under the text with a little
  // extra room, left aligned or centred.
  const [x0, y0, x1, y1] = rect;
  const al = align === 'cc' ? 'center' : 'left';
  const geo = S => {
    const p = boxPad(S), iw = x1 - x0 - 2 * p, ih = y1 - y0 - 2 * p;
    let lw = 0, lh = 0, lg = 0;
    if (logo) {
      lw = Math.max(0, Math.min(logo.w, iw, ih * logo.w / logo.h));
      lh = lw * logo.h / logo.w;
      if (blocks.length) lg = (align === 'tl' ? 0.5 : 0.6) * S;
    }
    return { p, iw, ih, lw, lh, lg };
  };
  const lay = S => stack(blocks, S, geo(S).iw, al);
  const fits = S => {
    if (!blocks.length) return true;
    const g = geo(S), st = lay(S);
    return !st.overflow && st.width <= g.iw + 1e-6 && st.height + (logo ? g.lg + g.lh : 0) <= g.ih;
  };
  let S = largest(want, min, fits);
  const scaled = S === null ? 'overflow' : S < want - 1e-6;
  if (S === null) S = min;
  const g = geo(S), st = blocks.length ? lay(S) : { lines: [], width: 0, height: 0, overflow: false };
  const total = st.height + (logo ? g.lg + g.lh : 0);
  const x = align === 'cc' ? x0 + g.p + (g.iw - st.width) / 2 : x0 + g.p;
  const y = align === 'tl' ? y0 + g.p : y0 + (y1 - y0 - total) / 2;
  let lp = null;
  if (logo && g.lw > 0) {
    const lx = align === 'cc' ? x0 + g.p + (g.iw - g.lw) / 2 : x0 + g.p;
    const ly = align === 'tl' ? y1 - g.p - g.lh : y + st.height + g.lg;
    lp = { x: lx, y: ly, w: g.lw, h: g.lh };
  }
  return { S, scaled, stack: st, x, y, logo: lp };
}

// Headline in a pattern shape: the block is centred in the shape and may wrap
// onto more lines; it uses the largest size ≤ want that fits with padding.
const bboxOf = p => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of p) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; };
function segHitsRect([ax, ay], [bx, by], [x0, y0, x1, y1]) {
  // Liang–Barsky against the open rectangle
  let t0 = 0, t1 = 1; const dx = bx - ax, dy = by - ay;
  for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
    if (Math.abs(p) < 1e-12) { if (q <= 1e-9) return false; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return t1 - t0 > 1e-9;
}
function rectInPoly(r, poly) {
  const corners = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
  if (!corners.every(c => inPoly(c, poly))) return false;
  for (let i = 0; i < poly.length; i++) if (segHitsRect(poly[i], poly[(i + 1) % poly.length], r)) return false;
  return true;
}
export function fitShape(text, want, poly, align, min) {
  if (!text.trim()) return null;
  want = Math.max(want, min);
  const bb = bboxOf(poly), bw = bb[2] - bb[0], bh = bb[3] - bb[1];
  const pad = 0.08 * Math.min(bw, bh);
  const c = centroid(poly);
  // centres to try, nearest to the centroid first
  const centres = [c];
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) if (i || j) centres.push([c[0] + i * bw * 0.06, c[1] + j * bh * 0.06]);
  centres.sort((a, b) => Math.hypot(a[0] - c[0], a[1] - c[1]) - Math.hypot(b[0] - c[0], b[1] - c[1]));
  const blocks = [{ style: 'headline', text, color: null }];
  const al = align === 'center' ? 'center' : 'left';
  const words = text.trim().split(/\s+/).length;
  const tryAt = S => {
    const full = stack(blocks, S, 1e9, al).width;
    const minW = Math.max(...text.trim().split(/\s+/).map(w => measure('headline', S, w)));
    // try each line count, wrapping as evenly as possible
    for (let k = 1; k <= Math.min(words, 5); k++) {
      let lo = minW, hi = full;
      for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (stack(blocks, S, m, al).lines.length <= k) hi = m; else lo = m; }
      const st = stack(blocks, S, hi + 1e-6, al);
      for (const ce of centres) {
        const r = [ce[0] - st.width / 2 - pad, ce[1] - st.height / 2 - pad, ce[0] + st.width / 2 + pad, ce[1] + st.height / 2 + pad];
        if (r[0] < bb[0] || r[2] > bb[2] || r[1] < bb[1] || r[3] > bb[3]) continue;
        if (rectInPoly(r, poly)) return { st, x: ce[0] - st.width / 2, y: ce[1] - st.height / 2 };
      }
    }
    return null;
  };
  const S = largest(want, min, s => !!tryAt(s));
  if (S === null) return null;
  return { S, scaled: S < want - 1e-6, ...tryAt(S) };
}
