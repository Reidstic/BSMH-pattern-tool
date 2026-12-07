// Colour system for BSMH associate-brand patterns.
//
// Four ways to colour a pattern (guidelines §3.7):
//   gray     – white shapes on Gray 300
//   primary  – one primary colour's 100–300 tints on white
//   mono     – one accent colour's 100–300 tints on white
//   harmony  – all accent colours and tints on white (no Navy 100;
//              Red 100 only rarely and on small shapes)
//
// Tint rules for primary / mono / harmony:
//   • 100 tints sparingly; 200 and 300 in near-equal parts, 300 slightly favoured
//   • neighbouring shapes avoid the same tint level (last resort only)
//   • harmony: neighbours avoid the same colour; Yellow 300 and Orange 300
//     are favoured for large shapes

// Brand colours: hex for screen, CMYK for print (from the guidelines).
export const FAMILIES = {
  B: { name: 'BS Blue', group: 'primary', t: { 1: ['#0033A0', [100, 75, 0, 0]], 2: ['#93A9D7', [42, 27, 0, 0]], 3: ['#D9E1F1', [13, 7, 1, 0]] } },
  M: { name: 'MH Blue', group: 'primary', t: { 1: ['#005EB8', [99, 50, 0, 0]], 2: ['#91BAE0', [41, 17, 1, 0]], 3: ['#D9E7F4', [13, 4, 1, 0]] } },
  G: { name: 'Green', group: 'primary', t: { 1: ['#009A44', [93, 0, 100, 0]], 2: ['#91D3AE', [43, 0, 40, 0]], 3: ['#D9F0E3', [14, 0, 13, 0]] } },
  Y: { name: 'Yellow', group: 'accent', t: { 1: ['#F2A900', [0, 32, 100, 0]], 2: ['#F9DB93', [2, 12, 49, 0]], 3: ['#FDF2D9', [1, 3, 15, 0]] } },
  O: { name: 'Orange', group: 'accent', t: { 1: ['#EB7722', [0, 62, 95, 0]], 2: ['#F7C5A1', [2, 25, 36, 0]], 3: ['#FCEBDE', [1, 7, 11, 0]] } },
  R: { name: 'Red', group: 'accent', t: { 1: ['#D22630', [0, 96, 93, 2]], 2: ['#ECA3A7', [4, 43, 22, 0]], 3: ['#F8DFE0', [1, 14, 6, 0]] } },
  V: { name: 'Violet', group: 'accent', t: { 1: ['#9B3259', [11, 94, 25, 34]], 2: ['#D5A8B9', [15, 37, 14, 0]], 3: ['#F0E0E6', [4, 12, 3, 0]] } },
  N: { name: 'Navy', group: 'accent', t: { 1: ['#004976', [100, 75, 9, 47]], 2: ['#93B2C5', [43, 20, 15, 0]], 3: ['#D9E4EB', [13, 5, 4, 0]] } },
  A: { name: 'Aqua', group: 'accent', t: { 1: ['#00B2A9', [81, 0, 39, 0]], 2: ['#93DEDB', [39, 0, 17, 0]], 3: ['#D9F4F2', [13, 0, 5, 0]] } },
  C: { name: 'Chartreuse', group: 'accent', t: { 1: ['#84BD00', [54, 0, 100, 0]], 2: ['#CBE393', [23, 0, 54, 0]], 3: ['#EDF5D9', [7, 0, 17, 0]] } },
};
export const WHITE = { hex: '#FFFFFF', cmyk: [0, 0, 0, 0] };
export const GRAY300 = { hex: '#EAEAEA', cmyk: [7, 5, 5, 0] };
export const PRIMARY_KEYS = ['B', 'M', 'G'];
export const ACCENT_KEYS = ['Y', 'O', 'R', 'V', 'N', 'A', 'C'];

export const STYLES = {
  gray: { label: 'White on Gray 300', short: 'Gray 300' },
  primary: { label: 'Primary tints on white', short: 'Primary' },
  mono: { label: 'Accent · monochrome', short: 'Monochrome' },
  harmony: { label: 'Accent · harmony', short: 'Harmony' },
  mix: { label: 'Palette mix', short: 'Palette' },
};

// Palette mix: three colours from across the brand (primary and accent),
// all three tints. Neighbours differ in tint; a colour may sit next to
// itself in another tint. Navy 100 stays out.
export const PALETTES = {
  cool:  { name: 'Cool',  fams: ['B', 'A', 'C'] },
  warm:  { name: 'Warm',  fams: ['Y', 'O', 'V'] },
  fresh: { name: 'Fresh', fams: ['G', 'C', 'Y'] },
  calm:  { name: 'Calm',  fams: ['M', 'A', 'N'] },
};
// styles that mix several colours (neighbours also avoid matching colours)
const multi = style => style === 'harmony' || style === 'mix';

