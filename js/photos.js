// Photos inside pattern shapes: storage (this browser), placement maths and
// export preparation. A photo covers its shapes completely ("cover" fit); the
// user can zoom in and move it, but never so far that a shape shows a gap.

import { signedArea } from './geometry.js';

// ---------------- storage ----------------
// Image files live in IndexedDB; the list of photos (which shapes, zoom,
// position, focus point) is small and lives in localStorage.
const DB = 'bsmh-pattern-studio', STORE = 'photos', META = 'bsmh-photos';
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(STORE, mode), st = t.objectStore(STORE);
    const r = fn(st);
    t.oncomplete = () => res(r && r.result);
    t.onerror = () => rej(t.error);
  });
}
export const putFile = (id, rec) => tx('readwrite', st => st.put(rec, id));
const getFile = id => tx('readonly', st => st.get(id));
const allKeys = () => tx('readonly', st => st.getAllKeys());
const delFile = id => tx('readwrite', st => st.delete(id));

export function loadMeta() {
  try {
    const v = JSON.parse(localStorage.getItem(META) || '[]');
    if (!Array.isArray(v)) return [];
    // 0.3.0 stored one focus point as fx/fy; now up to three in `focus`
    return v.map(({ fx, fy, ...p }) => ({ ...p, focus: p.focus || (fx != null ? [[fx, fy]] : []) }));
  } catch { return []; }
}
export function saveMeta(photos) {
  try { localStorage.setItem(META, JSON.stringify(photos)); } catch { /* private mode / full */ }
}

// Decoded images, by photo file id: { url, img, w, h, name }
export const FILES = new Map();

function decode(blob) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => res({ url, img, w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('unreadable')); };
    img.src = url;
  });
}

// Read a dropped / chosen file, store it, return its file id.
export async function addFile(file) {
  const d = await decode(file);
  const fid = 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  FILES.set(fid, { ...d, name: file.name || 'Photo' });
  try { await putFile(fid, { blob: file, name: file.name || 'Photo' }); } catch { /* still usable this session */ }
  return fid;
}

// Load the stored files the photo list refers to; forget the rest.
export async function loadFiles(photos) {
  const want = new Set(photos.map(p => p.fid));
  let keys = [];
  try { keys = await allKeys(); } catch { return; }
  for (const k of keys) {
    if (!want.has(k)) { delFile(k).catch(() => {}); continue; }
    try {
      const rec = await getFile(k);
      if (rec && rec.blob) FILES.set(k, { ...(await decode(rec.blob)), name: rec.name || 'Photo' });
    } catch { /* skip unreadable */ }
  }
}

