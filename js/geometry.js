// Pattern geometry engine.
//
// Mirrors the Illustrator workflow from the brand team:
//   1. clipping mask = pattern zone shrunk by half the gap on every side
//   2. "divide": every pattern shape is cut by the mask
//   3. "offset path": every piece is pulled in by half the gap (mitred)
//   4. "round corners": every corner is rounded by half the gap
// The result: equal gaps between shapes and a margin equal to the gap.
//
// Polygons are arrays of [x, y]. All polygons are kept with a positive
// shoelace area so the interior is to the left of each edge (math sense).

const EPS = 1e-9;

export function signedArea(p) {
  let a = 0;
  for (let i = 0, n = p.length; i < n; i++) {
    const [x0, y0] = p[(i + n - 1) % n], [x1, y1] = p[i];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

export function orient(p) { return signedArea(p) < 0 ? p.slice().reverse() : p; }

export function bbox(p) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of p) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
}

const cross = (ax, ay, bx, by) => ax * by - ay * bx;

// Remove duplicate and collinear vertices.
export function cleanPoly(p, tol = 1e-6) {
  let q = [];
  for (const v of p) {
    const l = q[q.length - 1];
    if (!l || Math.abs(l[0] - v[0]) > tol || Math.abs(l[1] - v[1]) > tol) q.push(v);
  }
  if (q.length > 1) {
    const f = q[0], l = q[q.length - 1];
    if (Math.abs(f[0] - l[0]) <= tol && Math.abs(f[1] - l[1]) <= tol) q.pop();
  }
  let changed = true;
  while (changed && q.length > 2) {
    changed = false;
    for (let i = 0; i < q.length; i++) {
      const a = q[(i + q.length - 1) % q.length], b = q[i], c = q[(i + 1) % q.length];
      const abx = b[0] - a[0], aby = b[1] - a[1], bcx = c[0] - b[0], bcy = c[1] - b[1];
      const lab = Math.hypot(abx, aby), lbc = Math.hypot(bcx, bcy);
      if (lab < tol || lbc < tol) { q.splice(i, 1); changed = true; break; }
      const cr = cross(abx, aby, bcx, bcy) / (lab * lbc);
      const dot = abx * bcx + aby * bcy;
      if (Math.abs(cr) < 1e-9 && dot > 0) { q.splice(i, 1); changed = true; break; }
      // a spike: the outline runs out to b and straight back (zero width)
      if (dot < 0 && Math.abs(cross(abx, aby, bcx, bcy)) / Math.max(lab, lbc) < 1e-4) { q.splice(i, 1); changed = true; break; }
    }
  }
  return q;
}

export function isConvex(p) {
  const n = p.length;
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n], c = p[(i + 2) % n];
    if (cross(b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]) < -1e-9) return false;
  }
  return true;
}

// Keep the part of polygon p where nx*x + ny*y <= c (Sutherland–Hodgman step).
export function clipHalfPlane(p, nx, ny, c) {
  const out = [];
  const n = p.length;
  for (let i = 0; i < n; i++) {
    const A = p[i], B = p[(i + 1) % n];
    const da = nx * A[0] + ny * A[1] - c, db = nx * B[0] + ny * B[1] - c;
    if (da <= 0) out.push(A);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      out.push([A[0] + t * (B[0] - A[0]), A[1] + t * (B[1] - A[1])]);
    }
  }
  return out;
}

export function clipRect(p, x0, y0, x1, y1) {
  let q = clipHalfPlane(p, -1, 0, -x0);
  if (q.length) q = clipHalfPlane(q, 1, 0, x1);
  if (q.length) q = clipHalfPlane(q, 0, -1, -y0);
  if (q.length) q = clipHalfPlane(q, 0, 1, y1);
  return q;
}

// ---------- convex decomposition (ear clipping + Hertel–Mehlhorn merge) ----------
// strict: only points inside; closed: also points on the edges (but not
// points sitting on a, b or c themselves)
function pointInTri(p, a, b, c, closed = false) {
  const d1 = cross(b[0] - a[0], b[1] - a[1], p[0] - a[0], p[1] - a[1]);
  const d2 = cross(c[0] - b[0], c[1] - b[1], p[0] - b[0], p[1] - b[1]);
  const d3 = cross(a[0] - c[0], a[1] - c[1], p[0] - c[0], p[1] - c[1]);
  if (!closed) return d1 > EPS && d2 > EPS && d3 > EPS;
  const same = q => Math.abs(q[0] - p[0]) < 1e-9 && Math.abs(q[1] - p[1]) < 1e-9;
  if (same(a) || same(b) || same(c)) return false;
  const e = -1e-7 * Math.max(1, Math.abs(d1) + Math.abs(d2) + Math.abs(d3));
  return d1 >= e && d2 >= e && d3 >= e;
}
export function convexParts(poly) {
  const p = cleanPoly(orient(poly));
  if (isConvex(p)) return [p];
  const idx = p.map((_, i) => i);
  const tris = [];
  let guard = 0;
  // Ear clipping. An ear is rejected if any other vertex lies in it or on its
  // edges: a vertex on the new diagonal (common in grid patterns like the
  // crosses) would otherwise let the triangle cover area outside the shape.
  // Only if no such ear exists is the strict test used as a fallback.
  const findEar = closed => {
    for (let k = 0; k < idx.length; k++) {
      const ia = idx[(k + idx.length - 1) % idx.length], ib = idx[k], ic = idx[(k + 1) % idx.length];
      const a = p[ia], b = p[ib], c = p[ic];
      if (cross(b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]) <= EPS) continue;
      if (idx.some(j => j !== ia && j !== ib && j !== ic && pointInTri(p[j], a, b, c, closed))) continue;
      return k;
    }
    return -1;
  };
  while (idx.length > 3 && guard++ < 1000) {
    let k = findEar(true);
    if (k < 0) k = findEar(false);
    if (k < 0) break;
    tris.push([idx[(k + idx.length - 1) % idx.length], idx[k], idx[(k + 1) % idx.length]]); idx.splice(k, 1);
  }
  if (idx.length === 3) tris.push(idx.slice());
  // greedy merge of neighbouring pieces while the union stays convex
  let parts = tris.map(t => t.slice());
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      const A = parts[i], B = parts[j];
      for (let a = 0; a < A.length; a++) {
        const u = A[a], v = A[(a + 1) % A.length];
        const b = B.findIndex((x, k) => x === v && B[(k + 1) % B.length] === u);
        if (b < 0) continue;
        const C = [];
        for (let k = 0; k < A.length; k++) { C.push(A[(a + 1 + k) % A.length]); }
        // C starts at v and ends at u; append B's vertices after u up to before v
        for (let k = 2; k < B.length; k++) C.push(B[(b + k) % B.length]);
        if (isConvex(C.map(i2 => p[i2]))) { parts[i] = C; parts.splice(j, 1); merged = true; break outer; }
      }
    }
  }
  return parts.map(ix => cleanPoly(ix.map(i => p[i])));
}