// A colour key is family letter + tint digit, e.g. "Y3" = Yellow 300.
export const colorHex = key => (key === 'W' ? WHITE.hex : FAMILIES[key[0]].t[key[1]][0]);
export const colorCmyk = key => (key === 'W' ? WHITE.cmyk : FAMILIES[key[0]].t[key[1]][1]);
export const colorName = key => (key === 'W' ? 'White' : `${FAMILIES[key[0]].name} ${key[1]}00`);
export const tintOf = key => +key[1];
export const famOf = key => key[0];

export function backgroundOf(style) { return style === 'gray' ? GRAY300 : WHITE; }

// Colours on offer for a style (for the picker and the randomizer).
export function allowedColors(style, fam, acc, pal = 'cool') {
  if (style === 'gray') return ['W'];
  if (style === 'mix') return (PALETTES[pal] || PALETTES.cool).fams.flatMap(f => [1, 2, 3].map(t => f + t)).filter(k => k !== 'N1');
  if (style === 'primary') return [1, 2, 3].map(t => fam + t);
  if (style === 'mono') return [1, 2, 3].map(t => acc + t);
  return ACCENT_KEYS.flatMap(f => [1, 2, 3].map(t => f + t)).filter(k => k !== 'N1');   // no Navy 100
}

// ---------------- adjacency ----------------
// Two shapes are neighbours when their outlines share part of an edge.
export function adjacency(groups) {
  // groups: [{ id, polys: [[x,y]...][] }]
  const edges = groups.map(g => {
    const out = [];
    for (const p of g.polys) for (let i = 0; i < p.length; i++) {
      const A = p[i], B = p[(i + 1) % p.length];
      const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      if (L > 0.5) out.push({ A, B, L, ux: (B[0] - A[0]) / L, uy: (B[1] - A[1]) / L });
    }
    return out;
  });
  const bb = groups.map(g => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of g.polys) for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return [x0 - 1, y0 - 1, x1 + 1, y1 + 1];
  });
  const adj = new Map(groups.map(g => [g.id, new Set()]));
  for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
    const a = bb[i], b = bb[j];
    if (a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1]) continue;
    let touch = false;
    for (const e of edges[i]) {
      for (const f of edges[j]) {
        if (Math.abs(e.ux * f.uy - e.uy * f.ux) > 1e-3) continue;                 // not parallel
        if (Math.abs((f.A[0] - e.A[0]) * e.uy - (f.A[1] - e.A[1]) * e.ux) > 0.5) continue; // not on one line
        const t0 = (f.A[0] - e.A[0]) * e.ux + (f.A[1] - e.A[1]) * e.uy;
        const t1 = (f.B[0] - e.A[0]) * e.ux + (f.B[1] - e.A[1]) * e.uy;
        const lo = Math.max(0, Math.min(t0, t1)), hi = Math.min(e.L, Math.max(t0, t1));
        if (hi - lo > 1) { touch = true; break; }
      }
      if (touch) break;
    }
    if (touch) { adj.get(groups[i].id).add(groups[j].id); adj.get(groups[j].id).add(groups[i].id); }
  }
  return adj;
}

// ---------------- randomizer ----------------
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hashStr = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

// target share of each tint level, by count
const TINT_TARGET = { 1: 0.18, 2: 0.38, 3: 0.44 };

function weightsFor(item, ctx, colors, counts, total) {
  const { style, cands, adj, bigArea, smallArea, nItems } = ctx;
  const out = [];
  const nb = [...(adj.get(item.id) || [])].map(id => colors[id]).filter(Boolean);
  for (const k of cands) {
    const t = tintOf(k), f = famOf(k);
    // steer towards the tint shares
    const share = total ? counts.t[t] / total : 0;
    let w = TINT_TARGET[t] * Math.max(0.15, 1 + (TINT_TARGET[t] - share) * 4);
    if (nb.some(c => tintOf(c) === t)) w *= 0.02;                       // same tint next door
    if (multi(style)) {
      if (nb.some(c => famOf(c) === f)) w *= style === 'harmony' ? 0.08 : 0.4;  // same colour next door (palette: tonal steps are fine)
      w /= 1 + (counts.f[f] || 0) * 0.5;                                // spread the colours around
      w /= 1 + (counts.k[k] || 0) * 1.5;                                // and the exact swatches
      if (t === 1 && counts.k[k]) w *= style === 'harmony' ? 0.08 : 0.6;  // harmony: each 100 tint once per design
      if (style === 'harmony') {
        if (k === 'R1') w *= item.area <= smallArea && (counts.k.R1 || 0) < Math.max(1, Math.floor(nItems / 14)) ? 0.25 : 0;
        if ((k === 'Y3' || k === 'O3') && item.area >= bigArea) w *= 4;  // warm, light colours for big shapes
      } else if (t === 3 && item.area >= bigArea) w *= 2.5;             // light tints for big shapes
      if (t === 1 && item.area >= bigArea) w *= 0.35;                   // keep strong colours off the biggest shapes
    } else if (t === 1 && item.area >= bigArea) w *= 0.25;
    out.push(w);
  }
  return out;
}

