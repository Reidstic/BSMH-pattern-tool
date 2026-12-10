// Random layouts on patterns with inside corners (03 with frames, 04, 10):
// counts inside corners drawn at the small radius h instead of h + g.
// A handful is expected (real steps too short for the big radius).
// Usage: node tools/check-corners.mjs [seed]
import * as G from '../js/geometry.js';
import { PATTERNS as T } from '../js/patterns.js';
import { EXTRA_PATTERNS as E } from '../js/patterns-extra.js';
const P=[...T,...E]; const BASE={3:1.5463,4:1.6512,10:1.85};
let seed=+process.argv[2]||7; const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
let miss=0,tot=0,shown=0;
for (const n of [3,4,10]) for (let i=0;i<150;i++) {
  const gap=6+Math.round(rnd()*30), h=gap/2, R=(h+gap);
  const boxes = rnd()<0.5?[{x:200+rnd()*600,y:100+rnd()*300,w:300+rnd()*400,h:200+rnd()*300}]:[];
  const st={pattern:P[n-1],W:1920,H:1080,gap,scale:BASE[n]*(0.6+rnd()*1.2),rotation:0,ox:rnd()*300,oy:rnd()*300,boxes};
  const r=G.buildPattern(st);
  for(const s of r.segments){
    const sgn=Math.sign(G.signedArea(s.poly));
    for(const m of s.d.matchAll(/A([\d.]+) [\d.]+ 0 0 ([01])/g)){
      const concave=((m[2]==='1')?1:-1)*sgn<0; if(!concave) continue; tot++;
      if(Math.abs(+m[1]-h)<0.002){ miss++; if(shown++<2) console.log('MISS',JSON.stringify({n,gap,scale:st.scale,ox:st.ox,oy:st.oy,boxes}), s.id); }
    }
  }
}
console.log('inside corners',tot,'at small radius',miss);