// ---------- merging pieces that belong to one shape ----------
// Cancels shared (opposite-direction) collinear edges, then chains the rest
// into closed loops. Works for any set of non-overlapping polygons.
export function mergePieces(pieces) {
  if (pieces.length === 1) return [pieces[0]];
  const groups = [];
  for (const p of pieces) {
    for (let i = 0; i < p.length; i++) {
      const A = p[i], B = p[(i + 1) % p.length];
      const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy);
      if (L < 1e-9) continue;
      let ux = dx / L, uy = dy / L, s = 1;
      if (uy < -1e-12 || (Math.abs(uy) <= 1e-12 && ux < 0)) { ux = -ux; uy = -uy; s = -1; }
      const off = -uy * A[0] + ux * A[1];
      let g = groups.find(G => Math.abs(G.ux * uy - G.uy * ux) < 1e-7 && Math.abs(G.off - off) < 1e-5);
      if (!g) { g = { ux, uy, off, segs: [] }; groups.push(g); }
      const t0 = g.ux * A[0] + g.uy * A[1], t1 = g.ux * B[0] + g.uy * B[1];
      g.segs.push([Math.min(t0, t1), Math.max(t0, t1), s]);
    }
  }
  // keep every elementary interval as its own edge (so touching shapes stay
  // separate); collinear points are removed afterwards
  const segs = [];
  const P = (g, t) => [g.ux * t - g.uy * g.off, g.uy * t + g.ux * g.off];
  for (const g of groups) {
    const raw = g.segs.flatMap(s => [s[0], s[1]]).sort((a, b) => a - b);
    const ts = [];
    for (const t of raw) if (!ts.length || t - ts[ts.length - 1] > 1e-4) ts.push(t);   // same tolerance as near() below
    const snap = t => ts.reduce((b, v) => Math.abs(v - t) < Math.abs(b - t) ? v : b, ts[0]);
    for (const s of g.segs) { s[0] = snap(s[0]); s[1] = snap(s[1]); }
    for (let k = 0; k < ts.length - 1; k++) {
      const m = (ts[k] + ts[k + 1]) / 2;
      let w = 0;
      for (const s of g.segs) if (s[0] < m && m < s[1]) w += s[2];
      if (w === 0) continue;
      const a = P(g, ts[k]), b = P(g, ts[k + 1]);
      segs.push(w > 0 ? { a, b, used: false } : { a: b, b: a, used: false });
    }
  }
  const near = (p, q) => Math.abs(p[0] - q[0]) < 1e-4 && Math.abs(p[1] - q[1]) < 1e-4;
  const loops = [];
  for (const e of segs) {
    if (e.used) continue;
    const loop = [];
    let cur = e, guard = 0;
    while (cur && !cur.used && guard++ < 100000) {
      cur.used = true; loop.push(cur.a);
      // where several edges leave one point (shapes touching at a corner),
      // take the sharpest left turn so each loop stays a simple polygon
      const dx = cur.b[0] - cur.a[0], dy = cur.b[1] - cur.a[1];
      let best = null, bestTurn = -Infinity;
      for (const x of segs) {
        if (x.used || !near(x.a, cur.b)) continue;
        const ex = x.b[0] - x.a[0], ey = x.b[1] - x.a[1];
        const turn = Math.atan2(cross(dx, dy, ex, ey), dx * ex + dy * ey);
        if (turn > bestTurn) { bestTurn = turn; best = x; }
      }
      cur = best;
    }
    const c = cleanPoly(loop, 1e-4);
    if (c.length >= 3 && signedArea(c) > 1e-6) loops.push(c);
  }
  return loops;
}

// ---------- inset (offset path inward, mitred) ----------
function insetConvex(p, d) {
  let q = p;
  const n = p.length;
  for (let i = 0; i < n && q.length; i++) {
    const A = p[i], B = p[(i + 1) % n];
    const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy);
    if (L < 1e-12) continue;
    const nx = -dy / L, ny = dx / L; // inward normal
    // keep n·x >= n·A + d  ->  (-n)·x <= -(n·A + d)
    q = clipHalfPlane(q, -nx, -ny, -(nx * A[0] + ny * A[1] + d));
  }
  return cleanPoly(q);
}

