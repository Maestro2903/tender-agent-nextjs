"""
Builds the product models in public/kb/models, each fitted to its size in catalogue.json. Needs Blender 5.

  git clone --depth 1 https://github.com/henry-luo/polyinterior
  POLYINTERIOR=$PWD/polyinterior blender -b --factory-startup --python scripts/models/build.py -- [product id ...]
"""
import os,sys; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from lib import *
# x across, y back (front is -y), z up; millimetres
def frame4(w,d,h,s=38,m='grey',inset=20,rail=60,low=None):
    X,Y=w/2-inset-s/2,d/2-inset-s/2
    for x in(-X,X):
        for y in(-Y,Y): leg(x,y,h,s,m)
        box(x,0,h-rail,s*.6,2*Y-s,rail-2,m,2)
        if low: box(x,0,low,s*.7,2*Y-s,s*.7,m,2)
    for y in(-Y,Y): box(0,y,h-rail,2*X-s,s*.6,rail-2,m,2)
    if low: box(0,Y,low,2*X-s,s*.7,s*.7,m,2)
    return X,Y
def ped(x,y,z,w,d,h,n,m='grey'):
    f=y-d/2; box(x,y,z,w,d,h,m,3); g=(h-8)/n
    for i in range(n):
        box(x,f-8,z+4+i*g+2,w-8,18,g-4,m,3); handle(x,f-16,z+4+i*g+g*.62,min(130,w*.4),False)
    lock(x+w/2-34,f-17,z+h-34)
def carcase(w,d,h,feet=80,m='white'):
    """a sheet steel cabinet body, open at the front"""
    t=18
    box(0,0,feet,w,d,t,m,3); box(0,0,h-t,w,d,t,m,3); box(0,d/2-3,feet+t,w-2,6,h-feet-2*t,m,0)
    for s in(-1,1): box(s*(w/2-t/2),0,feet+t-1,t,d,h-feet-2*t+2,m,3)
    if feet: box(0,12,0,w-24,d-40,feet,'dark',3)
def doors(w,d,h,feet=80,m='white',press=True,handles=True):
    f=-d/2; dw=(w-10)/2; dh=h-feet-12
    for s in(-1,1):
        x=s*(dw/2+1.5); box(x,f-9,feet+6,dw,18,dh,m,4,3)
        if press:
            for z0,hh in((feet+dh*.09,dh*.40),(feet+dh*.53,dh*.37)): box(x,f-18.5,z0,dw-110,4,hh,m,2,2)
        for z in(feet+dh*.12,feet+dh*.5,feet+dh*.88): cyl(s*(w/2-4),f-12,z,5,46,'steel',b=1,n=14)
    if handles: handle(18,f-18,h*.5-70,150); handle(-18,f-18,h*.5-70,150); lock(40,f-19,h*.5+110)
D={}
def P(f): D[f.__name__]=f; return f
@P
def school_classroom_desk_bench_set():
    top(0,190,735,1200,420,25,cr=30); box(0,190,610,1090,340,16,'laminate',2,edge='edge'); box(0,360,626,1090,16,109,'laminate',2,edge='edge')
    for s in(-1,1):
        x=s*545
        tube([(x,360,14),(x,360,720),(x,30,720),(x,30,14)],16,'blue',50); tube([(x,-190,14),(x,-190,430),(x,-400,430),(x,-430,740)],16,'blue',45); tube([(x,-400,14),(x,-400,425)],16,'blue')
        tube([(x,360,110),(x,-400,110)],14,'blue'); 
        for y in(360,30,-190,-400): cyl(x,y,0,19,22,'black')
        box(x-s*8,190,590,4,330,140,'blue',1)
    for y,z in((360,110),(-400,300),(30,560)): tube([(-545,y,z),(545,y,z)],13,'blue')
    top(0,-295,440,1200,290,22,cr=30); box(0,-428,650,1200,18,110,'laminate',6,edge='edge',rot=('X',-5)); 
    for i in range(4): tube([(-530,-220-i*45,350),(530,-220-i*45,350)],4,'steel',n=8)
