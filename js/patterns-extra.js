// Patterns 08–10, built from geometry rather than traced artwork.
// Same format as patterns.js: each layer repeats its polys at i*a + j*b.
// Units: one cell = 100. Curves are drawn as short straight segments; the
// engine treats only real corners (sharp turns) as snap points.

const S = 100;
const sc = p => p.map(([x, y]) => [x * S, y * S]);
const arc = (cx, cy, r, a0, a1, n = 24) => Array.from({ length: n + 1 }, (_, i) => {
  const t = a0 + (a1 - a0) * i / n;
  return [cx + r * Math.cos(t), cy + r * Math.sin(t)];
});

// 08 · Octagon & Square: the classic truncated-square tiling (cathedral
// floors, leaded glass). Regular octagons with small squares turned 45°.
const e = 1 / (1 + Math.SQRT2), h = e / 2, q = 0.5 - h;
const octagon = [[0.5, -h], [0.5, h], [h, 0.5], [-h, 0.5], [-0.5, h], [-0.5, -h], [-h, -0.5], [h, -0.5]];
const square = [[0.5, 0.5 - q], [0.5 + q, 0.5], [0.5, 0.5 + q], [0.5 - q, 0.5]];

// 09 · Orange Peel: overlapping circles on a square grid, giving lenses and
// curved four-point stars (a traditional leaded-glass / quilt pattern).
const R = Math.SQRT1_2, PI = Math.PI;
const star = [[1, 0, 1.25, 0.75], [0, 1, 1.75, 1.25], [-1, 0, 2.25, 1.75], [0, -1, 2.75, 2.25]]
  .flatMap(([cx, cy, a0, a1]) => arc(cx, cy, R, a0 * PI, a1 * PI).slice(0, -1));
const lens = [...arc(0, 0, R, -0.25 * PI, 0.25 * PI).slice(0, -1), ...arc(1, 0, R, 0.75 * PI, 1.25 * PI).slice(0, -1)];
const turn = p => p.map(([x, y]) => [y, x]);
// Exact gap outlines (pattern units, t = half the gap): a lens is the overlap
// of two discs, so its outline uses radius R − t; a star is what's left
// outside four discs, so its outline uses radius R + t.
function lensInset(t) {
  const r = R * S - t, y0 = Math.sqrt(Math.max(0, r * r - (S / 2) ** 2));
  if (y0 < 1e-6) return null;
  const b = Math.atan2(y0, S / 2);
  return [...arc(0, 0, r, -b, b).slice(0, -1), ...arc(S, 0, r, PI - b, PI + b).slice(0, -1)];
}
function starInset(t) {
  const r = R * S + t, u = (S - Math.sqrt(2 * r * r - S * S)) / 2;
  if (u < 1e-6) return null;
  const a = Math.atan2(u, S - u);
  return [[S, 0, PI], [0, -S, PI / 2], [-S, 0, 0], [0, S, -PI / 2]]
    .flatMap(([cx, cy, base]) => arc(cx, cy, r, base - a, base + a).slice(0, -1));
}

// 10 · Crosses: Greek crosses that tile with no other shape (Roman and
// cathedral floor mosaics).
const cross = [[-0.5, -1.5], [0.5, -1.5], [0.5, -0.5], [1.5, -0.5], [1.5, 0.5], [0.5, 0.5], [0.5, 1.5], [-0.5, 1.5], [-0.5, 0.5], [-1.5, 0.5], [-1.5, -0.5], [-0.5, -0.5]];

export const EXTRA_PATTERNS = [
  { id: 'p08', num: 8, name: 'Octagon & Square', lineAngles: [0, 45, 90, 135], symmetry: 90, anchor: [0, 0],
    layers: [{ polys: [sc(octagon), sc(square)], a: [S, 0], b: [0, S], j: [null, null] }] },
  { id: 'p09', num: 9, name: 'Orange Peel', lineAngles: [45, 135], symmetry: 90, anchor: [0, 0], curved: true,
    layers: [{ polys: [sc(star), sc(lens), sc(turn(lens))], a: [S, 0], b: [0, S], j: [null, null],
      insetPolys: t => [starInset(t), lensInset(t), (q => q && turn(q))(lensInset(t))] }] },
  { id: 'p10', num: 10, name: 'Crosses', lineAngles: [0, 90], symmetry: 90, anchor: [0, 0],
    layers: [{ polys: [sc(cross)], a: [2 * S, S], b: [-S, 2 * S], j: [null, null] }] },
];