// Concave shapes (e.g. pattern 04's chevrons, or a chevron cut by the crop):
// cut the shape into convex parts along the bisector of each inside corner,
// pull in only the parts' real outline edges (not the cut lines), then join
// the parts back up. Cutting along the bisector makes this match a mitred
// offset exactly, and because each part is convex it also handles a shape
// that pinches off into two pieces (which a plain mitre offset gets wrong).
function bisectorSplit(V) {
  // V: [{ p:[x,y], cut:bool }]; cut marks the edge from this vertex to the next
  const n = V.length;
  for (let i = 0; i < n; i++) {
    const A = V[(i + n - 1) % n].p, P = V[i].p, B = V[(i + 1) % n].p;
    const ix = P[0] - A[0], iy = P[1] - A[1], ox = B[0] - P[0], oy = B[1] - P[1];
    if (cross(ix, iy, ox, oy) >= -1e-9 * Math.hypot(ix, iy) * Math.hypot(ox, oy)) continue; // not reflex
    const li = Math.hypot(ix, iy), lo = Math.hypot(ox, oy);
    let dx = -iy / li - oy / lo, dy = ix / li + ox / lo;
    const dl = Math.hypot(dx, dy); dx /= dl; dy /= dl;
    let best = null;
    for (let j = 0; j < n; j++) {
      const j2 = (j + 1) % n;
      if (j === i || j2 === i) continue;
      const Q0 = V[j].p, Q1 = V[j2].p;
      const ex = Q1[0] - Q0[0], ey = Q1[1] - Q0[1];
      const den = cross(dx, dy, ex, ey);
      if (Math.abs(den) < 1e-12) continue;
      const wx = Q0[0] - P[0], wy = Q0[1] - P[1];
      const t = cross(wx, wy, ex, ey) / den;      // along the ray
      const u = cross(wx, wy, dx, dy) / den;      // along the edge
      if (t > 1e-7 && u >= -1e-9 && u <= 1 + 1e-9 && (!best || t < best.t)) best = { t, u, j };
    }
    if (!best) continue;
    const H = [P[0] + dx * best.t, P[1] + dy * best.t];
    const j = best.j, j2 = (j + 1) % n;
    const first = [], second = [];
    // first: P .. V[j], H
    for (let k = i; ; k = (k + 1) % n) { first.push({ ...V[k] }); if (k === j) break; }
    first.push({ p: H, cut: true });
    // second: H, V[j+1] .. P
    second.push({ p: H, cut: V[j].cut });
    for (let k = j2; ; k = (k + 1) % n) { second.push({ ...V[k] }); if (k === i) break; }
    second[second.length - 1].cut = true;
    const clean = Q => Q.filter((v, k) => { const w = Q[(k + 1) % Q.length]; return Math.hypot(v.p[0] - w.p[0], v.p[1] - w.p[1]) > 1e-9; });
    const a = clean(first), b = clean(second);
    if (a.length < 3 || b.length < 3) continue;
    return [...bisectorSplit(a), ...bisectorSplit(b)];
  }
  return [V];
}

function insetConcave(p, d) {
  const parts = bisectorSplit(p.map(q => ({ p: q, cut: false })));
  // every real outline edge, with the part it belongs to
  const edges = [];
  parts.forEach((part, pi) => part.forEach((v, i) => {
    if (v.cut) return;
    const A = v.p, B = part[(i + 1) % part.length].p;
    const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy);
    if (L > 1e-12) edges.push({ pi, A, B, L, ux: dx / L, uy: dy / L, nx: -dy / L, ny: dx / L });
  }));
  const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
  const pieces = [];
  parts.forEach((part, pi) => {
    let q = part.map(v => v.p);
    for (const e of edges) {
      if (!q.length) break;
      const c = -(e.nx * e.A[0] + e.ny * e.A[1] + d);
      if (e.pi !== pi) {
        // An edge from another part also counts when it is close by, but not
        // through the inside corner the parts were split at (that would cut
        // away too much), and only where it actually faces this part.
        if (part.some(v => same(v.p, e.A) || same(v.p, e.B))) continue;
        const bad = q.filter(v => -e.nx * v[0] - e.ny * v[1] > c + 1e-9);
        if (!bad.length) continue;
        const inSpan = bad.every(v => { const t = (v[0] - e.A[0]) * e.ux + (v[1] - e.A[1]) * e.uy; return t > -d && t < e.L + d; });
        if (!inSpan) continue;
      }
      q = clipHalfPlane(q, -e.nx, -e.ny, c);
    }
    q = cleanPoly(q, 1e-5);
    if (q.length >= 3 && signedArea(q) > 1e-9) pieces.push(q);
  });
  if (!pieces.length) return [];
  return mergePieces(pieces);
}

// Returns a list of polygons (a shape can pinch off into more than one).
export function inset(p, d) {
  if (isConvex(p)) { const q = insetConvex(p, d); return q.length >= 3 ? [q] : []; }
  return insetMitered(p, d);
}

// Convex polygon C minus convex polygon R (both CCW), as convex pieces.
function minusConvex(C, R) {
  const out = [];
  let rest = C;
  for (let i = 0; i < R.length && rest.length >= 3; i++) {
    const A = R[i], B = R[(i + 1) % R.length];
    const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy);
    if (L < 1e-12) continue;
    const nx = -dy / L, ny = dx / L, c = nx * A[0] + ny * A[1];     // inside R: n·x >= c
    const outside = cleanPoly(clipHalfPlane(rest, nx, ny, c));
    if (outside.length >= 3 && signedArea(outside) > 1e-9 && thickness(outside) > 1e-6) out.push(outside);
    rest = clipHalfPlane(rest, -nx, -ny, -c);
  }
  return out;
}

