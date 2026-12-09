// Random layouts on every pattern (sizes, rotations, stretch, snapped and
// free frames): reports any point that is more than h from its cut shape's
// outline but not inside a drawn shape, i.e. a shape or part of one lost.
// Usage: node tools/fuzz-frames.mjs [seed] [count]
import { buildPattern, axisLines, allowedRotations, boxRect } from '../js/geometry.js';
import { PATTERNS as T } from '../js/patterns.js';
import { EXTRA_PATTERNS as E } from '../js/patterns-extra.js';
const P=[...T,...E]; const BASE = { 1: 3.6198, 2: 2.2291, 3: 1.5463, 4: 1.6512, 5: 2.8896, 6: 2.4768, 7: 1.8576, 8: 3.1, 9: 3.4, 10: 1.85 };
let seed=+process.argv[2]||1; const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
const pick=a=>a[Math.floor(rnd()*a.length)];
function inPoly([x,y],p){let c=false;for(let i=0,j=p.length-1;i<p.length;j=i++){const[a,b]=p[i],[d,e]=p[j];if((b>y)!==(e>y)&&x<(d-a)*(y-b)/(e-b)+a)c=!c}return c}
function dist([x,y],p){let d=1e9;for(let i=0;i<p.length;i++){const[a,b]=p[i],[c,e]=p[(i+1)%p.length];const dx=c-a,dy=e-b,L=dx*dx+dy*dy;const t=L?Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/L)):0;d=Math.min(d,Math.hypot(x-a-t*dx,y-b-t*dy))}return d}
const N=+process.argv[3]||300; let bad=0, runs=0;
const sizes=[[1920,1080],[1080,1080],[1080,1920],[612,792],[792,612],[1200,628],[2550,3300],[300,250]];
for(let it=0;it<N;it++){
  const n=1+Math.floor(rnd()*10); const [W,H]=pick(sizes); const k=Math.min(W,H)/1080;
  const gap=(6+rnd()*30)*k;
  let rots=[0]; try{rots=allowedRotations(P[n-1])}catch(e){}
  const st={pattern:P[n-1],W,H,gap,scale:BASE[n]*(0.5+rnd()*1.5)*k,rotation:pick(rots),ox:rnd()*500,oy:rnd()*500};
  if(rnd()<0.3){st.stretchX=1+(rnd()-.5)*0.2; st.stretchY=1+(rnd()-.5)*0.2;}
  const h=gap/2, m=[h,h,W-h,H-h];
  const boxes=[]; const mode=rnd();
  if(mode>0.15){
    const L=axisLines(st,m);
    const xs=[...L.xs,m[0],m[2]].filter(v=>v>=m[0]-1e-6&&v<=m[2]+1e-6), ys=[...L.ys,m[1],m[3]].filter(v=>v>=m[1]-1e-6&&v<=m[3]+1e-6);
    for(let q=0;q<1+Math.floor(rnd()*4);q++){
      const snap=rnd()<0.75;
      let x0,x1,y0,y1;
      if(snap&&xs.length>2&&ys.length>2){x0=pick(xs);x1=pick(xs);y0=pick(ys);y1=pick(ys)}
      else {x0=m[0]+rnd()*(m[2]-m[0]);x1=m[0]+rnd()*(m[2]-m[0]);y0=m[1]+rnd()*(m[3]-m[1]);y1=m[1]+rnd()*(m[3]-m[1])}
      if(x0>x1)[x0,x1]=[x1,x0]; if(y0>y1)[y0,y1]=[y1,y0];
      if(x1-x0<60*k||y1-y0<60*k) continue;
      if(boxes.some(b=>x0<b.x+b.w&&b.x<x1&&y0<b.y+b.h&&b.y<y1)) continue;
      boxes.push({x:x0,y:y0,w:x1-x0,h:y1-y0});
    }
  }
  st.boxes=boxes; runs++;
  let r; try{ r=buildPattern(st);}catch(e){console.log('THROW',n,String(e).slice(0,100));bad++;continue}
  const g=gap, lost=[]; const brs=boxes.map(b=>boxRect(b,m));
  const edgeD=(p,poly)=>dist(p,poly);
  for(let i=1;i<60;i++)for(let j=1;j<60;j++){
    const p=[W*i/60,H*j/60];
    const sh=r.shapes.find(s=>inPoly(p,s.poly)); if(!sh) continue;
    let d=Math.min(edgeD(p,sh.poly), p[0]-m[0], m[2]-p[0], p[1]-m[1], m[3]-p[1]);
    let inFrame=false;
    for(const br of brs){ if(!br) continue; if(p[0]>br[0]&&p[0]<br[2]&&p[1]>br[1]&&p[1]<br[3]){inFrame=true;break}
      d=Math.min(d, edgeD(p,[[br[0],br[1]],[br[2],br[1]],[br[2],br[3]],[br[0],br[3]]])); }
    if(inFrame||d<=g/2+Math.max(0.5*g,1)) continue;
    if(!r.segments.some(s=>s.shapeId===sh.id&&inPoly(p,s.poly))) lost.push(p.map(Math.round).concat(sh.id));
  }
  if(lost.length>=1){bad++; if(bad<=8) console.log('LOST',JSON.stringify({n,W,H,gap,scale:st.scale,rotation:st.rotation,ox:st.ox,oy:st.oy,sx:st.stretchX,sy:st.stretchY,boxes}),lost.length,JSON.stringify(lost.slice(0,2)))}
}
console.log('bad',bad,'of',runs);
