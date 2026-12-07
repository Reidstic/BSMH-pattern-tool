// Random frame layouts on every pattern: reports any spot that should be a
// shape but has none (a shape lost when frames cut the pattern).
// Usage: node tools/fuzz-frames.mjs [seed] [count]
import { buildPattern, axisLines } from '../js/geometry.js';
import { PATTERNS as T } from '../js/patterns.js';
import { EXTRA_PATTERNS as E } from '../js/patterns-extra.js';
const P=[...T,...E]; const BASE = { 1: 3.6198, 2: 2.2291, 3: 1.5463, 4: 1.6512, 5: 2.8896, 6: 2.4768, 7: 1.8576, 8: 3.1, 9: 3.4, 10: 1.85 };
let seed=+process.argv[2]||1; const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
const pick=a=>a[Math.floor(rnd()*a.length)];
function inPoly([x,y],p){let c=false;for(let i=0,j=p.length-1;i<p.length;j=i++){const[a,b]=p[i],[d,e]=p[j];if((b>y)!==(e>y)&&x<(d-a)*(y-b)/(e-b)+a)c=!c}return c}
function dist([x,y],p){let d=1e9;for(let i=0;i<p.length;i++){const[a,b]=p[i],[c,e]=p[(i+1)%p.length];const dx=c-a,dy=e-b,L=dx*dx+dy*dy;const t=L?Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/L)):0;d=Math.min(d,Math.hypot(x-a-t*dx,y-b-t*dy))}return d}
const N=+process.argv[3]||300; let bad=0;
for(let it=0;it<N;it++){
  const n=1+Math.floor(rnd()*10), W=1920,H=1080, gap=6+Math.floor(rnd()*30);
  const st={pattern:P[n-1],W,H,gap,scale:BASE[n]*(0.6+rnd()*1.2),rotation:pick([0,0,45,90]),ox:rnd()*300,oy:rnd()*300};
  const h=gap/2, m=[h,h,W-h,H-h]; const L=axisLines(st,m);
  const xs=[...L.xs,m[0],m[2]].filter(v=>v>=m[0]-1e-6&&v<=m[2]+1e-6), ys=[...L.ys,m[1],m[3]].filter(v=>v>=m[1]-1e-6&&v<=m[3]+1e-6);
  if(xs.length<3||ys.length<3) continue;
  const boxes=[];
  for(let k=0;k<1+Math.floor(rnd()*3);k++){
    let x0=pick(xs),x1=pick(xs),y0=pick(ys),y1=pick(ys); if(x0>x1)[x0,x1]=[x1,x0]; if(y0>y1)[y0,y1]=[y1,y0];
    if(x1-x0<100||y1-y0<100) continue;
    const ov=boxes.some(b=>x0<b.x+b.w&&b.x<x1&&y0<b.y+b.h&&b.y<y1); if(ov) continue;
    boxes.push({x:x0,y:y0,w:x1-x0,h:y1-y0});
  }
  if(!boxes.length) continue;
  st.boxes=boxes; const r=buildPattern(st); const g=Math.max(0,gap);
  const lost=[];
  for(let i=1;i<48;i++)for(let j=1;j<27;j++){
    const p=[W*i/48,H*j/27];
    if(p[0]<m[0]+2*g||p[0]>m[2]-2*g||p[1]<m[1]+2*g||p[1]>m[3]-2*g) continue;
    if(boxes.some(b=>p[0]>b.x-2*g&&p[0]<b.x+b.w+2*g&&p[1]>b.y-2*g&&p[1]<b.y+b.h+2*g)) continue;
    let ok=false; for(const s of r.segments){ if(inPoly(p,s.poly)||dist(p,s.poly)<1.6*g){ok=true;break} }
    if(!ok) lost.push(p.map(Math.round));
  }
  if(lost.length>=2){bad++; if(bad<=6) console.log('LOST',JSON.stringify({it,n,gap,scale:st.scale,rotation:st.rotation,ox:st.ox,oy:st.oy,boxes}),lost.length,JSON.stringify(lost.slice(0,3)))}
}
console.log('bad',bad,'of',N);