// Exact mitered inset of a simple (possibly concave) polygon: the polygon
// minus a strip of width d along every edge, minus the miter patch at every
// inside corner. Built from convex pieces and merged back into loops.
function insetMitered(poly, d) {
  const p = cleanPoly(orient(poly));
  const n = p.length, cutters = [];
  const nrm = (A, B) => { const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1; return [-dy / L, dx / L]; };
  for (let i = 0; i < n; i++) {
    const A = p[i], B = p[(i + 1) % n], [nx, ny] = nrm(A, B);
    cutters.push([A, B, [B[0] + nx * d, B[1] + ny * d], [A[0] + nx * d, A[1] + ny * d]]);
    // inside corner at B: the patch between the two strips up to the miter point
    const C = p[(i + 2) % n], [mx, my] = nrm(B, C);
    const turn = cross(B[0] - A[0], B[1] - A[1], C[0] - B[0], C[1] - B[1]);
    if (turn < -1e-12) {
      const k = d / Math.max(0.05, 1 + nx * mx + ny * my);
      const M = [B[0] + (nx + mx) * k, B[1] + (ny + my) * k];
      cutters.push([B, [B[0] + mx * d, B[1] + my * d], M, [B[0] + nx * d, B[1] + ny * d]].reverse());
    }
  }
  const boxes = cutters.map(bbox);
  let pieces = [];
  for (const part of convexParts(p)) {
    let cur = [orient(part)];
    cutters.forEach((R, ri) => {
      const rb = boxes[ri], next = [];
      for (const c of cur) {
        const cb = bbox(c);
        if (cb[2] < rb[0] || cb[0] > rb[2] || cb[3] < rb[1] || cb[1] > rb[3]) { next.push(c); continue; }
        next.push(...minusConvex(c, orient(R)));
      }
      cur = next;
    });
    pieces.push(...cur);
  }
  if (!pieces.length) return [];
  return mergePieces(pieces).flatMap(splitTouching).filter(q => q.length >= 3 && signedArea(q) > 1e-9);
}

// ---------- round corners ----------
// Returns an SVG path string. Every corner gets radius r (clamped so two
// neighbouring corners never overlap on one edge, as Illustrator does).
// Remove edges far shorter than the corner radius (e.g. where a crop edge
// lands a hair away from a corner) by extending the neighbouring edges to
// meet. Left in, they would squash the rounding of both corners to nothing.
// Remove points lying (within tol) on the straight line between their
// neighbours. The inset leaves such points along edges, a fraction of a pixel
// off the line; rounding would treat them as corners and squeeze the radius
// of the real corner next to them.
function dropCollinear(p, tol = 1e-3) {
  let q = p;
  for (let pass = 0; pass < 4 && q.length > 3; pass++) {
    const out = [];
    const n = q.length;
    for (let i = 0; i < n; i++) {
      const a = out.length ? out[out.length - 1] : q[n - 1], b = q[i], c = q[(i + 1) % n];
      const ax = c[0] - a[0], ay = c[1] - a[1], L2 = ax * ax + ay * ay;
      if (L2 > 1e-18) {
        const t = ((b[0] - a[0]) * ax + (b[1] - a[1]) * ay) / L2;
        if (t > 0 && t < 1 && Math.abs(cross(ax, ay, b[0] - a[0], b[1] - a[1])) / Math.sqrt(L2) < tol) continue;
      }
      out.push(b);
    }
    if (out.length === n || out.length < 3) return out.length < 3 ? q : out;
    q = out;
  }
  return q;
}
function dropTinyEdges(p, minLen) {
  p = cleanPoly(p, 1e-3);
  for (let guard = 0; guard < 50 && p.length > 3; guard++) {
    const n = p.length;
    let k = -1, shortest = minLen;
    for (let i = 0; i < n; i++) {
      const a = p[i], b = p[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < shortest) { shortest = L; k = i; }
    }
    if (k < 0) break;
    const A0 = p[(k + n - 1) % n], A = p[k], B = p[(k + 1) % n], B1 = p[(k + 2) % n];
    const d1 = [A[0] - A0[0], A[1] - A0[1]], d2 = [B1[0] - B[0], B1[1] - B[1]];
    const den = cross(d1[0], d1[1], d2[0], d2[1]);
    let X = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
    if (Math.abs(den) > 1e-12) {
      const t = cross(B[0] - A[0], B[1] - A[1], d2[0], d2[1]) / den;
      const Y = [A[0] + t * d1[0], A[1] + t * d1[1]];
      if (Math.hypot(Y[0] - A[0], Y[1] - A[1]) < minLen * 4) X = Y;
    }
    const drop = (k + 1) % n;
    p = p.map((v, i) => (i === k ? X : v)).filter((_, i) => i !== drop);
    p = cleanPoly(p, 1e-3);
  }
  return p;
}

// radiusAt(V): optional per-corner radius (e.g. concentric inside corners)
export function roundedPath(p, r, fmt = v => +v.toFixed(3), radiusAt = null) {
  p = dropCollinear(dropTinyEdges(p, Math.max(0.05, r * 0.15)));
  return roundedPathRaw(p, r, fmt, radiusAt);
}
function roundedPathRaw(p, r, fmt, radiusAt) {
  const n = p.length;
  const corners = [];
  for (let i = 0; i < n; i++) {
    const A = p[(i + n - 1) % n], V = p[i], B = p[(i + 1) % n];
    let ix = V[0] - A[0], iy = V[1] - A[1]; const li = Math.hypot(ix, iy); ix /= li; iy /= li;
    let ox = B[0] - V[0], oy = B[1] - V[1]; const lo = Math.hypot(ox, oy); ox /= lo; oy /= lo;
    const turn = Math.atan2(cross(ix, iy, ox, oy), ix * ox + iy * oy);
    const rv = (radiusAt && radiusAt(V)) || r;
    let t = rv > 0 ? rv * Math.tan(Math.abs(turn) / 2) : 0;
    corners.push({ V, ix, iy, ox, oy, li, lo, turn, t });
  }
  for (let i = 0; i < n; i++) {
    const c = corners[i], nx = corners[(i + 1) % n];
    const edge = c.lo, need = c.t + nx.t;
    if (need > edge && need > 0) { const k = edge / need; c.tOut = c.t * k; nx.tIn = nx.t * k; }
  }
  let d = '';
  for (let i = 0; i < n; i++) {
    const c = corners[i];
    const t = Math.min(c.tIn ?? c.t, c.tOut ?? c.t);
    const P1 = [c.V[0] - c.ix * t, c.V[1] - c.iy * t];
    const P2 = [c.V[0] + c.ox * t, c.V[1] + c.oy * t];
    d += (i === 0 ? 'M' : 'L') + fmt(P1[0]) + ' ' + fmt(P1[1]);
    if (t > 1e-6 && Math.abs(c.turn) > 1e-6) {
      const rr = t / Math.tan(Math.abs(c.turn) / 2);
      d += 'A' + fmt(rr) + ' ' + fmt(rr) + ' 0 0 ' + (c.turn > 0 ? 1 : 0) + ' ' + fmt(P2[0]) + ' ' + fmt(P2[1]);
    }
  }
  return d + 'Z';
}

