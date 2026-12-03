"""Find which rotations of each pattern are identical to the unrotated pattern
(up to a shift). Rotations that differ by such an angle give the same set of
possible crops, so the tool only offers one of them.

Writes 'symmetry' (smallest rotation, in degrees, that maps the pattern onto
itself; 360 = none) into tools/patterns.json."""
import json, math, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = os.path.join(ROOT, 'tools', 'patterns.json')
D = json.load(open(P))

def tiles(p, R):
    out = []
    for L in p['layers']:
        a, b = L['a'], L['b']; j0, j1 = L['j']
        hasb = abs(b[0]) + abs(b[1]) > 0
        js = [0] if not hasb else range(-40 if j0 is None else j0, 41 if j1 is None else min(j1, 40) + 1)
        for j in js:
            for i in range(-40, 41):
                dx, dy = i * a[0] + j * b[0], i * a[1] + j * b[1]
                for q in L['polys']:
                    c = (sum(x for x, _ in q) / len(q) + dx, sum(y for _, y in q) / len(q) + dy)
                    if abs(c[0]) < R and abs(c[1]) < R:
                        out.append([(x + dx, y + dy) for x, y in q])
    return out

def cen(q): return (sum(x for x, _ in q) / len(q), sum(y for _, y in q) / len(q))
def shape_key(q):
    c = cen(q)
    return tuple(sorted((round(x - c[0], 1), round(y - c[1], 1)) for x, y in q))

for k, p in D.items():
    T = tiles(p, 2400)
    index = {}
    for q in T:
        c = cen(q); index[(round(c[0], 1), round(c[1], 1), shape_key(q))] = 1
    keyset = {}
    for q in T: keyset.setdefault(shape_key(q), []).append(cen(q))
    found = 360
    for deg in sorted(set(list(range(15, 360, 15)) + [40, 50, 130, 140, 220, 230, 310, 320])):
        th = math.radians(deg); cs, sn = math.cos(th), math.sin(th)
        rot = lambda q: [(cs * x - sn * y, sn * x + cs * y) for x, y in q]
        inner = [rot(q) for q in T if math.hypot(*cen(q)) < 700]
        if not inner: continue
        q0 = inner[0]; c0 = cen(q0); k0 = shape_key(q0)
        ok = False
        for c in keyset.get(k0, []):
            t = (c[0] - c0[0], c[1] - c0[1])
            good = True
            for q in inner:
                qq = [(x + t[0], y + t[1]) for x, y in q]
                cc = cen(qq)
                if (round(cc[0], 1), round(cc[1], 1), shape_key(qq)) not in index:
                    good = False; break
            if good: ok = True; break
        if ok: found = deg; break
    p['symmetry'] = found
    print(k, 'smallest self-matching rotation:', found)
json.dump(D, open(P, 'w'))