function pick(cands, ws, r) {
  const sum = ws.reduce((a, b) => a + b, 0);
  if (sum <= 0) return cands[Math.floor(r() * cands.length)];
  let x = r() * sum;
  for (let i = 0; i < cands.length; i++) { x -= ws[i]; if (x <= 0) return cands[i]; }
  return cands[cands.length - 1];
}

function emptyCounts() { return { t: { 1: 0, 2: 0, 3: 0 }, f: {}, k: {} }; }
function addCount(c, k) { c.t[tintOf(k)]++; c.f[famOf(k)] = (c.f[famOf(k)] || 0) + 1; c.k[k] = (c.k[k] || 0) + 1; }

function context(items, adj, style, fam, acc, pal) {
  const areas = items.map(i => i.area).sort((a, b) => a - b);
  const q = p => areas[Math.min(areas.length - 1, Math.floor(areas.length * p))] || 0;
  return { style, cands: allowedColors(style, fam, acc, pal), adj, bigArea: q(0.7), smallArea: q(0.5), nItems: items.length };
}

// How well a colouring follows the rules (lower is better).
export function scoreColors(items, adj, colors, style) {
  let s = 0;
  const counts = emptyCounts();
  for (const it of items) if (colors[it.id]) addCount(counts, colors[it.id]);
  const n = items.length || 1;
  const seen = new Set();
  for (const it of items) for (const nb of adj.get(it.id) || []) {
    const key = it.id < nb ? it.id + '|' + nb : nb + '|' + it.id;
    if (seen.has(key)) continue; seen.add(key);
    const a = colors[it.id], b = colors[nb];
    if (!a || !b) continue;
    if (tintOf(a) === tintOf(b)) s += 10;
    if (multi(style) && famOf(a) === famOf(b)) s += style === 'harmony' ? 4 : 1.5;
    if (a === b) s += 6;
  }
  for (const t of [1, 2, 3]) s += Math.abs(counts.t[t] / n - TINT_TARGET[t]) * (t === 1 ? 30 : 12);
  // strong (100) tints sparingly by area too: saturated colours shouldn't dominate
  const totalArea = items.reduce((a, it) => a + it.area, 0) || 1;
  const strongArea = items.reduce((a, it) => a + (colors[it.id] && tintOf(colors[it.id]) === 1 ? it.area : 0), 0);
  s += Math.max(0, strongArea / totalArea - 0.16) * 60;
  if (multi(style)) {
    const fams = Object.keys(counts.f).length;
    s += Math.max(0, Math.min(style === 'mix' ? 3 : 6, n) - fams) * 1.5;   // use a good spread of colours
    if (style === 'harmony') s += Math.max(0, (counts.k.R1 || 0) - Math.max(1, Math.floor(n / 14))) * 8;
    // each colour's 100 tint should appear only once. Weighted the same as a
    // pair of neighbours sharing a tint: both rules are 'last resort' to break
    if (style === 'harmony') for (const k in counts.k) if (tintOf(k) === 1 && counts.k[k] > 1) s += (counts.k[k] - 1) * 10;
  }
  return s;
}