// ---------- pattern placement ----------
// state: { pattern, W, H, gap, scale (pattern units -> zone px), rotation (deg), ox, oy }
// (ox, oy) is the pattern-space point that sits at the centre of the zone.
export function makeTransform(st) {
  const th = st.rotation * Math.PI / 180, c = Math.cos(th), s = Math.sin(th), k = st.scale;
  const sx = st.stretchX || 1, sy = st.stretchY || 1;   // small stretch along the zone's own axes
  const cx = st.W / 2, cy = st.H / 2;
  const fwd = (x, y) => { const X = (x - st.ox) * k, Y = (y - st.oy) * k; return [cx + (c * X - s * Y) * sx, cy + (s * X + c * Y) * sy]; };
  const inv = (X, Y) => { const dx = (X - cx) / (k * sx), dy = (Y - cy) / (k * sy); return [st.ox + c * dx + s * dy, st.oy - s * dx + c * dy]; };
  return { fwd, inv };
}

// Smallest caliper width of a convex polygon.
export function minWidth(p) {
  let best = Infinity;
  for (let i = 0; i < p.length; i++) {
    const A = p[i], B = p[(i + 1) % p.length];
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (L < 1e-9) continue;
    const nx = -(B[1] - A[1]) / L, ny = (B[0] - A[0]) / L;
    let m = 0;
    for (const q of p) m = Math.max(m, Math.abs((q[0] - A[0]) * nx + (q[1] - A[1]) * ny));
    best = Math.min(best, m);
  }
  return best;
}

// Rough "thickness" of a shape: 2 x area / perimeter (a circle gives its radius).
export function thickness(p) {
  let per = 0;
  for (let i = 0; i < p.length; i++) { const A = p[i], B = p[(i + 1) % p.length]; per += Math.hypot(B[0] - A[0], B[1] - A[1]); }
  return per > 0 ? 2 * Math.abs(signedArea(p)) / per : 0;
}

// Prepared pattern: concave shapes pre-split into convex parts.
const prepCache = new WeakMap();
export function preparePattern(pat) {
  if (prepCache.has(pat)) return prepCache.get(pat);
  const layers = pat.layers.map(L => {
    const shapes = L.polys.map(poly => {
      const p = cleanPoly(orient(poly));
      const parts = convexParts(p);
      // curved shapes split into many thin convex parts; measure the whole
      // shape instead (2 × area / perimeter, about its smallest width)
      const minW = pat.curved ? 2 * thickness(p) : Math.min(...parts.map(minWidth));
      return { poly: p, parts, bb: bbox(p), minW, area: signedArea(p) };
    });
    const all = shapes.map(s => s.bb);
    const lb = [Math.min(...all.map(b => b[0])), Math.min(...all.map(b => b[1])), Math.max(...all.map(b => b[2])), Math.max(...all.map(b => b[3]))];
    return { ...L, shapes, lb };
  });
  // typical shape size: square root of the median shape area (pattern units)
  const areas = layers.flatMap(L => L.shapes.map(s => Math.abs(s.area))).sort((a, b) => a - b);
  const refSize = Math.sqrt(areas[Math.floor(areas.length / 2)]);
  const out = { ...pat, layers, refSize, minShapeWidth: Math.min(...layers.flatMap(L => L.shapes.map(s => s.minW))) };
  prepCache.set(pat, out);
  return out;
}

// All pattern shapes (in zone coordinates, unclipped) overlapping the region [x0,y0,x1,y1].
export function placeShapes(st, region) {
  const pat = preparePattern(st.pattern);
  const T = makeTransform(st);
  const [rx0, ry0, rx1, ry1] = region;
  const corners = [[rx0, ry0], [rx1, ry0], [rx1, ry1], [rx0, ry1]].map(([x, y]) => T.inv(x, y));
  const pb = bbox(corners);
  const out = [];
  pat.layers.forEach((L, li) => {
    const [a, b] = [L.a, L.b];
    const hasB = Math.abs(b[0]) + Math.abs(b[1]) > 0;
    // region to cover, expanded by the layer's own extent
    const ex0 = pb[0] - L.lb[2], ex1 = pb[2] - L.lb[0], ey0 = pb[1] - L.lb[3], ey1 = pb[3] - L.lb[1];
    let jRange;
    if (!hasB) jRange = [0, 0];
    else {
      const det = a[0] * b[1] - a[1] * b[0];
      const vs = [[ex0, ey0], [ex1, ey0], [ex1, ey1], [ex0, ey1]].map(([x, y]) => (a[0] * y - a[1] * x) / det);
      let j0 = Math.floor(Math.min(...vs)) - 1, j1 = Math.ceil(Math.max(...vs)) + 1;
      if (L.j[0] !== null) j0 = Math.max(j0, L.j[0]);
      if (L.j[1] !== null) j1 = Math.min(j1, L.j[1]);
      jRange = [j0, j1];
    }
    for (let j = jRange[0]; j <= jRange[1]; j++) {
      const bx = j * b[0], by = j * b[1];
      // a is horizontal for every pattern
      const i0 = Math.floor((ex0 - bx) / a[0]) - 1, i1 = Math.ceil((ex1 - bx) / a[0]) + 1;
      if (i1 - i0 > 4000) continue;
      for (let i = i0; i <= i1; i++) {
        const dx = i * a[0] + bx, dy = i * a[1] + by;
        L.shapes.forEach((sh, si) => {
          const bb = sh.bb;
          if (bb[2] + dx < pb[0] || bb[0] + dx > pb[2] || bb[3] + dy < pb[1] || bb[1] + dy > pb[3]) return;
          const tp = q => q.map(([x, y]) => T.fwd(x + dx, y + dy));
          const poly = tp(sh.poly);
          const zb = bbox(poly);
          if (zb[2] < rx0 || zb[0] > rx1 || zb[3] < ry0 || zb[1] > ry1) return;
          out.push({ id: `${li}.${i}.${j}.${si}`, poly, parts: sh.parts.length > 1 ? sh.parts.map(tp) : [poly], fullArea: Math.abs(signedArea(poly)), src: [li, si, dx, dy] });
        });
      }
    }
  });
  return out;
}

