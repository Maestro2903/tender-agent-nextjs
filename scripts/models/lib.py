import bpy,bmesh,math,os
from mathutils import Vector,Matrix
ROOT=os.path.abspath(os.path.join(os.path.dirname(__file__),'..','..')); T=os.environ['POLYINTERIOR'].rstrip('/')+'/models/'; OUT=ROOT+'/public/kb/models/'
MM=.001; M={}
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True); M.clear()
# name: (colour, metallic, roughness, texture set, repeats per metre)
MAT={'white':((.56,.57,.56),0,.42,'coat',3),'grey':((.27,.30,.32),0,.45,'coat',3),'dark':((.055,.06,.066),0,.45,'coat',3),'blue':((.07,.17,.30),0,.42,'coat',3),
 'steel':((.72,.73,.74),1,.28,'satin',3),'black':((.012,.012,.013),0,.7,None,1),'rubber':((.03,.03,.032),0,.8,None,1),'laminate':((1.0,.86,.66),0,.45,'veneer',.9),'edge':((.50,.36,.22),0,.5,None,1),
 'poly':((.04,.20,.42),0,.38,None,1),'vinyl':((.05,.22,.25),0,.5,None,1),'cloth':((.07,.13,.20),0,.9,'twill',6),'panel':((.13,.27,.33),0,.95,'twill',6),'compact':((.03,.032,.035),0,.32,None,1),
 'glass':((.75,.85,.88),0,.05,None,1),'label':((.93,.93,.90),0,.6,None,1),'yellow':((.95,.65,.02),0,.5,None,1),'red':((.55,.03,.03),0,.5,None,1)}
def mat(n):
    if n in M: return M[n]
    c,me,ro,tx,_=MAT[n]; m=bpy.data.materials.new(n); m.use_nodes=True; nt=m.node_tree; b=nt.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=(*c,1); b.inputs['Metallic'].default_value=me; b.inputs['Roughness'].default_value=ro
    if n=='glass': b.inputs['Alpha'].default_value=.28; m.surface_render_method='BLENDED'
    if tx:
        def img(k,data):
            i=bpy.data.images.load(T+f'{tx}-{k}.png',check_existing=True); 
            if data: i.colorspace_settings.name='Non-Color'
            x=nt.nodes.new('ShaderNodeTexImage'); x.image=i; return x
        if tx in('veneer','twill'):
            mix=nt.nodes.new('ShaderNodeMix'); mix.data_type='RGBA'; mix.blend_type='MULTIPLY'; mix.inputs[0].default_value=1; mix.inputs[6].default_value=(*c,1)
            nt.links.new(img('colour',False).outputs[0],mix.inputs[7]); nt.links.new(mix.outputs[2],b.inputs['Base Color'])
        nm=nt.nodes.new('ShaderNodeNormalMap'); nm.inputs[0].default_value=.5; nt.links.new(img('normal',True).outputs[0],nm.inputs[1]); nt.links.new(nm.outputs[0],b.inputs['Normal'])
    M[n]=m; return m
def put(bm,name,mats,sharp=35):
    me=bpy.data.meshes.new(name); uv=bm.loops.layers.uv.new('UVMap'); bm.normal_update()
    rep=MAT[mats[0]][4]
    for f in bm.faces:
        n=f.normal; a=max(range(3),key=lambda i:abs(n[i])); f.smooth=True
        for l in f.loops:
            p=l.vert.co; q=(p.y,p.z) if a==0 else (p.x,p.z) if a==1 else (p.x,p.y); l[uv].uv=(q[0]*rep,q[1]*rep)
    bm.to_mesh(me); bm.free(); o=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(o)
    for m in mats: me.materials.append(mat(m))
    me.set_sharp_from_angle(angle=math.radians(sharp)); w=o.modifiers.new('w','WEIGHTED_NORMAL'); w.keep_sharp=True; w.weight=100
    return o