// ---------------- geometry ----------------
const bboxOf = polys => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};
export function centroid(p) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length], c = x0 * y1 - x1 * y0;
    a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
  }
  return Math.abs(a) < 1e-9 ? p[0] : [cx / (3 * a), cy / (3 * a)];
}
export function inPoly([x, y], p) {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function distToPoly([x, y], p) {
  let d = Infinity;
  for (let i = 0; i < p.length; i++) {
    const [ax, ay] = p[i], [bx, by] = p[(i + 1) % p.length];
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
    d = Math.min(d, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return d;
}

// Where a photo sits, given the finished segments of its shapes.
// Returns null when none of its shapes are in the zone.
export function place(photo, segments) {
  const f = FILES.get(photo.fid);
  const segs = segments.filter(s => photo.shapes.includes(s.shapeId));
  if (!f || !segs.length) return null;
  const B = bboxOf(segs.map(s => s.poly));
  // anchor: the middle of the biggest shape, where the chosen point of the
  // photo (its focus point, or its centre) is placed
  let big = segs[0], bigA = -1;
  for (const s of segs) { const a = Math.abs(signedArea(s.poly)); if (a > bigA) { bigA = a; big = s; } }
  const A = centroid(big.poly);
  const s0 = Math.max(B.w / f.w, B.h / f.h), s = s0 * Math.max(1, photo.zoom || 1);
  const w = f.w * s, h = f.h * s;
  const clampX = X => Math.min(B.x, Math.max(B.x + B.w - w, X));
  const clampY = Y => Math.min(B.y, Math.max(B.y + B.h - h, Y));
  const X = clampX(A[0] - (photo.ax ?? 0.5) * w), Y = clampY(A[1] - (photo.ay ?? 0.5) * h);
  return { B, A, X, Y, w, h, s, segs, file: f, clampX, clampY };
}
// The anchor values that put the photo at (X, Y), after clamping.
export const anchorFor = (pl, X, Y) => ({ ax: (pl.A[0] - pl.clampX(X)) / pl.w, ay: (pl.A[1] - pl.clampY(Y)) / pl.h });

export const MAX_FOCUS = 3;

// How comfortably a zone point sits inside the photo's shapes: its distance to
// the edge of the shape holding it, relative to that shape's size (0.12 or
// more is comfortable). Negative when it falls in a gap or outside.
function clearance(F, segs) {
  let best = -Infinity;
  for (const sg of segs) {
    const b = bboxOf([sg.poly]), size = Math.max(1e-6, Math.min(b.w, b.h));
    const d = distToPoly(F, sg.poly) / size;
    best = Math.max(best, inPoly(F, sg.poly) ? d : -d);
  }
  return best;
}
const focusAt = (pl, [fx, fy], X = pl.X, Y = pl.Y) => [X + fx * pl.w, Y + fy * pl.h];

// Move the photo (zoom unchanged) so its focus points sit as comfortably as
// possible inside the shapes: the worst-placed point gets the most room.
export function frame(photo, segments) {
  const pl = place(photo, segments);
  const pts = photo.focus || [];
  if (!pl || !pts.length) return null;
  const x0 = pl.B.x + pl.B.w - pl.w, x1 = pl.B.x, y0 = pl.B.y + pl.B.h - pl.h, y1 = pl.B.y;
  const score = (X, Y) => {
    let m = Infinity;
    for (const f of pts) m = Math.min(m, Math.min(0.2, clearance(focusAt(pl, f, X, Y), pl.segs)));
    // prefer staying close to where it is, and the points near the middle
    return m - 0.002 * Math.hypot((X - pl.X) / pl.w, (Y - pl.Y) / pl.h);
  };
  let best = [pl.X, pl.Y], bs = score(pl.X, pl.Y);
  const search = (ax, bx, ay, by, n) => {
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
      const X = ax + (bx - ax) * i / n, Y = ay + (by - ay) * j / n, v = score(X, Y);
      if (v > bs) { bs = v; best = [X, Y]; }
    }
  };
  search(x0, x1, y0, y1, 30);
  const dx = (x1 - x0) / 30, dy = (y1 - y0) / 30;
  search(Math.max(x0, best[0] - dx), Math.min(x1, best[0] + dx), Math.max(y0, best[1] - dy), Math.min(y1, best[1] + dy), 10);
  return anchorFor(pl, best[0], best[1]);
}

// Effective resolution of a placed photo. unit: 'px' or 'in'.
// Both are ppi: in Print, image pixels per printed inch; in Digital, on the
// usual 72 ppi screen basis (a photo shown at its real size is 72 ppi, at half
// size 144 ppi, which a 2x PNG needs to stay sharp).
export function resolution(pl, unit) {
  return { ppi: 72 / pl.s, ratio: 1 / pl.s };
}

// Things worth a second look. unit: 'px' or 'in' (engine units are points).
export function checks(photo, pl, unit) {
  const out = [];
  if (!pl) return out;
  const r = resolution(pl, unit);
  if (unit === 'in') {
    if (r.ppi < 150) out.push({ kind: 'res', text: `Low resolution: ${Math.round(r.ppi)} ppi at print size (aim for 300, at least 150)` });
  } else if (r.ppi < 72) out.push({ kind: 'res', text: `Low resolution: ${Math.round(r.ppi)} ppi (needs 72 for 1×, 144 for 2×), may look soft` });
  const pts = photo.focus || [];
  const many = pts.length > 1;
  pts.forEach((f, i) => {
    const c = clearance(focusAt(pl, f), pl.segs), name = many ? `Focus point ${i + 1}` : 'Focus point';
    if (c < 0) out.push({ kind: 'focus', i, text: pl.segs.length > 1 ? `${name} falls in a gap or outside the shapes` : `${name} is cropped out of the shape` });
    else if (c < 0.12) out.push({ kind: 'focus', i, text: `${name} is close to a shape edge — the crop may feel awkward` });
  });
  if (!pts.length && pl.segs.length > 1) out.push({ kind: 'nofocus', text: 'Spans several shapes — set a focus point so gaps can be checked' });
  return out;
}

// ---------------- export ----------------
// Crop each photo to its shapes' bounding box and encode it as JPEG, at no
// more pixels than the export needs. pxPerUnit: output pixels per engine unit.
export async function prepare(placements, pxPerUnit) {
  const out = [];
  for (const pl of placements) {
    const { B, X, Y, s, file } = pl;
    const sx = (B.x - X) / s, sy = (B.y - Y) / s, sw = B.w / s, sh = B.h / s;
    const k = Math.min(1, (B.w * pxPerUnit) / sw);          // never upscale
    const cw = Math.max(1, Math.round(sw * k)), ch = Math.max(1, Math.round(sh * k));
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, ch);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(file.img, sx, sy, sw, sh, 0, 0, cw, ch);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    out.push({ x: B.x, y: B.y, w: B.w, h: B.h, pw: cw, ph: ch, jpeg: bytes, dataURL: 'data:image/jpeg;base64,' + btoa(bin), clip: pl.segs.map(sg => sg.d), canvas: c });
  }
  return out;
}