// The full pipeline. Returns finished segments plus diagnostics.
// The text box (zone rectangle {x, y, w, h}) limited to the clipping mask.
export function boxRect(box, mask) {
  if (!box) return null;
  const r = [Math.max(mask[0], box.x), Math.max(mask[1], box.y), Math.min(mask[2], box.x + box.w), Math.min(mask[3], box.y + box.h)];
  return r[2] - r[0] > 1e-6 && r[3] - r[1] > 1e-6 ? r : null;
}
// A convex polygon minus a rectangle, as up to four convex pieces.
function minusRect(poly, [x0, y0, x1, y1]) {
  const B = 1e9;
  return [clipRect(poly, -B, -B, x0, B), clipRect(poly, x1, -B, B, B), clipRect(poly, x0, -B, x1, y0), clipRect(poly, x0, y1, x1, B)];
}

// Clip a simple (possibly concave) polygon to the half-plane nx*x + ny*y >= c.
// Unlike Sutherland–Hodgman, a polygon cut into several pieces comes back as
// several polygons (no zero-width bridges along the cut).
export function clipHalfMulti(poly, nx, ny, c) {
  const n = poly.length, eps = 1e-9;
  const d = poly.map(([x, y]) => { const v = nx * x + ny * y - c; return Math.abs(v) < eps ? eps : v; });
  if (d.every(v => v > 0)) return [poly];
  if (d.every(v => v < 0)) return [];
  // direction along the cut line, to order crossing points
  const tx = -ny, ty = nx;
  const start = d.findIndex(v => v < 0);
  const chains = [];
  let cur = null;
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n, j = (i + 1) % n;
    const A = poly[i], B = poly[j];
    if (d[i] > 0 && cur) cur.pts.push(A);
    if ((d[i] > 0) !== (d[j] > 0)) {
      const t = d[i] / (d[i] - d[j]);
      const P = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t];
      if (d[j] > 0) cur = { pts: [P], entry: P };
      else if (cur) { cur.pts.push(P); cur.exit = P; chains.push(cur); cur = null; }
    }
  }
  if (!chains.length) return [];
  // crossing points along the line pair up into the bridges that close each piece
  const pts = [];
  chains.forEach((ch, ci) => { pts.push({ t: ch.entry[0] * tx + ch.entry[1] * ty, ci, kind: 'in' }, { t: ch.exit[0] * tx + ch.exit[1] * ty, ci, kind: 'out' }); });
  pts.sort((a, b) => a.t - b.t);
  const next = new Map();   // chain index (after its exit) -> chain index to continue with
  for (let k = 0; k + 1 < pts.length; k += 2) {
    const a = pts[k], b = pts[k + 1];
    if (a.kind === b.kind) return [];   // inconsistent: give up on this piece
    const out = a.kind === 'out' ? a : b, inn = a.kind === 'out' ? b : a;
    next.set(out.ci, inn.ci);
  }
  const used = new Set(), polys = [];
  for (let ci = 0; ci < chains.length; ci++) {
    if (used.has(ci)) continue;
    const loop = [];
    let c2 = ci, guard = 0;
    while (!used.has(c2) && guard++ < chains.length + 1) {
      used.add(c2);
      loop.push(...chains[c2].pts);
      c2 = next.get(c2);
      if (c2 === undefined) break;
    }
    if (loop.length >= 3) polys.push(loop);
  }
  return polys;
}
const clipRectMulti = (poly, x0, y0, x1, y1) => [[1, 0, x0], [-1, 0, -x1], [0, 1, y0], [0, -1, -y1]]
  .reduce((ps, [a, b, c]) => ps.flatMap(q => clipHalfMulti(q, a, b, c)), [poly]);
// polygon minus an axis-aligned rectangle: the parts left, right, above and
// below it, merged back where they touch
function minusRectMulti(poly, [x0, y0, x1, y1]) {
  const L = clipHalfMulti(poly, -1, 0, -x0), R = clipHalfMulti(poly, 1, 0, x1);
  const mid = clipHalfMulti(poly, 1, 0, x0).flatMap(q => clipHalfMulti(q, -1, 0, -x1));
  const T = mid.flatMap(q => clipHalfMulti(q, 0, -1, -y0)), B = mid.flatMap(q => clipHalfMulti(q, 0, 1, y1));
  const parts = [...L, ...R, ...T, ...B].map(q => cleanPoly(q)).filter(q => q.length >= 3 && Math.abs(signedArea(q)) > 1e-6);
  if (parts.length <= 1) return parts;
  return mergePieces(parts.map(orient));
}