// Colour every item, keeping `locked` ones as they are. Tries many random
// colourings and keeps the one that follows the rules best.
export function randomize(items, adj, { style, fam, acc, pal, seed = 1, locked = {}, tries = Math.max(40, Math.min(160, Math.round(4000 / Math.max(1, items.length)))) }) {
  if (style === 'gray') return Object.fromEntries(items.map(i => [i.id, 'W']));
  const ctx = context(items, adj, style, fam, acc, pal);
  const r = rng(seed);
  let best = null, bestScore = Infinity;
  for (let k = 0; k < tries; k++) {
    const colors = {}, counts = emptyCounts();
    for (const it of items) if (locked[it.id]) { colors[it.id] = locked[it.id]; addCount(counts, locked[it.id]); }
    // big shapes first, with a little shuffle
    const order = items.filter(i => !locked[i.id]).map(i => ({ i, o: i.area * (0.7 + r() * 0.6) })).sort((a, b) => b.o - a.o).map(x => x.i);
    let total = Object.keys(colors).length;
    const place = it => { const c = pick(ctx.cands, weightsFor(it, ctx, colors, counts, total), r); colors[it.id] = c; addCount(counts, c); total++; };
    if (k % 2) {
      // every other try: most constrained shape next (the one whose neighbours
      // already use the most tints), which solves tight tilings like 4.8.8
      const left = new Set(order), rank = new Map(order.map((it, i) => [it, i]));
      while (left.size) {
        let bestIt = null, bestSat = -1;
        for (const it of left) {
          const ts = new Set(); for (const nb of adj.get(it.id) || []) if (colors[nb]) ts.add(tintOf(colors[nb]));
          if (ts.size > bestSat || (ts.size === bestSat && rank.get(it) < rank.get(bestIt))) { bestSat = ts.size; bestIt = it; }
        }
        left.delete(bestIt); place(bestIt);
      }
    } else for (const it of order) place(it);
    const sc = scoreColors(items, adj, colors, style);
    if (sc < bestScore) { bestScore = sc; best = colors; }
  }
  return polish(items, adj, best, ctx, locked, r);
}

// Tidy up the best colouring: recolour shapes that break a rule while that
// improves the overall score.
function polish(items, adj, colors, ctx, locked, r) {
  let cur = { ...colors }, score = scoreColors(items, adj, cur, ctx.style);
  const steps = Math.max(300, Math.min(1500, items.length * 12));
  let stale = 0;
  for (let step = 0; step < steps && stale < 60; step++) {
    const { tint, same, repeat } = conflicts(items, adj, cur, ctx.style);
    const bad = [...new Set([...tint, ...same, ...repeat])].filter(id => !locked[id]);
    if (!bad.length) break;
    // try the shape in conflict, or sometimes one of its neighbours: freeing
    // a neighbour is often what lets the conflict resolve
    let id = bad[Math.floor(r() * bad.length)];
    if (r() < 0.4) {
      const nbs = [...(adj.get(id) || [])].filter(x => !locked[x]);
      if (nbs.length) id = nbs[Math.floor(r() * nbs.length)];
    }
    let bestK = cur[id], bestS = score;
    for (const k of ctx.cands) {
      if (k === cur[id]) continue;
      const sc = scoreColors(items, adj, { ...cur, [id]: k }, ctx.style);
      if (sc < bestS - 1e-9) { bestS = sc; bestK = k; }
    }
    if (bestK === cur[id]) { stale++; continue; }
    cur[id] = bestK; score = bestS; stale = 0;
  }
  return cur;
}

// Colour only the items that don't have a colour yet (e.g. shapes that came
// into view after moving the pattern), fitting in with their neighbours.
export function fillMissing(items, adj, colors, { style, fam, acc, pal }) {
  const missing = items.filter(i => !colors[i.id]);
  if (!missing.length) return colors;
  const out = { ...colors };
  if (style === 'gray') { for (const it of missing) out[it.id] = 'W'; return out; }
  const ctx = context(items, adj, style, fam, acc, pal);
  const counts = emptyCounts();
  let total = 0;
  for (const it of items) if (out[it.id]) { addCount(counts, out[it.id]); total++; }
  for (const it of missing.sort((a, b) => b.area - a.area)) {
    const r = rng(hashStr(it.id));
    const ws = weightsFor(it, ctx, out, counts, total);
    const c = pick(ctx.cands, ws, r);
    out[it.id] = c; addCount(counts, c); total++;
  }
  return out;
}

// Rule checks for the status bar: neighbours sharing a tint / colour, and
// (harmony) a colour's 100 tint used more than once.
export function conflicts(items, adj, colors, style) {
  const tint = new Set(), tintStrong = new Set(), same = new Set(), repeat = new Set();
  if (style === 'harmony') {
    const by = {};
    for (const it of items) { const k = colors[it.id]; if (k && tintOf(k) === 1) (by[k] = by[k] || []).push(it.id); }
    for (const k in by) if (by[k].length > 1) by[k].forEach(id => repeat.add(id));
  }
  for (const it of items) for (const nb of adj.get(it.id) || []) {
    const a = colors[it.id], b = colors[nb];
    if (!a || !b || style === 'gray') continue;
    if (tintOf(a) === tintOf(b)) { tint.add(it.id); if (tintOf(a) === 1) tintStrong.add(it.id); }
    if (style === 'harmony' && famOf(a) === famOf(b)) same.add(it.id);
  }
  return { tint, tintStrong, same, repeat };
}
