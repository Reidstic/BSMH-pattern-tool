import json,math,sys,glob,os
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from parse_svg import parse
from concave import clean
def area(q): return 0.5*sum(q[i-1][0]*q[i][1]-q[i][0]*q[i-1][1] for i in range(len(q)))
def cen(q):
    A=area(q);cx=cy=0
    for i in range(len(q)):
        x0,y0=q[i-1];x1,y1=q[i];c=x0*y1-x1*y0;cx+=(x0+x1)*c;cy+=(y0+y1)*c
    return (cx/(6*A),cy/(6*A))
def pip(p,q):
    x,y=p;ins=False
    for i in range(len(q)):
        x0,y0=q[i-1];x1,y1=q[i]
        if (y0>y)!=(y1>y) and x<x0+(y-y0)*(x1-x0)/(y1-y0): ins=not ins
    return ins
def load(n):
    P=[clean(q) for q in parse(os.path.join(ROOT,'reference',f'BSMH_Pattern_0{n}.svg'))]
    return [q if area(q)>0 else q[::-1] for q in P]
def frac(p,a,b):
    det=a[0]*b[1]-a[1]*b[0];x,y=p
    return ((x*b[1]-y*b[0])/det,(a[0]*y-a[1]*x)/det)
def tr(q,dx,dy): return [(x+dx,y+dy) for x,y in q]
def sig(q): return tuple(sorted((round(x*2),round(y*2)) for x,y in q))
def lattice_reps(P,a,b,band=False):
    cands={}
    for q in P:
        c=cen(q)
        if band:
            u=c[0]/a[0];iu=math.floor(u+1e-4);iv=0
        else:
            u,v=frac(c,a,b);iu=math.floor(u+1e-4);iv=math.floor(v+1e-4)
        r=tr(q,-iu*a[0]-iv*b[0],-iu*a[1]-iv*b[1]);s=sig(r)
        cands.setdefault(s,[r,0]);cands[s][1]+=1
    order=sorted(cands.values(),key=lambda e:(-e[1],-abs(area(e[0]))))
    acc=[]
    for r,cnt in order:
        c=cen(r);ok=True
        for o in acc:
            for i in range(-2,3):
                for j in (range(-2,3) if not band else [0]):
                    t=tr(o,i*a[0]+j*b[0],i*a[1]+j*b[1])
                    if pip(c,t) or pip(cen(t),r): ok=False
        if ok: acc.append(r)
    return acc
def r4(q): return [[round(x,4),round(y,4)] for x,y in q]
S3=math.sqrt(3)
out={}
for n in [1,2,3,5,6,7]:
    P=load(n)
    if n in (1,3):
        ys=[p[1] for q in P for p in q];H=max(ys)-min(ys)
        ax={1:256.0,3:None}[n]
        if ax is None:
            xs=sorted(set(round(p[0],2) for q in P for p in q))
            ax=348.72058815  # measured average period
        a=(ax,0.0);b=(0.0,H if n==3 else 1024/S3)
        reps=lattice_reps(P,a,b,band=True)
    else:
        a,b={2:((192,0),(96,96)),5:((864/7,0),(432/7,1296/7)),6:((72*S3,0),(36*S3,108)),7:((432,0),(0,432))}[n]
        reps=lattice_reps(P,a,b)
    tot=sum(abs(area(q)) for q in reps);cell=abs(a[0]*b[1]-a[1]*b[0])
    print(n,len(reps),'area',round(tot,2),'cell',round(cell,2))
    # center on 960,540
    reps=[tr(q,-960,-540) for q in reps]
    out[n]=dict(layers=[dict(polys=[r4(q) for q in reps],a=list(a),b=list(b),j=[None,None])])
# pattern 4 special
P=load(4)
def sel(ymin,ymax,xmin,xmax): return [q for q in P if ymin<=cen(q)[1]<ymax and xmin<=cen(q)[0]<xmax]
core=sel(340,740.0001,520,952);up=sel(240,340,636,1068);dn=sel(740.0001,840,636,1068)
print(4,'core',len(core),round(sum(area(q) for q in core)),'expected',432*432,'up',len(up),round(sum(area(q) for q in up)),'dn',len(dn),round(sum(area(q) for q in dn)))
out[4]=dict(layers=[
  dict(polys=[r4(tr(q,-960,-540)) for q in core],a=[432,0],b=[0,0],j=[0,0]),
  dict(polys=[r4(tr(q,-960,-540)) for q in up],a=[432,0],b=[216,-108],j=[0,None]),
  dict(polys=[r4(tr(q,-960,-540)) for q in dn],a=[432,0],b=[216,108],j=[0,None])])
json.dump(out,open(os.path.join(ROOT,'tools','patterns.json'),'w'))
print('wrote tools/patterns.json — run tools/make_js.py to regenerate js/patterns.js')