// Patterns with exact gap outlines (curves): the shape's outline already
// offset by t (pattern units). Cached per t.
const insetCache = new Map();
function exactInsetParts(layer, si, t) {
  const key = layer.insetPolys;
  let byT = insetCache.get(key);
  if (!byT) { byT = new Map(); insetCache.set(key, byT); }
  const k = t.toFixed(4);
  if (!byT.has(k)) {
    if (byT.size > 200) byT.clear();
    byT.set(k, layer.insetPolys(t).map(q => (q ? cleanPoly(orient(q)) : null)));
  }
  return byT.get(k)[si] || null;
}
// a point inside a loop (for matching gap outlines to their pieces)
function insidePoint(p) {
  for (let i = 0; i < p.length; i++) {
    const A = p[i], B = p[(i + 1) % p.length], C = p[(i + 2) % p.length];
    const m = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3];
    if (pointIn(m, p)) return m;
  }
  return p[0];
}
function pointIn([x, y], p) {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// A loop that passes through the same point twice (two pieces touching only
// at a corner, e.g. a cross whose middle a frame cut away) is split there into
// separate loops; insetting a figure-8 as one loop would lose both pieces.
// Concentric inside corners. Every inside (concave) corner is rounded with
// radius h + g: that's concentric with an outside corner (radius h) nested
// into it across the gap, so the gap keeps an even width around the bend:
// crosses, chevrons, and shapes wrapping a frame's corner. Outside corners
// keep radius h. A corner only counts if the edge turns by more than ~15°
// (points along a curve don't).
function concentricCorners(segments, g, h) {
  const MIN_TURN = 0.26, ck = V => V[0].toFixed(3) + ',' + V[1].toFixed(3);
  const cornersOf = poly => {
    const n = poly.length, sgn = Math.sign(signedArea(poly)) || 1, out = [];
    for (let i = 0; i < n; i++) {
      const A = poly[(i + n - 1) % n], V = poly[i], B = poly[(i + 1) % n];
      let ix = V[0] - A[0], iy = V[1] - A[1]; const li = Math.hypot(ix, iy);
      let ox = B[0] - V[0], oy = B[1] - V[1]; const lo = Math.hypot(ox, oy);
      if (li < 1e-9 || lo < 1e-9) continue;
      ix /= li; iy /= li; ox /= lo; oy /= lo;
      const turn = Math.atan2(cross(ix, iy, ox, oy), ix * ox + iy * oy) * sgn;   // > 0 convex, < 0 concave
      if (Math.abs(turn) < MIN_TURN) continue;
      out.push({ V, turn });
    }
    return out;
  };
  // Corners are found on the same cleaned outline that gets rounded: a corner
  // that comes out of the cutting step as two points a hair apart is merged
  // into one first, so it's seen as one inside corner (not missed).
  segments.forEach(sg => {
    const q = dropCollinear(dropTinyEdges(sg.poly, Math.max(0.05, h * 0.15)));
    const big = new Set();
    for (const c of cornersOf(q)) if (c.turn < 0) big.add(ck(c.V));
    sg.d = roundedPathRaw(q, h, v => +v.toFixed(3), big.size ? V => (big.has(ck(V)) ? h + g : null) : null);
  });
}

// Frame edges meant to be the same line (two touching frames, or a frame on
// the canvas edge) can differ by a hair when they snap to pattern lines that
// were traced a hair apart. Cutting at both leaves a hairline strip that the
// merge can't rejoin, so edges within 0.001 are made identical first.
function unifyEdges(brs, mask) {
  const tol = 1e-3;
  const fix = (vals, ref) => v => { for (const r of ref) if (Math.abs(r - v) < tol) return r; ref.push(v); return v; };
  const fx = fix([], [mask[0], mask[2]]), fy = fix([], [mask[1], mask[3]]);
  return brs.map(r => r && [fx(r[0]), fy(r[1]), fx(r[2]), fy(r[3])]);
}

function splitTouching(loop) {
  const n = loop.length, e = 1e-6;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    if (Math.abs(loop[i][0] - loop[j][0]) < e && Math.abs(loop[i][1] - loop[j][1]) < e) {
      const a = loop.slice(i, j), b = [...loop.slice(j), ...loop.slice(0, i)];
      return [a, b].filter(q => q.length >= 3 && Math.abs(signedArea(q)) > 1e-6).flatMap(splitTouching);
    }
  }
  return [loop];
}