@P
def school_teacher_desk():
    top(0,0,735,1200,600,25,cr=12)
    for y in(-255,255): leg(-555,y,735,40)
    box(-555,0,670,26,470,60,'grey',2); box(-555,0,120,26,470,26,'grey',2)
    box(-60,262,330,960,18,400,'laminate',2,edge='edge'); box(-90,-255,690,890,24,42,'grey',2)
    box(370,0,60,400,540,675,'grey',3); box(370,-278,560,392,18,168,'grey',3); handle(370,-287,655,130,False); lock(536,-288,700); box(370,-278,66,392,18,488,'grey',3); box(370,-287.5,130,270,4,350,'grey',2); handle(220,-287,330,120); lock(220,-288,300); [cyl(568,-280,z,5,40,'steel',n=14) for z in(120,450)]; box(370,0,0,360,480,60,'dark',3); grommet(-400,190,760)
@P
def school_library_table():
    top(0,0,722,1800,900,28,cr=70); X,Y=frame4(1800,900,722,50,'grey',70,70); box(0,0,650,1500,120,45,'grey',3)
    for x in(-X,X): box(x,0,150,30,2*Y-50,40,'grey',3)
    box(0,0,155,2*X-30,34,30,'grey',3); grommet(0,0,750)
def rackside(x,d,h,m='grey',t=30): box(x,0,0,t,d,h,m,4)
@P
def school_library_book_rack():
    w,d,h=900,350,1800
    for s in(-1,1): rackside(s*(w/2-15),d,h)
    box(0,d/2-5,70,w-58,6,h-80,'grey',0); box(0,-d/2+20,0,w-60,6,80,'dark',1); box(0,0,h-26,w-58,d-4,24,'grey',3)
    for i in range(5):
        z=80+i*338; box(0,0,z,w-60,d-12,5,'grey',1); box(0,-d/2+8,z-22,w-60,16,28,'grey',3)
        if i: box(-w/2+48,-20,z+5,3,d*.6,150,'dark',1)
    for s in(-1,1):
        for i in range(24): cyl(s*(w/2-31),-d/2+60,120+i*66,3.5,2,'black','x',0,10)
    label(0,-d/2+1,h-85+62,160,16)
@P
def school_polymer_sitting_arrangement():
    for s in(-1,1):
        x=s*520; tube([(x,-240,14),(x,-60,360),(x,60,360),(x,250,14)],19,'grey',60); cyl(x,-240,0,24,16,'black'); cyl(x,250,0,24,16,'black')
    box(0,0,360,1440,80,40,'grey',4)
    for i in(-1,0,1): shell(i*500,0,428,480)
def shell(x,y,z,w):
    """one moulded seat and back, a single curved sheet"""
    prof=[(-235,-34),(-222,-8),(-190,4),(-120,0),(-20,-10),(80,-12),(140,0),(176,34),(192,90),(206,180),(222,270),(238,352),(246,384)]; n=14; bm=bmesh.new(); g=[]
    for j,(py,pz) in enumerate(prof):
        row=[]; k=max(0,(j-9)/3); ww=w*(1-.10*k**2)
        for i in range(n+1):
            u=i/n*2-1; dish=abs(u)**3; up=26*dish if j<7 else 0; fw=-34*dish if j>=7 else 0
            row.append(bm.verts.new(((x+u*ww/2)*MM,(y+py+fw)*MM,(z+pz+up)*MM)))
        g.append(row)
    for j in range(len(g)-1):
        for i in range(n):
            if j in(9,) and i in(5,6,7,8): continue
            bm.faces.new((g[j][i],g[j][i+1],g[j+1][i+1],g[j+1][i]))
    o=put(bm,'shell',['poly'],180); o.modifiers.clear(); sd=o.modifiers.new('s','SUBSURF'); sd.levels=sd.render_levels=1; so=o.modifiers.new('t','SOLIDIFY'); so.thickness=6*MM; bv=o.modifiers.new('b','BEVEL'); bv.width=2*MM; bv.segments=2
    box(x,y,z-58,200,160,34,"grey",3)
