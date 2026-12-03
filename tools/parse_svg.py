import re,sys,math,json
def parse(path):
    s=open(path).read()
    polys=[]
    for m in re.finditer(r'<polygon[^>]*points="([^"]+)"',s):
        nums=list(map(float,m.group(1).split()))
        polys.append([(nums[i],nums[i+1]) for i in range(0,len(nums),2)])
    for m in re.finditer(r'<rect([^>]*)/>',s):
        a=dict(re.findall(r'(\w+)="([^"]+)"',m.group(1)))
        x,y,w,h=[float(a[k]) for k in ('x','y','width','height')]
        pts=[(x,y),(x+w,y),(x+w,y+h),(x,y+h)]
        if 'transform' in a:
            t=a['transform'];M=[1,0,0,1,0,0]
            for op,args in re.findall(r'(\w+)\(([^)]*)\)',t):
                v=list(map(float,args.replace(',',' ').split()))
                if op=='translate': N=[1,0,0,1,v[0],v[1] if len(v)>1 else 0]
                elif op=='rotate':
                    r=math.radians(v[0]);c,s_=math.cos(r),math.sin(r);N=[c,s_,-s_,c,0,0]
                    if len(v)==3: raise Exception
                a1,b1,c1,d1,e1,f1=M;a2,b2,c2,d2,e2,f2=N
                M=[a1*a2+c1*b2,b1*a2+d1*b2,a1*c2+c1*d2,b1*c2+d1*d2,a1*e2+c1*f2+e1,b1*e2+d1*f2+f1]
            pts=[(M[0]*px+M[2]*py+M[4],M[1]*px+M[3]*py+M[5]) for px,py in pts]
        polys.append(pts)
    return polys
if __name__=='__main__':
    P=parse(sys.argv[1])
    xs=[p[0] for q in P for p in q];ys=[p[1] for q in P for p in q]
    print(len(P),'bbox',min(xs),min(ys),max(xs),max(ys))
    angs=set()
    for q in P:
        for i in range(len(q)):
            a,b=q[i],q[(i+1)%len(q)]
            if math.dist(a,b)<1e-3: continue
            ang=round(math.degrees(math.atan2(b[1]-a[1],b[0]-a[0]))%180,1)
            angs.add(ang)
    print('angles',sorted(angs))