export function buildPattern(st) {
  const g = Math.max(0, st.gap), h = g / 2;
  const prep = preparePattern(st.pattern);
  const exact = prep.layers.some(L => L.insetPolys);
  const T = exact ? makeTransform(st) : null;
  const mask = [h, h, st.W - h, st.H - h];
  const shapes = placeShapes(st, mask);
  const segments = [];
  let removed = 0;
  const minArea = Math.max(0.5, g * g * 0.25);
  // The text box is added before the divide step, like a rectangle drawn on
  // the artwork: shapes under it are cut away, and it gets the same offset
  // and rounded corners as every shape.
  const boxList = st.boxes || (st.box ? [st.box] : []);
  // Snap shapes and frames to a fine grid (1/4096 px) before cutting, so
  // points that differ only by tracing or rounding noise become identical and
  // every later step agrees on which edges coincide.
  const Q = v => Math.round(v * 4096) / 4096;
  const brs = unifyEdges(boxList.map(b => boxRect(b, mask)), mask).map(r => r && r.map(Q));
  for (const s of shapes) {
    const pieces = [];
    for (const part0 of s.parts) {
      const part = part0.map(([x, y]) => [Q(x), Q(y)]);
      const c = cleanPoly(clipRect(part, ...mask));
      if (!(c.length >= 3 && signedArea(c) > 1e-6)) continue;
      let cur = [c];
      for (const br of brs) {
        if (!br) continue;
        const next = [];
        for (const q0 of cur) for (const q of minusRect(q0, br)) {
          // every piece is kept, however thin: a hairline strip can be what
          // joins two parts of a shape (e.g. between two touching frames).
          // Zero-width spikes it leaves after merging are removed by cleanPoly.
          const cq = cleanPoly(q);
          if (cq.length >= 3 && signedArea(cq) > 1e-9) next.push(cq);
        }
        cur = next;
      }
      pieces.push(...cur);
    }
    if (!pieces.length) continue;
    const loops = mergePieces(pieces).flatMap(splitTouching);
    const whole = loops.length === 1 && Math.abs(signedArea(loops[0])) > s.fullArea * 0.999;
    // exact gap outlines: offset in pattern space, then clip to the inset
    // mask and cut around the frames (grown by h), like the usual pipeline
    let exactInners = null;
    const layer = prep.layers[s.src[0]];
    if (exact && layer.insetPolys && h > 0) {
      const [, si, dx, dy] = s.src;
      const im = [g, g, st.W - g, st.H - g];
      const q0 = exactInsetParts(layer, si, h / st.scale);
      let parts = q0 ? clipRectMulti(orient(q0.map(([x, y]) => T.fwd(x + dx, y + dy))), ...im) : [];
      for (const br of brs) {
        if (!br) continue;
        const er = [br[0] - h, br[1] - h, br[2] + h, br[3] + h];
        parts = parts.flatMap(q => minusRectMulti(q, er));
      }
      exactInners = parts.map(q => orient(cleanPoly(q))).filter(q => q.length >= 3 && signedArea(q) >= minArea);
    }
    loops.forEach((loop, k) => {
      const inners = exactInners ? exactInners.filter(q => pointIn(insidePoint(q), loop))
        : (h > 0 ? inset(loop, h) : [loop]).filter(q => signedArea(q) >= minArea);
      if (!inners.length) {
        // only count real slivers, not hairline leftovers of edges that line up exactly
        if (signedArea(loop) > Math.max(1, h * h)) removed++;
        return;
      }
      inners.forEach((inner, m) => {
        const id = s.id + (loops.length > 1 ? `#${k}` : '') + (inners.length > 1 ? `.${m}` : '');
        segments.push({ id, shapeId: s.id, whole: whole && inners.length === 1, clip: loop, poly: inner, thick: thickness(inner) });
      });
    });
  }
  const boxPolys = brs.map(br => br && [[br[0] + h, br[1] + h], [br[2] - h, br[1] + h], [br[2] - h, br[3] - h], [br[0] + h, br[3] - h]]);
  concentricCorners(segments, g, h);
  const ref = segments.filter(s => s.whole).map(s => s.thick).sort((a, b) => a - b);
  const all = segments.map(s => s.thick).sort((a, b) => a - b);
  const pool = ref.length >= 3 ? ref : all;
  const median = pool.length ? pool[Math.floor(pool.length / 2)] : 0;
  let tiny = 0;
  // A cut piece is "tiny" when it's much thinner than a typical whole shape
  // in this crop AND small in absolute terms (under ~4.5% of the zone's
  // short edge), so big pieces next to very big shapes don't count.
  const floor = Math.min(st.W, st.H) * 0.045;
  for (const s of segments) { s.tiny = !s.whole && s.thick < median * 0.3 && s.thick < floor; if (s.tiny) tiny++; }
  const maxGap = gapLimit(st);
  const boxes = brs.map((br, i) => {
    if (!br) return null;
    const poly = boxPolys[i];
    return poly[1][0] - poly[0][0] > 1e-6 && poly[2][1] - poly[1][1] > 1e-6 ? { rect: br, poly, d: roundedPath(poly, h) } : null;
  });
  return { segments, shapes, mask, removed, tiny, maxGap, gapTooBig: g > maxGap, boxes, box: boxes[0] || null };
}

// Gap limits, in zone px. They scale with the zone's short edge: a 1080px
// short edge allows 6–40px. The gap is also never more than half the width
// of the pattern's smallest shape, so shapes can't be swallowed when the
// pattern is small (that cap never goes below the minimum).
export const GAP_MIN_1080 = 6, GAP_MAX_1080 = 40;
export function gapLimits(st) {
  const s = Math.min(st.W, st.H) / 1080;
  const min = Math.max(1, Math.round(GAP_MIN_1080 * s));
  const pat = preparePattern(st.pattern);
  const k = st.scale * Math.min(st.stretchX || 1, st.stretchY || 1);
  const shapeCap = Math.floor(pat.minShapeWidth * 0.5 * k);
  const max = Math.max(min, Math.min(Math.round(GAP_MAX_1080 * s), shapeCap));
  return { min, max };
}
export const gapLimit = st => gapLimits(st).max;

// Horizontal / vertical pattern lines (zone coordinates) – used for edge snapping.
export function axisLines(st, region) {
  const shapes = placeShapes(st, region);
  const xs = [], ys = [], vx = [], vy = [];
  const tol = 1e-6;
  for (const s of shapes) {
    const p = s.poly;
    for (let i = 0; i < p.length; i++) {
      const A = p[i], B = p[(i + 1) % p.length], Z = p[(i + p.length - 1) % p.length];
      // only real corners are snap points (not the many points along a curve)
      const t1 = Math.atan2(A[1] - Z[1], A[0] - Z[0]), t2 = Math.atan2(B[1] - A[1], B[0] - A[0]);
      let turn = Math.abs(t2 - t1); if (turn > Math.PI) turn = 2 * Math.PI - turn;
      if (turn > 0.26) { vx.push(A[0]); vy.push(A[1]); }
      const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      if (L < 1e-6) continue;
      if (Math.abs(B[1] - A[1]) / L < tol) ys.push((A[1] + B[1]) / 2);
      else if (Math.abs(B[0] - A[0]) / L < tol) xs.push((A[0] + B[0]) / 2);
    }
  }
  const uniq = arr => { arr.sort((a, b) => a - b); const o = []; for (const v of arr) if (!o.length || v - o[o.length - 1] > 1e-6) o.push(v); return o; };
  // xs/ys: vertical/horizontal pattern lines. vx/vy: corner points (where lines meet).
  return { xs: uniq(xs), ys: uniq(ys), vx: uniq(vx), vy: uniq(vy) };
}

// Rotations allowed for a pattern: multiples of 90° plus angles that make
// one of the pattern's own line directions horizontal or vertical.
// Rotations that give the same pattern (because the pattern is symmetric)
// are left out: e.g. a pattern that looks the same upside down only offers
// angles below 180°.
export function allowedRotations(pat) {
  const sym = pat.symmetry || 360;
  const set = new Set();
  const add = v => set.add(((Math.round(v * 1000) / 1000) % sym + sym) % sym);
  for (let k = 0; k < 4; k++) add(k * 90);
  for (const a of pat.lineAngles) for (let k = 0; k < 4; k++) add(-a + k * 90);
  const skip = pat.excludeRotations || [];
  return [...set].filter(v => !skip.some(x => Math.abs(x - v) < 1e-6)).sort((a, b) => a - b);
}