@P
def hospital_fowler_bed():
    L=1010; 
    for s in(-1,1): box(s*440,0,470,40,1960,70,'white',4)
    for y in(-960,960): box(0,y,470,900,40,70,'white',4)
    for x in(-420,420):
        for y in(-900,900): box(x,y,140,45,45,340,'white',4); castor(x,y,140,125,brake=y<0,a=25 if x<0 else -25)
    for y in(-900,900): box(0,y,230,800,30,30,'white',3)
    def deck(y0,y1,piv=None,ang=0):
        r=('X',ang) if ang else None; at=(0,piv,560) if ang else None
        for s in(-1,1): box(s*405,(y0+y1)/2,545,30,y1-y0,25,'grey',2,rot=r,at=at)
        n=max(3,int((y1-y0)/95)); 
        for i in range(n): box(0,y0+(i+.5)*(y1-y0)/n,558,800,72,8,'grey',2,1,rot=r,at=at)
        cushion(0,(y0+y1)/2,568,850,y1-y0-4,95,'vinyl',26,rot=r,at=at)
    deck(-940,180); deck(180,930,180,38)
    for y,h in((-1000,900),(1000,1050)):
        tube([(-460,y,330),(-460,y,h-20),(460,y,h-20),(460,y,330)],19,'steel',110); box(0,y,540,860,20,h-640,'laminate',12,3,edge='edge')
    for s in(-1,1):
        x=s*478
        for z in(690,770,850): tube([(x,-560,z),(x,420,z)],8,'steel')
        for y in(-560,-235,95,420): tube([(x,y,500),(x,y,850)],9,'steel')
    for x in(-230,230): tube([(x,-960,500),(x,-1040,500),(x,-1040,440),(x,-1075,440)],8,'steel',14); cyl(x,-1075,440,13,60,'black','y')
@P
def hospital_bedside_locker():
    w,d,h=450,450,760
    box(0,8,90,w,d-20,h-125,'white',4); box(0,0,h-34,w+0,d,12,'steel',3)
    for s in(-1,1): box(s*(w/2-3),0,h-26,6,d,26,'steel',2)
    box(0,d/2-3,h-26,w,6,26,'steel',2)
    f=-d/2+18; box(0,f-6,h-190,w-14,18,145,'white',4); handle(0,f-15,h-110,130,False)
    box(0,f+1,h-330,w-40,4,128,'black',0); box(0,f-4,h-336,w-26,14,8,'white',2)
    box(0,f-6,98,w-14,18,315,'white',4); handle(w/2-60,f-15,260,110); lock(w/2-60,f-16,235)
    for i in(0,1): cyl(-w/2+5,f-9,150+i*190,5,40,'steel',n=14)
    for x in(-180,180):
        for y in(-170,175): castor(x,y,90,75,brake=y<0,a=20)
@P
def hospital_overbed_table():
    top(0,0,1015,900,420,22,cr=30); 
    for y in(-206,206): box(0,y,1037,840,8,13,'edge',3)
    box(330,0,70,70,60,480,'grey',5); box(330,0,540,48,40,430,'steel',4); box(330,0,520,84,74,34,'black',5); box(210,0,975,330,80,36,'grey',5); cyl(330,-60,600,16,40,'black','y')
    for y in(-215,215): box(-20,y,72,800,45,30,'grey',5); [castor(x,y,74,60,brake=x<0,a=20) for x in(-390,350)]
    box(330,0,72,60,430,30,'grey',5)
