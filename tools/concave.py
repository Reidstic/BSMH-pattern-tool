import sys,math
import os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from parse_svg import parse
def clean(q):
    out=[]
    for p in q:
        if not out or math.dist(p,out[-1])>0.05: out.append(p)
    if math.dist(out[0],out[-1])<0.05: out.pop()
    # remove collinear
    changed=True
    while changed and len(out)>3:
        changed=False
        for i in range(len(out)):
            a,b,c=out[i-1],out[i],out[(i+1)%len(out)]
            cr=(b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0])
            if abs(cr)<0.05*math.dist(a,c): out.pop(i);changed=True;break
    return out
for path in sys.argv[1:]:
    P=[clean(q) for q in parse(path)]
    nc=0;ex=None
    for q in P:
        s=[]
        for i in range(len(q)):
            a,b,c=q[i-1],q[i],q[(i+1)%len(q)]
            s.append((b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]))
        if not(all(x>0 for x in s) or all(x<0 for x in s)): nc+=1;ex=[(round(x),round(y)) for x,y in q]
    print(path[-6:-4],len(P),'concave',nc,ex)