def box(x,y,z,w,d,h,m='white',r=2,seg=2,rot=None,edge=None,at=None):
    """centre x,y and underside z, in mm; r bevels every edge"""
    bm=bmesh.new(); bmesh.ops.create_cube(bm,size=1); bmesh.ops.scale(bm,vec=(w*MM,d*MM,h*MM),verts=bm.verts)
    r=min(r,min(w,d,h)*.49)
    if r>0: bmesh.ops.bevel(bm,geom=list(bm.edges),offset=r*MM,segments=seg,profile=.5,affect='EDGES')
    if edge:
        bm.normal_update()
        for f in bm.faces: f.material_index=0 if abs(f.normal.z)>.9 else 1
    c=Vector((x*MM,y*MM,(z+h/2)*MM))
    if rot:
        R=Matrix.Rotation(math.radians(rot[1]),4,rot[0]); pv=Vector([i*MM for i in at]) if at else c
        bm.transform(Matrix.Translation(pv)@R@Matrix.Translation(c-pv))
    else: bm.transform(Matrix.Translation(c))
    return put(bm,'box',[m,edge] if edge else [m])
def top(x,y,z,w,d,h,m='laminate',edge='edge',cr=25):
    """a table top: rounded corners in plan, a soft edge band"""
    bm=bmesh.new(); vs=[]; n=6
    for cx,cy,a in((w/2-cr,d/2-cr,0),(-w/2+cr,d/2-cr,90),(-w/2+cr,-d/2+cr,180),(w/2-cr,-d/2+cr,270)):
        for i in range(n+1):
            t=math.radians(a+90*i/n); vs.append(bm.verts.new(((x+cx+cr*math.cos(t))*MM,(y+cy+cr*math.sin(t))*MM,z*MM)))
    f=bm.faces.new(vs); g=bmesh.ops.extrude_face_region(bm,geom=[f]); bmesh.ops.translate(bm,vec=(0,0,h*MM),verts=[v for v in g['geom'] if isinstance(v,bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces); e=[e for e in bm.edges if len(e.link_faces)==2 and abs(abs(e.link_faces[0].normal.z)-abs(e.link_faces[1].normal.z))>.5]
    bmesh.ops.bevel(bm,geom=e,offset=2*MM,segments=2,profile=.5,affect='EDGES'); bm.normal_update()
    for f in bm.faces: f.material_index=0 if abs(f.normal.z)>.95 else 1
    return put(bm,'top',[m,edge])
def cyl(x,y,z,r,h,m='steel',axis='z',b=1.5,n=32,r2=None):
    """centre of the base; along axis for h"""
    bm=bmesh.new(); bmesh.ops.create_cone(bm,cap_ends=True,segments=n,radius1=r*MM,radius2=(r2 or r)*MM,depth=h*MM)
    if b: bmesh.ops.bevel(bm,geom=[e for e in bm.edges if any(len(f.verts)>4 for f in e.link_faces)],offset=min(b,h*.4,r*.4)*MM,segments=2,profile=.5,affect='EDGES')
    R={'z':Matrix(),'x':Matrix.Rotation(math.pi/2,4,'Y'),'y':Matrix.Rotation(-math.pi/2,4,'X')}[axis]
    bm.transform(Matrix.Translation(Vector((x,y,z))*MM)@R@Matrix.Translation((0,0,h/2*MM))); return put(bm,'cyl',[m],50)
def tube(pts,r=12.5,m='grey',bend=40,closed=False,n=16):
    """round tube through points, corners bent to a radius"""
    P=[Vector(p)*MM for p in pts]; q=[]; L=len(P)
    for i,p in enumerate(P):
        if not closed and i in(0,L-1): q.append(p); continue
        a=(P[i-1]-p); b=(P[(i+1)%L]-p); la,lb=a.length,b.length; a.normalize(); b.normalize(); ang=a.angle(b)
        if ang>3.1: q.append(p); continue
        t=min(bend*MM/math.tan(ang/2),la*.49,lb*.49); rad=t*math.tan(ang/2); c=p+(a+b).normalized()*(rad/math.sin(ang/2)); s=p+a*t-c; e=p+b*t-c; w=s.angle(e); k=7
        for j in range(k+1):
            f=j/k; q.append(c+(s*math.sin((1-f)*w)+e*math.sin(f*w))/math.sin(w))
    bm=bmesh.new(); N=len(q); rings=[]; up=None
    for i,p in enumerate(q):
        d=((q[(i+1)%N]-q[i-1]) if closed or 0<i<N-1 else (q[1]-q[0] if i==0 else q[-1]-q[-2])).normalized()
        up=d.orthogonal().normalized() if up is None else (up-d*up.dot(d)).normalized(); s=d.cross(up)
        rings.append([bm.verts.new(p+(up*math.cos(2*math.pi*k/n)+s*math.sin(2*math.pi*k/n))*r*MM) for k in range(n)])
    for i in range(N if closed else N-1):
        A,B=rings[i],rings[(i+1)%N]
        for k in range(n): bm.faces.new((A[k],A[(k+1)%n],B[(k+1)%n],B[k]))
    if not closed: bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces); return put(bm,'tube',[m],50)
def ring(x,y,z,R,r,m='steel'):
    return tube([(x+R*math.cos(2*math.pi*i/40),y+R*math.sin(2*math.pi*i/40),z) for i in range(40)],r,m,1,True,12)
def leg(x,y,z,s,m='grey'): box(x,y,8,s,s,z-8,m,3); box(x,y,0,s+3,s+3,14,'black',2)
def cushion(x,y,z,w,d,h,m='vinyl',r=22,rot=None,at=None):
    o=box(x,y,z,w,d,h,m,r,5,rot,None,at); return o
def castor(x,y,z,D=100,brake=False,m='steel',a=25):
    """twin-plate swivel castor hanging from height z"""
    t=math.radians(a); ox,oy=x+18*math.sin(t),y+18*math.cos(t); R=D/2
    def turn(o): o.data.transform(Matrix.Translation((x*MM,y*MM,0))@Matrix.Rotation(t,4,'Z')@Matrix.Translation((-x*MM,-y*MM,0)))
    turn(cyl(x-13,y+18,R,R,26,'rubber','x',5)); turn(cyl(x-15,y+18,R,R*.62,30,'grey','x',2)); turn(cyl(x-22,y+18,R,6,44,'steel','x'))
    for s in(-19,19): turn(box(x+s,y+10,R-8,3,34,z-R+2,m,1))
    turn(box(x,y+6,z-6,44,46,6,m,2)); 
    if brake: turn(box(x,y+18+R*.8,R*1.25,30,40,8,'red',3))
def handle(x,y,z,L=120,vert=True,m='steel',off=26):
    if vert: tube([(x,y,z),(x,y-off,z),(x,y-off,z+L),(x,y,z+L)],5,m,10,n=12)
    else: tube([(x-L/2,y,z),(x-L/2,y-off,z),(x+L/2,y-off,z),(x+L/2,y,z)],5,m,10,n=12)
def louvre(x,y,z,w,n,m='dark',gap=16):
    for i in range(n): box(x,y,z+i*gap,w,3,5,m,1.2,1)
def lock(x,y,z): cyl(x,y-4,z,9,5,'steel','y',1,20); box(x,y-5,z-5,2,2,10,'black',0)
def label(x,y,z,w=80,h=40):
    box(x,y,z,w,3,h,'steel',1); box(x,y-1.5,z+5,w-10,2,h-10,'label',0)
def grommet(x,y,z): cyl(x,y,z,30,3,'black',b=1); cyl(x,y,z+1,22,3,'dark',b=1)
def save(pid,w,d,h):
    dg=bpy.context.evaluated_depsgraph_get(); lo=[9]*3; hi=[-9]*3; tri=0; by={}
    for o in list(bpy.context.scene.objects):
        if o.type!='MESH': continue
        me=bpy.data.meshes.new_from_object(o.evaluated_get(dg)); me.transform(o.matrix_world); tri+=sum(len(p.vertices)-2 for p in me.polygons)
        for v in me.vertices:
            for i in range(3): lo[i]=min(lo[i],v.co[i]); hi[i]=max(hi[i],v.co[i])
    c=((lo[0]+hi[0])/2,(lo[1]+hi[1])/2,lo[2]); got=[hi[i]-lo[i] for i in range(3)]; s=[w*MM/got[0],d*MM/got[1],h*MM/got[2]]
    A=Matrix.Diagonal((*s,1))@Matrix.Translation((-c[0],-c[1],-c[2]))
    for o in list(bpy.context.scene.objects):
        if o.type=='MESH': o.matrix_world=A@o.matrix_world
        else: bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action='SELECT'); bpy.context.view_layer.objects.active=bpy.context.selected_objects[0]
    bpy.ops.object.convert(target='MESH'); bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    if len(bpy.context.selected_objects)>1: bpy.ops.object.join()
    bpy.context.object.name=pid
    bpy.ops.export_scene.gltf(filepath=OUT+pid+'.glb',export_format='GLB',export_image_format='JPEG',export_image_quality=80,export_animations=False,export_yup=True)
    print('MODEL',pid,'size before fitting',[round(g/MM) for g in got],'scale',[round(x,3) for x in s],'tris',tri,'KB',os.path.getsize(OUT+pid+'.glb')//1024)