@P
def hospital_examination_couch():
    for x in(-275,275):
        for y in(-820,820): tube([(x,y,14),(x,y,640)],19,'white'); cyl(x,y,0,24,22,'black')
        tube([(x,-820,250),(x,820,250)],14,'white'); box(x,0,625,34,1840,40,'white',4)
    for y in(-820,820): tube([(-275,y,250),(275,y,250)],14,'white'); box(0,y,625,540,34,40,'white',4)
    box(0,0,262,520,1600,8,'white',2); 
    for x in(-262,262): box(x,0,262,6,1600,34,'white',2)
    cushion(0,-330,668,650,1240,85,'vinyl',26); cushion(0,615,668,650,640,85,'vinyl',26,rot=('X',14),at=(0,295,668)); tube([(-150,900,640),(-150,760,740)],9,'steel'); tube([(150,900,640),(150,760,740)],9,'steel')
    for z,y in((330,-700),(170,-840)): pass
    for x in(-190,190): tube([(x,-1010,12),(x,-1010,205),(x,-880,205)],11,'steel',30); tube([(x,-880,205),(x,-880,12)],11,'steel')
    box(0,-945,205,430,200,22,'black',6)
@P
def hospital_patient_trolley():
    for x in(-290,290):
        tube([(x,-900,640),(x,900,640)],17,'steel')
        for y in(-720,720): tube([(x,y,640),(x,y,165)],17,'steel'); castor(x,y,165,150,brake=y<0,a=25 if x<0 else -25)
        tube([(x,-720,300),(x,720,300)],13,'steel')
    for y in(-720,720): tube([(-290,y,300),(290,y,300)],13,'steel')
    for y in(-450,0,450): box(0,y,632,580,30,16,'steel',2)
    box(0,0,304,560,1420,6,'steel',1); box(0,0,652,640,1840,10,'grey',3); cushion(0,0,662,640,1840,70,'vinyl',24)
    for s in(-1,1):
        x=s*338
        tube([(x,-600,650),(x,-600,850),(x,600,850),(x,600,650)],11,'steel',70); tube([(x,-600,760),(x,600,760)],8,'steel')
        for y in(-300,0,300): tube([(x,y,650),(x,y,850)],7,'steel')
        for y in(-600,0,600): box(s*318,y,640,50,30,14,'steel',2)
    for y in(-1,1): tube([(-220,y*900,650),(-220,y*975,690),(220,y*975,690),(220,y*900,650)],12,'steel',40)
def starbase(R,z,cast=True,m='steel',D=50):
    cyl(0,0,z-8,34,60,m)
    for i in range(5):
        a=math.radians(90+72*i+18); c,s=math.cos(a),math.sin(a)
        o=box(R/2,0,z,R,34,24,m,7,3); o.data.transform(Matrix.Rotation(a,4,'Z'))
        if cast: castor(R*c,R*s,z+2,D,a=40*i)
        else: cyl(R*c,R*s,0,20,z+4,'black',b=4)
@P
def hospital_round_stool():
    starbase(215,60); cyl(0,0,110,25,240,'black'); cyl(0,0,340,14,200,'steel'); ring(0,0,210,170,9)
    for i in range(3): a=math.radians(120*i+30); tube([(24*math.cos(a),24*math.sin(a),210),(168*math.cos(a),168*math.sin(a),210)],7,'steel')
    cyl(0,0,205,31,24,'steel'); cyl(0,0,540,95,20,'dark'); cyl(0,0,556,185,16,'steel',n=48); cyl(0,0,570,190,80,'vinyl',b=28,n=56); tube([(0,0,532),(150,-60,532)],5,'steel'); cyl(150,-60,526,9,12,'black')
@P
def lab_stool():
    starbase(205,36,False,'steel'); cyl(0,0,80,25,280,'black'); cyl(0,0,350,14,230,'steel'); ring(0,0,230,165,9)
    for i in range(3): a=math.radians(120*i+30); tube([(24*math.cos(a),24*math.sin(a),230),(163*math.cos(a),163*math.sin(a),230)],7,'steel')
    cyl(0,0,225,31,24,'steel'); cyl(0,0,580,90,20,'dark'); cyl(0,0,598,180,34,'poly',b=12,n=56,r2=186); ring(0,0,630,160,8,'poly'); cyl(0,0,622,158,8,'poly',n=48); cyl(0,0,629,26,3,'dark')
