"""Turn tools/patterns.json into js/patterns.js (names + allowed line angles)."""
import json, math, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = json.load(open(os.path.join(ROOT, 'tools', 'patterns.json')))
NAMES = {'1': 'Hexagon Band', '2': 'Arrow Diamonds', '3': 'Hexagon Lattice', '4': 'Woven Diamonds',
         '5': 'Diamond Columns', '6': 'Harlequin', '7': 'Star Quilt'}
# Default centre point for each pattern (pattern units). Pattern 01 centres on a hexagon.
ANCHOR = {'1': [128, 0]}
pats = []
for k in sorted(D, key=int):
    angs = set()
    for L in D[k]['layers']:
        for q in L['polys']:
            for i in range(len(q)):
                (x0, y0), (x1, y1) = q[i - 1], q[i]
                if math.hypot(x1 - x0, y1 - y0) < 1: continue
                angs.add(round(math.degrees(math.atan2(y1 - y0, x1 - x0))) % 180)
    pats.append(dict(id=f'p{int(k):02d}', num=int(k), name=NAMES[k], lineAngles=sorted(angs), symmetry=D[k].get('symmetry', 360), anchor=ANCHOR.get(k, [0, 0]), layers=D[k]['layers']))
js = ('// Generated from the BSMH foundational pattern SVGs (tools/build_patterns.py + tools/make_js.py).\n'
      '// Units match the original 1920 x 1080 artboards; (0,0) is the artboard centre.\n'
      '// Each layer repeats its polygons at i*a + j*b for every integer i and for j in [j0, j1]\n'
      '// (null = unbounded).\n'
      'export const PATTERNS = ' + json.dumps(pats, separators=(',', ':')) + ';\n')
open(os.path.join(ROOT, 'js', 'patterns.js'), 'w').write(js)
print('wrote js/patterns.js')