@P
def hospital_medicine_trolley():
    X,Y=262,190
    for x in(-X,X):
        for y in(-Y,Y): tube([(x,y,110),(x,y,870)],12.5,'steel'); castor(x,y,110,100,brake=y<0,a=25 if x<0 else -25)
    for z in(200,790):
        box(0,0,z,2*X,2*Y,4,'steel',1)
        for y in(-Y,Y): box(0,y,z,2*X,3,30,'steel',1)
        for x in(-X,X): box(x,0,z,3,2*Y,30,'steel',1)
        for y in(-Y,Y): tube([(-X,y,z+72),(X,y,z+72)],6,'steel')
        for x in(-X,X): tube([(x,-Y,z+72),(x,Y,z+72)],6,'steel')
    tube([(X,-Y,860),(X+48,-Y,935),(X+48,Y,935),(X,Y,860)],12.5,'steel',40)
    for x in(-X,X):
        for y in(-Y,Y): cyl(x,y,868,13.5,8,'black')
@P
def hospital_patient_record_cabinet():
    carcase(900,450,1800); doors(900,450,1800,press=False)
    for s in(-1,1):
        for z in(1480,1080,680,320): label(s*225,-246,z,150,60)
@P
def office_steel_almirah():
    carcase(900,450,1980,100,'grey'); doors(900,450,1980,100,'grey')
    for s in(-1,1): louvre(s*222,-245,1842,150,5); louvre(s*222,-245,150,150,5)
@P
def lab_reagent_cabinet():
    w,d,h=900,500,1800; carcase(w,d,h); f=-d/2; dw=(w-10)/2; mid=640
    for z in(mid,960,1240,1500): box(0,0,z,w-40,d-40,16,'white',2)
    for z,b in((mid+16,9),(976,7),(1256,8)):
        for i in range(b):
            x=-360+i*720/(b-1); hh=[150,190,120,170][i%4]; r=[34,28,40][i%3]; cyl(x,40,z,r,hh,'edge' if i%2 else 'glass',b=8,n=24); cyl(x,40,z+hh,r*.5,26,'dark',n=20); box(x,40-r+1,z+35,r*1.1,3,hh*.4,'label',0)
    for s in(-1,1):
        x=s*(dw/2+1.5); z0,z1=mid+8,h-6
        for q in(-1,1): box(x+q*(dw/2-25),f-9,z0,50,18,z1-z0,'white',4)
        for z in(z0,z1-55): box(x,f-9,z,dw-60,18,55,'white',3)
        box(x,f-8,z0+50,dw-96,5,z1-z0-100,'glass',0); box(x,f-9,86,dw,18,mid-84,'white',4); louvre(x,f-19,140,200,6); louvre(x,f-19,mid-110,200,4)
        handle(s*24,f-18,1120,130); handle(s*24,f-18,400,130)
    lock(58,f-19,1290); lock(58,f-19,560); box(-225,f-19,330,130,3,110,'yellow',2); box(-225,f-21,345,14,2,52,'black',1); box(-225,f-21,408,14,2,14,'black',1); box(0,-6,98,w-46,d-50,40,'steel',3)
@P
def office_executive_table():
    top(0,0,725,1600,800,35,cr=16); box(-775,0,0,30,700,725,'laminate',2,edge='edge'); box(0,270,230,1520,20,495,'laminate',2,edge='edge'); ped(520,-20,70,460,620,655,3,'dark'); box(520,-20,0,420,560,70,'black',3); box(775,0,0,30,700,725,'laminate',2,edge='edge'); grommet(-500,250,760); grommet(200,250,760)
@P
def office_conference_table():
    for sx in(-1,1):
        for sy in(-1,1): top(sx*750.5,sy*325,722,1497,548,28,cr=60)
    box(0,0,724,2700,96,20,'dark',3); 
    for x in(-900,0,900): box(x,0,742,360,80,7,'black',2); [box(x+i*70,0,748,44,44,3,'grey',1) for i in(-2,-1,0,1,2)]
    box(0,0,640,2500,160,80,'dark',4)
    for x in(-1080,0,1080):
        for y in(-430,430): box(x,y,8,80,50,700,'dark',5); box(x,y,0,60,40,10,'black',1)
        box(x,0,670,60,860,50,'dark',4)
    for y in(-430,430): box(0,y,675,2160,40,45,'dark',4)
@P
def office_workstation_desk():
    for s in(-1,1): top(0,s*358,722,2400,680,28,cr=14); grommet(-700,s*90,750); grommet(700,s*90,750)
    for x in(-1150,1150):
        for y in(-640,640): leg(x,y,722,55,'dark')
        box(x,0,662,50,1230,55,'dark',4)
    for y in(-500,500): box(0,y,672,2250,45,45,'dark',4)
    box(0,0,770,2340,30,430,'panel',10,3); 
    for x in(-900,0,900): box(x,0,700,60,44,110,'steel',3)
    box(0,0,560,2000,200,4,'grey',1); [box(0,y,560,2000,4,70,'grey',1) for y in(-100,100)]; [box(x,0,560,20,204,165,'grey',2) for x in(-900,900)]
    ped(890,-330,60,400,520,560,3,'grey'); [castor(890+a,-330+b,62,45,a=20) for a in(-160,160) for b in(-210,210)]
@P
def office_library_shelving():
    w,d,h=1200,700,2100
    for s in(-1,1):
        x=s*(w/2-20); box(x,0,0,40,d,h,'grey',5); box(x+s*21,0,1250,3,300,200,'laminate',2); label(x+s*0,-d/2-1,1700,34,90); box(x,0,0,70,d+0,10,'dark',2)
    box(0,0,60,w-76,8,h-70,'grey',0); box(0,0,h-34,w-78,d-4,30,'grey',4)
    for s in(-1,1):
        box(0,s*(d/2-20),0,w-80,6,72,'dark',1)
        for i in range(6):
            z=74+i*326; box(0,s*(d/4),z,w-80,d/2-14,5,'grey',1); box(0,s*(d/2-10),z-20,w-80,14,26,'grey',3); box(-w/2+70,s*d/4,z+5,3,200,140,'dark',1)
def bedend(y,z0,z1,m='blue',bars=5,W=980):
    tube([(-W/2+18,y,14),(-W/2+18,y,z1-18),(W/2-18,y,z1-18),(W/2-18,y,14)],19,m,70); tube([(-W/2+18,y,z0),(W/2-18,y,z0)],14,m)
    for i in range(bars): x=-W/2+18+(i+1)*(W-36)/(bars+1); tube([(x,y,z0),(x,y,z1-18)],8,m)
    for x in(-W/2+18,W/2-18): cyl(x,y,0,23,20,'black')
def deckslats(z,m='blue',L=1920):
    for s in(-1,1): box(s*465,0,z-50,30,L,55,m,4)
    for i in range(17): box(0,-L/2+70+i*(L-140)/16,z-6,905,62,14,'laminate',4,2,edge='edge')
    box(0,0,z-46,34,L,34,m,3)
@P
def hostel_single_bed(): bedend(980,470,900); bedend(-980,330,600,bars=5); deckslats(420)
@P
def hostel_bunk_bed():
    for y in(-980,980):
        for s in(-1,1): tube([(s*472,y,14),(s*472,y,1732)],19,'blue'); cyl(s*472,y,0,23,20,'black'); cyl(s*472,y,1730,20,16,'black')
        for z in(300,640,1240,1470,1700): tube([(-472,y,z),(472,y,z)],14,'blue')
        for i in range(4): x=-283+i*189; tube([(x,y,300),(x,y,640)],8,'blue'); tube([(x,y,1240),(x,y,1700)],8,'blue')
    deckslats(400); deckslats(1300)
    tube([(472,-980,1640),(472,980,1640)],14,'blue'); tube([(472,-980,1480),(472,980,1480)],11,'blue')
    tube([(-472,-420,1310),(-472,-420,1640),(-472,980,1640)],14,'blue',60); tube([(-472,-420,1480),(-472,980,1480)],11,'blue')
    for y in(-880,-500): tube([(-486,y,14),(-486,y,1640)],14,'blue'); cyl(-486,y,0,18,18,'black')
    for i in range(5): tube([(-486,-880,270+i*245),(-486,-500,270+i*245)],13,'steel')
@P
def hostel_study_table():
    top(0,0,735,1200,600,25,cr=40); frame4(1200,600,735,38,'blue',22,45,130); box(330,-20,610,420,480,115,'grey',3); box(330,-265,612,412,18,110,'grey',4); handle(330,-274,672,130,False); lock(500,-275,700)
    box(-190,40,600,600,420,14,'laminate',2,edge='edge'); box(-190,250,614,600,14,118,'laminate',2,edge='edge'); box(-488,40,600,14,420,132,'laminate',2,edge='edge')
@P
def lab_work_bench():
    top(0,0,842,1800,750,20,'compact','compact',8); X,Y=frame4(1800,750,842,50,'white',30,70,140); box(0,Y+20,862,1740,16,38,'compact',3)
    for x in(-600,0,600): box(x,Y+8,700,130,60,90,'grey',4); [box(x+k,Y-23,725,42,4,42,'label',2) for k in(-30,30)]
    for x in(-X,X):
        for y in(-Y,Y): cyl(x,y,0,26,10,'steel'); cyl(x,y,10,9,20,'steel')
    ped(560,-10,180,480,600,590,3,'white'); ped(-560,-10,180,480,600,590,3,'white')
@P
def lab_instrument_table():
    top(0,0,800,1200,700,28,cr=8); X,Y=frame4(1200,700,800,50,'white',22,70); box(0,338,828,1200,20,72,'laminate',3,edge='edge'); box(0,0,250,2*X-10,2*Y-10,22,'laminate',2,edge='edge')
    for x in(-X,X): box(x,0,215,30,2*Y-40,35,'white',3); [cyl(x,y,0,27,9,'steel') for y in(-Y,Y)]
    for y in(-Y,Y): box(0,y,215,2*X-40,30,35,'white',3)
import json
cat={p['id']:p['dimensions_mm'] for p in (lambda d:d if isinstance(d,list) else d['products'])(json.load(open(ROOT+'/src/agent/kb/catalogue.json')))}
def gh():
    """models from github.com/henry-luo/polyinterior (MIT), refinished and fitted to the product's size"""
    for pid,src,col in(('office_revolving_chair','ergonomic',{}),('office_visitor_chair','visitor',{'pinecloth':(.09,.20,.32)}),('school_teacher_chair','visitor',{'pinecloth':(.30,.07,.06),'blackcoat':(.30,.32,.34)}),('office_file_cabinet','vertical-file',{'pinepaint':(.27,.30,.32),'blackcoat':(.06,.06,.07)}),('hostel_clothes_locker','locker',{'mint':(.16,.30,.42)}),('school_student_desk','pupil-desk',{'walnut':(.95,.78,.55),'blackcoat':(.07,.17,.30)}),('school_polymer_student_chair','school-chair',{'blackcoat':(.05,.22,.44)})):
        if want and pid not in want: continue
        reset(); bpy.ops.import_scene.gltf(filepath=T+src+'.lod0.glb')
        for m in bpy.data.materials:
            if m.name in col:
                for n in m.node_tree.nodes:
                    for i in n.inputs:
                        if not i.is_linked and i.type=='RGBA' and (n.type=='MIX' or i.name=='Base Color'): i.default_value=(*col[m.name],1)
        q=cat[pid]; save(pid,q['width'],q['depth'],q['height'])
want=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
for k,f in D.items():
    if want and k not in want: continue
    try: reset(); f(); q=cat[k]; save(k,q['width'],q['depth'],q['height'])
    except Exception as e: import traceback; print('FAILED',k,traceback.format_exc()[-500:])
gh()
