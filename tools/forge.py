"""Rebuild the articulated suit with Blender 4.3. Run via npm run model.
Coordinates are in shoulder spans (Y up, +Z towards the lens). Each moving
part retains its tracking pivot in both the Blender file and the exported GLB.
"""
import bpy, bmesh, math, os, sys
MK50 = '--mark50' in sys.argv or '--avenboom-master' in sys.argv
HD = "--high" in sys.argv
MASTER = '--avenboom-master' in sys.argv
from math import cos, sin, sqrt, pi, radians, copysign
from mathutils import Vector
from collections import defaultdict

bpy.ops.wm.read_factory_settings(use_empty=True)
palette = {
    'Candy': ('B31523', .78, .19), 'Crimson': ('760918', .76, .23),
    'Ruby': ('D22328', .74, .20), 'Wine': ('420913', .76, .28),
    'Champagne': ('EFB661', .87, .27), 'Bronze': ('A5672E', .84, .32),
    'Titanium': ('90979C', .82, .22), 'Steel': ('434754', .73, .3),
    'Carbon': ('16181D', .36, .41), 'Gap': ('070A0E', .15, .53),
    'Arc': ('DEFFFF', 0, .12), 'Plasma': ('51DFFF', 0, .15)
}
if MK50:
    palette.update(Candy=('80151A',.95,.20), Crimson=('6F1217',.95,.22),
                   Ruby=('8A171C',.95,.18), Wine=('5B0F12',.95,.24),
                   Champagne=('CBA64F',.96,.23), Bronze=('B89242',.96,.27),
                   Titanium=('8A929C',.91,.29), Steel=('2A2D32',.88,.34))
mats = {}
for key,(col,metal,rough) in palette.items():
    m = bpy.data.materials.new(key)
    m.use_nodes=True
    bsdf=m.node_tree.nodes.get('Principled BSDF')
    rgb=tuple((int(col[i:i+2],16)/255)**2.2 for i in [0,2,4])+(1,)
    m.diffuse_color=rgb
    bsdf.inputs['Base Color'].default_value=rgb
    bsdf.inputs['Metallic'].default_value=metal
    bsdf.inputs['Roughness'].default_value=rough
    if key in ('Arc','Plasma'):
        bsdf.inputs['Emission Color'].default_value=rgb
        bsdf.inputs['Emission Strength'].default_value=3
    if key in ('Candy','Crimson','Ruby','Wine'):
        bsdf.inputs['Coat Weight'].default_value=1.0 if MK50 else .4
    mats[key]=m

def xyz(p):
    x,y,z=p
    return (x,-z,y)

parts={}
groups=defaultdict(list)
def start(name,pos):
    global part
    part=name
    ob=bpy.data.objects.new(part,None)
    ob.empty_display_size=.04
    ob.location=xyz(pos)
    bpy.context.collection.objects.link(ob)
    parts[part]=ob

def solid(v,f,mat,bevel=0,angle=.46,segments=2,flat=False):
    # Generate hard creases and smooth broad panels before joining by pivot.
    mesh=bpy.data.meshes.new(mat)
    mesh.from_pydata([xyz(p) for p in v],[],f)
    bm=bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm,verts=bm.verts[:],dist=.000009)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if bevel>0:
        edges=[e for e in bm.edges if e.is_manifold and e.calc_face_angle()>angle]
        if edges:
            bmesh.ops.bevel(bm,geom=edges,offset=bevel,segments=(segments+2 if HD else segments),
                affect='EDGES',clamp_overlap=True,profile=.5,loop_slide=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    for fa in bm.faces: fa.smooth=not flat
    for e in bm.edges:
        e.smooth=e.is_manifold and e.calc_face_angle()<.76
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mats[mat])
    ob=bpy.data.objects.new(part+'_'+mat,mesh)
    bpy.context.collection.objects.link(ob)
    ob.parent=parts[part]
    groups[part].append(ob)

def wrap(rows,mat,bv=0,**kw):
    n=len(rows[0])
    verts=[p for row in rows for p in row]
    faces=[list(range(n-1,-1,-1)),list(range(len(verts)-n,len(verts)))]
    for r in range(len(rows)-1):
        for k in range(n):
            a=r*n+k; b=r*n+(k+1)%n
            faces.append((a,b,b+n,a+n))
    solid(verts,faces,mat,bv,**kw)

def skin(rows,mat,th=.012,bv=.002,**kw):
    # Closed parametric shell, thickness follows the local surface normal.
    w,h=len(rows[0]),len(rows)
    outer=[Vector(p) for row in rows for p in row]
    inner=[]
    for j in range(h):
        for i in range(w):
            dx=Vector(rows[j][min(i+1,w-1)])-Vector(rows[j][max(i-1,0)])
            dy=Vector(rows[min(j+1,h-1)][i])-Vector(rows[max(j-1,0)][i])
            inner.append(outer[j*w+i]+th*dx.cross(dy).normalized())
    n=len(outer); f=[]
    for j in range(h-1):
        for i in range(w-1):
            a=j*w+i
            f.extend([(a,a+1,a+1+w,a+w),(a+n+w,a+n+1+w,a+n+1,a+n)])
    loop=list(range(w))+list(range(2*w-1,n,w))+list(range(n-2,n-w-1,-1))+list(range(n-2*w,0,-w))
    for a,b in zip(loop,loop[1:]+loop[:1]): f.append((a,a+n,b+n,b))
    solid(outer+inner,f,mat,bv,**kw)

def plate(points,mat,th=.012,bv=.002,axis=(0,0,-1),**kw):
    wrap([points,[tuple(Vector(p)+Vector(axis)*th) for p in points]],mat,bv,**kw)

def sp(x,p): return copysign(abs(x)**p,x)
def loft(rows,mat,bv=.003,n=32,p=.87,warp=None,**kw):
    # Control rows (y, lateral radius, sagittal radius, optional z, x, power).
    if HD: n*=2
    pts=[]
    for row in rows:
        y,w,d=row[:3]; z=row[3] if len(row)>3 else 0; x=row[4] if len(row)>4 else 0
        e=row[5] if len(row)>5 else p
        ring=[]
        for k in range(n):
            a=k*2*pi/n
            pt=(x+w*sp(sin(a),e),y,z+d*sp(cos(a),e))
            ring.append(warp(*pt,a) if warp else pt)
        pts.append(ring)
    wrap(pts,mat,bv,**kw)

def ball(center,r,mat,n=20,h=10):
    x,y,z=center; rx,ry,rz=r
    loft([(y+ry*cos(i*pi/h),rx*max(.005,sin(i*pi/h)),rz*max(.005,sin(i*pi/h)),z,x)
          for i in range(h+1)],mat,0,n,1)

def cyl(pos,axis,r,l,mat,bv=.001,n=24,ratio=1):
    if HD and n>=12:n*=2
    o=Vector(pos); d=Vector(axis).normalized()
    u=d.orthogonal().normalized(); v=d.cross(u)
    wrap([[o+d*h*l+u*(r*cos(i*2*pi/n))+v*(r*ratio*sin(i*2*pi/n)) for i in range(n)]
          for h in [-.5,.5]],mat,bv)

def strip(pts,r,mat,n=6):
    if HD:n*=2
    pts=list(map(Vector,pts)); rings=[]
    for i,o in enumerate(pts):
        d=(pts[min(len(pts)-1,i+1)]-pts[max(i-1,0)]).normalized()
        u=d.orthogonal().normalized() if i==0 else (u-u.dot(d)*d).normalized()
        v=d.cross(u)
        rings.append([o+r*(u*cos(j*2*pi/n)+v*sin(j*2*pi/n)) for j in range(n)])
    wrap(rings,mat)

def mirror(points,s): return [(s*x,y,z) for x,y,z in points]
def cross(mat,rows,th=.012,bv=.002,fac=.023,curve=0,n=8):
    # A convex plate with a center ridge and two shaped edges.
    if HD:n*=2
    verts=[]
    for y,x0,x1,z0,z1,*extra in rows:
        dy=extra[0] if extra else 0
        ridge=extra[1] if len(extra)>1 else fac
        verts.append([(x0+(x1-x0)*t, y+t*dy+curve*sin(pi*t),
            z0+t*(z1-z0)+ridge*(4*t*(1-t))) for t in (i/n for i in range(n+1))])
    skin(verts,mat,th,bv)
def paired(mat,rows,th=.012,bv=.002,fac=.023,curve=0,n=8):
    for s in [-1,1]:
        cross(mat,[(r[0],r[1]*s,r[2]*s,*r[3:]) for r in rows],th*s,bv,fac,curve,n)

def guard(rows,mat,side=1,th=.012,bv=.002,n=10,ex=.9):
    # rows: y, width, depth, start/end azimuth in degrees, y slope, z offset, x offset
    if HD:n*=2
    rings=[]
    for row in rows:
        y,w,d,a,b,*opt=row
        dy,z,x=(opt+[0,0,0])[:3]; ring=[]
        for k in range(n+1):
            t=k/n; ang=radians(a+(b-a)*t)
            ring.append((side*(x+w*sp(sin(ang),ex)),y+dy*t,z+d*sp(cos(ang),ex)))
        rings.append(ring)
    skin(rings,mat,th*side,bv)

def reactor_disc():
    def disk(r,z,m,h=.006):
        cyl((0,0,z),(0,0,1),r,h,m,min(.002,h*.27),64)
    for r,z,m,h in [
        (.177,-.003,'Crimson',.07),(.166,.031,'Candy',.025),(.153,.043,'Wine',.012),
        (.143,.047,'Steel',.01),(.136,.051,'Gap',.009),(.124,.054,'Titanium',.008),
        (.119,.059,'Plasma',.007),(.115,.062,'Steel',.005),(.108,.065,'Arc',.005),
        (.061,.068,'Plasma',.004),(.056,.070,'Titanium',.004),(.052,.073,'Steel',.004)]:
        disk(r,z,m,h)
    for i in range(36):
        a=i*pi/18
        def polar(r,z):return (r*sin(a),r*cos(a),z)
        strip([polar(.126,.059),polar(.135,.059)],.002,'Bronze',6)
        if i%6==0:
            strip([polar(.146,.052),polar(.17,.041)],.004,'Gap')
            cyl(polar(.158,.052),(0,0,1),.004,.004,'Titanium',0,8)
    for j in range(-4,5):
        for k in range(-5,6):
            x=(k+(j%2)*.5)*.0098;y=.009*j
            if x*x+y*y<.00217:cyl((x,y,.075),(0,0,1),.00335,.001,'Plasma',0,6)

# Export the independent attachments without any legacy suit geometry.
if '--kit' in sys.argv:
    from runpy import run_path
    root=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    run_path(os.path.join(root, 'tools', 'attachments.py'),init_globals=globals())
    start('Trigger',(0,-.35,.38))
    reactor_disc()
    for name,obs in groups.items():
        with bpy.context.temp_override(active_object=obs[0],selected_editable_objects=obs):
            bpy.ops.object.join()
    bpy.ops.export_scene.gltf(filepath=os.path.join(root,'public','armor','kit.glb'),
        export_format='GLB',export_yup=True,export_animations=False,export_texcoords=False)
    sys.exit(0)

# Helmet: contiguous brow, inset optics, cheek break, jaw and temple mechanisms.
head=(0,.367,.048)
start('Cowl',head)
loft([(.376,.053,.076,-.021),(.363,.12,.140,-.016),(.333,.170,.185,-.012),
      (.288,.208,.223,-.009),(.226,.231,.246,-.008),(.148,.242,.258,-.005),
      (.060,.245,.260,-.007),(-.021,.242,.248,-.012),(-.112,.228,.229,-.023),
      (-.187,.195,.200,-.029),(-.25,.148,.167,-.022),(-.285,.107,.139,.01)],
     'Candy',.003,40,.86)
for s in [-1,1]:
    guard([(.344,.161,.179,55,124,0,-.012),(.294,.211,.227,59,138,-.026,-.008),
        (.191,.248,.257,64,149,-.045,-.008),(.075,.255,.264,63,158,-.053,-.007),
        (.027,.252,.256,71,132,-.053,-.012)],'Crimson',s,n=14)
    for r,x,m in [(.106,.231,'Gap'),(.098,.24,'Titanium'),(.092,.25,'Crimson'),(.077,.255,'Candy'),
                (.054,.258,'Crimson'),(.050,.26,'Candy')]:
        cyl((s*x,.01,-.035),(s,0,0),r,.012,m,.002,32)
    for f in range(7):
        a=f*.33+.5
        cyl((s*.258,.01+.083*cos(a),-.035+.083*sin(a)),(s,0,0),.004,.004,'Steel',0,8)
    guard([(-.07,.251,.245,72,118,.052,-.014),(-.124,.234,.232,65,128,.034,-.022),
         (-.194,.196,.206,42,132,.058,-.026),(-.27,.159,.181,37,114,.095,-.018)],
          'Wine',s,n=12)
    for i in range(3):
        guard([(-.102-i*.025,.25-.013*i,.232-.009*i,69,106,.02,-.018),
               (-.116-i*.025,.244-.013*i,.23-.009*i,67,106,.02,-.018)],'Steel',s,th=.006,bv=.001)
# Nape and chin
if MASTER: start('Jaw',head)
loft([(-.218,.151,.155,.032),(-.247,.160,.195,.046),(-.27,.136,.199,.055),
      (-.304,.097,.174,.063),(-.32,.083,.155,.061)],'Crimson',.006,p=.65)
cross('Candy',[(-.252,-.107,.107,.218,.218,0,.04),(-.278,-.105,.105,.232,.232,0,.034),
      (-.310,-.084,.084,.221,.221,0,.025),(-.316,-.059,.059,.222,.222,0,.018)],bv=.003)
for s in [-1,1]:
    poly=[(.227,-.006,.121),(.244,-.003,.072),(.231,-.115,.082),(.19,-.212,.086),
          (.099,-.303,.224),(.098,-.257,.255),(.125,-.187,.242),(.19,-.099,.177)]
    plate(mirror(poly,s),'Candy',.024,.004,(-s*.6,0,-.7))
    strip(mirror([(.232,-.045,.126),(.193,-.155,.159),(.109,-.278,.235)],s),.006,'Titanium')
    strip(mirror([(.237,-.043,.117),(.193,-.16,.15),(.108,-.287,.228)],s),.005,'Gap')
    guard([(.089,.25,.267,117,177,.03,-.008),(-.04,.244,.25,123,174,.042,-.017),
            (-.145,.228,.218,118,173,.075,-.025)],'Ruby',s)
start('Visor',head)
# All front panels hinge about the temples. Tight, non-elliptical cross-sections
# flatten the center of the mask and turn sharply towards the sides.
def maskgrid(rows,mat,th=.014,bv=.0018):
    for s in [-1,1]:
        verts=[]
        for y,w,z,depth,dy,crown in rows:
            ring=[]
            for t in (0,.13,.25,.38,.52,.63,.74,.815,.88,.93,.97,1):
                ring.append((s*(t*w-.0004*(1-t)),y+dy*(t**2.7)+crown*(t**8),
                     z-depth*(.36*t*t+.34*t**4+.30*t**9)))
            verts.append(ring)
        skin(verts,mat,th*s,bv)
maskgrid([(.343,.127,.156,.051,-.005,-.006),(.326,.159,.194,.07,-.004,-.013),
      (.299,.193,.226,.088,-.006,-.016),(.26,.211,.247,.101,-.005,-.022),
      (.21,.223,.264,.118,0,-.021),(.151,.231,.276,.132,.008,-.009),
      (.083,.234,.282,.136,.018,.003),(.037,.23,.280,.119,.037,-.003),
      (.012,.218,.275,.104,.045,-.009),(.006,.213,.273,.101,.043,-.01)],'Champagne')
# Cranial spline
cross('Crimson',[(.374,-.090,.090,.048,.048,0,.014),(.345,-.09,.09,.164,.164,0,.015),
    (.301,-.085,.085,.217,.217,0,.014),(.262,-.082,.082,.245,.245,0,.010),
    (.194,-.073,.073,.269,.269,0,.009),(.164,-.068,.068,.275,.275,0,.007)],
    .009,.002,n=10)
cross('Candy',[(.378,-.086,.086,.047,.047,0,.015),(.349,-.086,.086,.167,.167,0,.016),
    (.3,-.081,.081,.222,.222,0,.013),(.261,-.078,.078,.249,.249,0,.009),
    (.195,-.069,.069,.273,.273,0,.008),(.169,-.064,.064,.279,.279,0,.006)],.006,.0015)
maskgrid([(.016,.227,.27,.128,.052,-.012),(-.026,.228,.267,.13,.044,-.005),
    (-.055,.215,.26,.115,.021,.005)],'Gap',.016)
maskgrid([(.004,.068,.273,.002,.0,0),(-.018,.061,.276,.004,0,0),(-.037,.069,.273,.005,0,0)],'Crimson',.008,.0009)
# Gold mid face, squared lip
maskgrid([(-.017,.054,.269,.005,-.01,0),(-.044,.08,.27,.009,-.007,0),
    (-.046,.18,.271,.049,.007,.006),(-.062,.195,.271,.063,.005,.016),
    (-.101,.183,.269,.052,.002,.009),(-.146,.151,.264,.031,.0,.01),
    (-.188,.116,.26,.019,.003,.008),(-.22,.104,.268,.014,-.006,0),
    (-.239,.085,.271,.01,-.004,-.007)],'Champagne',.018,.002)
# Optics and cheek blades
for s in [-1,1]:
    def eye(mat,outline,offset,th):
        plate([(s*x,y,.277-x*x*1.31-x**6*435+offset) for x,y in outline],mat,th,.0012)
    eye('Steel',[(.058,.007),(.143,.018),(.2,.046),(.219,.02),(.193,-.025),
                 (.142,-.043),(.071,-.045),(.055,-.025)],.002,.013)
    eye('Gap',[(.060,.005),(.139,.017),(.197,.042),(.212,.019),(.188,-.023),(.14,-.039),
               (.072,-.041),(.058,-.024)],.005,.009)
    eye('Plasma',[(.069,-.003),(.14,.01),(.188,.032),(.193,.017),(.18,-.01),
                 (.145,-.024),(.078,-.03),(.069,-.019)],.009,.005)
    eye('Arc',[(.073,-.005),(.14,.008),(.186,.028),(.188,.016),(.177,-.009),
              (.145,-.021),(.08,-.027),(.073,-.018)],.011,.004)
    pts=[(.221,.038,.173),(.236,.003,.133),(.225,-.073,.14),(.2,-.124,.16),
        (.12,-.242,.226),(.091,-.26,.251),(.102,-.202,.252),(.157,-.141,.234),
        (.186,-.088,.216),(.193,-.035,.206)]
    plate(mirror(pts,s),'Bronze',.022,.002,(-s*.6,0,-.7))
    strip(mirror([(.22,.035,.174),(.205,-.014,.196),(.19,-.04,.209),(.182,-.094,.218),
                (.154,-.143,.236),(.113,-.189,.249),(.092,-.25,.256)],s),.0034,'Wine')
    cross('Champagne',[(.018,s*.212,s*.226,.19,.154,.016,.003),
          (-.035,s*.19,s*.235,.209,.139,.02,.008),(-.084,s*.186,s*.221,.219,.148,.013,.010),
          (-.145,s*.153,s*.193,.237,.173,.023,.007),(-.19,s*.118,s*.156,.25,.206,.017,.006),
          (-.248,s*.095,s*.107,.255,.244,.004,.002)],.015*s,.0014,n=5)
    strip(mirror([(.229,.045,.155),(.234,.158,.145),(.209,.245,.146),(.173,.295,.164)],s),.003,'Bronze')
    strip(mirror([(.208,.073,.208),(.207,.147,.197),(.193,.224,.178),(.171,.266,.173)],s),.00125,'Bronze')
lip=[(-.113,-.245,.245),(-.094,-.263,.255),(-.073,-.244,.267),
     (.073,-.244,.267),(.094,-.263,.255),(.113,-.245,.245)]
strip(lip,.008,'Gap')
strip([(x,y-.01,z-.003) for x,y,z in lip],.005,'Champagne')

# Neck, collar, thorax. Separate breastplates lock around the heart mount.
start('Neck',(0,0,0))
loft([(.29,.16,.16),(.181,.181,.18),(.079,.194,.19),(-.08,.237,.205)],'Carbon')
for i in range(5):
    y=.204-i*.046
    guard([(y,.179,.187,-110,110),(y-.032,.186,.198,-110,110),
           (y-.041,.175,.189,-110,110)],'Crimson' if i<4 else 'Candy',n=24)
for s in [-1,1]:
    strip(mirror([(.131,.205,.112),(.159,.112,.117),(.189,.048,.138),(.29,-.018,.16)],s),.017,'Steel',8)
start('Chest',(0,0,0))
loft([(.104,.22,.197),(.054,.373,.244),(-.028,.5,.294),(-.18,.55,.344,.008),
      (-.31,.552,.35,.01),(-.455,.512,.333),(-.593,.466,.293),(-.673,.412,.269),
      (-.768,.385,.26)],'Wine',.006,n=36,p=.80)
loft([(.127,.203,.192),(.106,.236,.211),(.054,.295,.238),(-.022,.34,.267)],
      'Crimson',.004,n=32)
def shaped_bib(y0,w0,y1,w1,d0,d1,z=0,mat='Candy',th=.02,bv=.004):
    pts=[]
    for j in range(5):
        t=j/4; row=[]
        for i in range(21):
            u=(i-10)/10
            w=w0*(1-t)+w1*t
            y=y0+(y1-y0)*t+.114*u*u+.018*abs(u)
            depth=d0+(d1-d0)*t
            row.append((w*u,y,z+depth*(1-.21*u*u-.26*u**8)+.012*sin(t*pi)))
        pts.append(row)
    skin(pts,mat,th,bv)
for s in [-1,1]:
    guard([(.092,.293,.23,28,153,-.013),(.007,.48,.305,41,158,-.02),
           (-.105,.557,.356,50,156,-.02),(-.233,.574,.365,60,160,-.04)],
           'Crimson',s,n=18,th=.02)
    guard([(-.23,.56,.372,53,154,.015),(-.341,.557,.362,49,162,.04),
           (-.46,.533,.351,47,144,.034),(-.544,.495,.331,51,136,.015)],
           'Candy',s,n=14)
    # Gold outer rib blades and interleaved graphite vents
    for i in range(4):
        y=-.435-i*.096; w=.548-i*.033; d=.358-i*.02
        guard([(y,w,d,47,134,.025),(y-.05,w-.011,d-.009,42,138,.026),
              (y-.101,w-.027,d-.014,44,132,.026)],
              ['Wine','Bronze','Steel','Crimson'][i],s,n=11,th=.018)
    for i in range(3):
        guard([(-.51-.026*i,.531-i*.008,.36-i*.007,49,76,.067),
               (-.522-.026*i,.531-i*.008,.36-i*.007,49,76,.067)],'Gap',s,.006,.001)
    strip(mirror([(.015,-.136,.326),(.105,-.069,.318),(.229,.004,.272),(.327,.029,.225),
        (.463,-.024,.169),(.529,-.09,.116)],s),.025,'Carbon')
    strip(mirror([(.009,-.135,.336),(.104,-.062,.329),(.226,.012,.281),(.327,.035,.228),
        (.463,-.023,.179),(.531,-.086,.118)],s),.014,'Titanium')
    strip(mirror([(.075,-.077,.331),(.129,-.041,.319),(.221,.012,.284)],s),.006,'Titanium')
    strip(mirror([(.005,-.141,.341),(.089,-.098,.337),(.235,-.014,.299),(.325,.001,.251),
        (.46,-.043,.192)],s),.009,'Bronze')
    # Scapulae and inset back thrusters
    guard([(.035,.441,.276,116,172,.014),(-.102,.569,.343,123,174,.026),
           (-.356,.559,.383,119,167,-.04),(-.605,.49,.335,129,164,-.014)],'Candy',s,n=10)
    guard([(-.05,.492,.333,135,153,.015),(-.181,.574,.377,131,148,.02),
           (-.39,.558,.389,135,144,.05)],'Champagne',s,n=5)
    for k in range(5):
        guard([(-.14-k*.046,.576,.399,151,166,-.014),
               (-.161-k*.046,.576,.4,151,166,-.014)],'Steel' if k!=1 else 'Plasma',s,n=4,th=.01,bv=.001)
for j in range(7):
    y=.033-j*.103
    loft([(y,.083,.053,-.292), (y-.046,.103,.069,-.303),(y-.087,.087,.062,-.299)],
         'Steel' if j%2 else 'Crimson',.003,n=12,p=.54)
shaped_bib(-.409,.513,-.703,.379,.364,.311,mat='Crimson')
shaped_bib(-.434,.51,-.642,.434,.377,.332,mat='Candy')
shaped_bib(-.558,.5,-.597,.465,.366,.352,mat='Wine',th=.01,bv=.0018)
shaped_bib(-.56,.499,-.568,.484,.368,.365,mat='Titanium',th=.006,bv=.001)
for s,side in [(-1,'L'),(1,'R')]:
    start('Pectoral'+side,(0,0,0))
    def chestpanel(rows,mat,th=.02,bv=.004):
        cross(mat,[(r[0],s*r[1],s*r[2],*r[3:]) for r in rows],th*s,bv,n=12)
    chestpanel([(-.139,.008,.326,.344,.250,.155,.033),(-.174,.005,.441,.371,.207,.132,.064),
        (-.23,.005,.528,.393,.168,.119,.085),(-.306,.01,.535,.4,.183,.08,.089),
        (-.435,.026,.523,.395,.203,.065,.082),(-.538,.075,.484,.378,.228,.089,.063),
        (-.582,.141,.389,.366,.281,.092,.036)],'Crimson',.022,.004)
    chestpanel([(-.137,.01,.33,.35,.257,.146,.038),(-.166,.006,.439,.378,.218,.121,.065),
        (-.211,.006,.509,.399,.19,.107,.087),(-.276,.009,.512,.413,.212,.092,.096),
        (-.377,.102,.49,.421,.251,.078,.072),(-.465,.141,.464,.401,.269,.091,.056),
        (-.537,.169,.374,.38,.313,.078,.028),(-.555,.18,.211,.371,.363,.008,.003)],'Candy',.018,.004)
    # V-shaped, chamfered Mark IV breast plate. The narrow struts
    # below the pectoral carry the paired brushed metal vents.
    chestpanel([(-.075,.088,.29,.341,.291,.093,.022),
        (-.115,.09,.395,.376,.245,.065,.048),(-.168,.182,.478,.413,.236,.065,.031),
        (-.236,.334,.514,.384,.216,.062,.021),(-.299,.463,.51,.296,.246,.03,.005)],
        'Candy',.019,.004)
    for pts,m,r in [
        ([(.066,-.101,.35),(.138,-.123,.401),(.278,-.175,.415),(.355,-.218,.379)],'Wine',.003),
        ([(.139,-.447,.419),(.193,-.528,.386),(.232,-.531,.374),(.36,-.458,.331),(.502,-.314,.264)],'Gap',.006),
        ([(.189,-.558,.381),(.242,-.563,.365),(.385,-.471,.321),(.521,-.339,.231)],'Ruby',.009)]:
        strip(mirror(pts,s),r,m)
    for i in range(2):
        y=-.486-i*.052
        for m,r,z in [('Gap',.021,0),('Titanium',.014,.016)]:
            strip(mirror([(.393,y-.046,.306+z),(.438,y-.012,.278+z),(.473,y+.021,.248+z)],s),r,m,10)
    for rad,m,dep in [(.031,'Gap',.31),(.025,'Titanium',.316),(.017,'Steel',.32)]:
        cyl((.343*s,-.079,dep),(s*.39,.24,.88),rad,.01,m,.001,16)
    strip(mirror([(.333,-.09,.33),(.354,-.072,.314)],s),.003,'Gap')
    # Clavicle housings cover the gap between deltoids and neck when leaning.
    chestpanel([(.126,.185,.267,.144,.109,-.031,.01),(.081,.19,.364,.23,.162,-.052,.022),
        (.046,.215,.478,.261,.112,-.085,.027),(-.011,.229,.494,.288,.15,-.074,.03)],
        'Crimson',.05,.007)
    strip(mirror([(.204,.114,.181),(.29,.082,.184),(.407,.012,.162)],s),.011,'Ruby')

# The arc chamber: stepped outer ferrule, bayonet locks, coil, quartz
# light-guide rings and a perforated center disc.
start('Reactor',(0,-.337,.421))
reactor_disc()

# Moving abdominal lames
start('Spine',(0,-.65,0))
loft([(.105,.421,.302),(-.144,.404,.279),(-.363,.369,.244),(-.53,.388,.255),
      (-.67,.438,.271),(-.8,.413,.253)],'Carbon',.005)
for i in range(5):
    y=.074-i*.133; w=[.446,.414,.391,.392,.407][i]; d=[.29,.265,.25,.244,.25][i]
    for s in [-1,1]:
        guard([(y,w,d,25,157,-.01),(y-.079,w-.001,d,26,155,-.01),
              (y-.144,w-.012,d-.009,37,145,-.008)],'Crimson' if i%2 else 'Wine',s,n=14)
        guard([(y-.021,w+.004,d+.006,46,108,.062),(y-.107,w,d,40,105,.076),
               (y-.146,w-.009,d,41,92,.058)],'Candy',s,n=9)
        guard([(y-.063,w+.009,d+.008,35,67,.073),(y-.091,w+.009,d+.008,35,66,.074)],
              'Crimson' if i in (1,2,3) else 'Steel',s,n=5)
    guard([(y,w,d,122,238),(y-.117,w,d,128,232)],'Crimson',n=14)
for i in reversed(range(4)):
    start('Abs'+str(i),(0,-.65,0))
    y=-.024-i*.142; d=[.343,.314,.292,.282][i]; w=[.368,.337,.306,.31][i]
    shaped_bib(y+.067,w,y-.16,w*.79,d-.004,d-.024,mat='Wine')
    shaped_bib(y+.036,w*.96,y-.135,w*.765,d+.009,d-.011,mat='Candy' if i<2 else 'Crimson')
    shaped_bib(y-.133,w*.76,y-.143,w*.74,d-.009,d-.015,mat='Steel',th=.006,bv=.001)
    plate([(-.037,y-.106,d+.006),(.037,y-.106,d+.006),(.021,y-.15,d+.004),
           (-.021,y-.15,d+.004)],'Wine',.013,.002)
    strip([(-.018,y-.146,d+.01),(.018,y-.146,d+.01)],.004,'Bronze')
start('Pelvis',(0,-1.4,0))
loft([(.241,.378,.243),(.168,.43,.271),(.044,.447,.267),(-.074,.408,.254),
      (-.212,.252,.21),(-.248,.158,.176)],'Wine',.005)
shaped_bib(.131,.404,.018,.398,.269,.287,mat='Steel')
shaped_bib(.094,.397,.033,.361,.286,.292,mat='Crimson')
shaped_bib(.002,.364,-.212,.154,.294,.248,mat='Candy')
for s in [-1,1]:
    guard([(.192,.41,.258,49,138,.018),(.098,.465,.295,27,152,.044),
          (-.046,.459,.288,22,151,.034),(-.116,.417,.272,32,137,.043)],'Candy',s,n=16)
    guard([(.139,.45,.288,45,107,.023),(.05,.481,.305,29,116,.05),
         (.014,.484,.311,30,98,.075)],'Crimson',s,n=10)
    strip(mirror([(.087,.055,.29),(.181,.077,.291),(.319,.141,.234),(.394,.183,.166)],s),.009,'Gap')

def joint(r):
    ball((0,0,0),(r,r*1.04,r),'Carbon')
    for s in (-1,1):
        for t,rad,mat in [(.84,.77,'Gap'),(.905,.67,'Steel'),(.978,.51,'Crimson'),(1.014,.31,'Titanium')]:
            cyl((s*r*t,0,0),(1,0,0),r*rad,r*.14,mat,r*.023,16)

def longbone(length,rows,mat):
    loft([(-y*length,w,d) for y,w,d in rows],mat,.003,24,.82)

for s,side in [(-1,'L'),(1,'R')]:
    sx=.513*s
    start('Upper'+side,(sx,0,0))
    longbone(.74,[(-.07,.14,.156),(.08,.191,.19),(.31,.168,.176),(.53,.159,.175),
        (.722,.146,.155),(.86,.125,.127),(.96,.106,.113)],'Carbon')
    longbone(.74,[(.186,.164,.167),(.282,.184,.187),(.5,.167,.183),(.61,.157,.176),
        (.706,.15,.165),(.757,.14,.15)],'Bronze')
    for a,b in [(-25,59),(63,138),(142,241),(245,331)]:
        guard([(-.15,.187,.192,a,b,-.029),(-.28,.185,.203,a,b,-.022),
          (-.419,.171,.193,a+2,b-3,-.017),(-.5,.159,.175,a+4,b-3,-.023)],
          'Champagne',s,n=10,th=.013)
    for i,m in enumerate(['Steel','Wine','Candy','Gap','Crimson']):
        y=-.518-i*.038; r=.16-i*.008
        loft([(y,r,r+.016),(y-.022,r,r+.015),(y-.036,r-.006,r+.007)],m,.002,n=20)
    guard([(-.285,.197,.211,34,74,.039),(-.341,.193,.212,41,75,.036),
        (-.454,.169,.194,49,63,.039)],'Candy',s,th=.012,n=5)
    start('Shoulder'+side,(sx,0,0))
    ball((0,0,0),(.194,.183,.211),'Wine')
    def delt(x,y,z,a): return (s*(x+.03),y-.046*sin(a)*min(1.,max(0.,(.175-y)*6.)),z)
    for i,mat in enumerate(['Steel','Crimson','Gap','Candy']):
        y=-.051-i*.035; r=.209-i*.006
        loft([(y,r,r+.011),(y-.027,r,r+.009),(y-.037,r-.007,r)],mat,.003,n=24,warp=delt)
    loft([(.182,.061,.06),(.164,.117,.114),(.124,.166,.162),(.059,.214,.207),
          (-.016,.231,.227),(-.066,.232,.23),(-.096,.224,.217)],'Candy',.004,32,.94,delt)
    guard([(.157,.136,.125,25,135,0,0,.03),(.096,.196,.196,37,141,-.023,0,.03),
          (.016,.231,.226,53,132,-.032,0,.03),(-.101,.243,.242,78,118,-.011,0,.03)],
          'Ruby',s,n=12)
    guard([(.076,.206,.21,-12,33,.03,0,.03),(-.005,.237,.24,-8,57,-.02,0,.03),
          (-.069,.234,.24,0,68,-.054,0,.03)],'Crimson',s,n=9)
    for i in range(3):
        a=i*7
        guard([(-.006-.004*i,.244,.244,15+a,19+a,-.004,0,.03),
             (-.041-.004*i,.245,.249,21+a,25+a,-.004,0,.03)],'Plasma' if i==0 else 'Gap',s,n=3,bv=.0008)
    # Flared layered pauldron, hinge and concentric axle cap.
    guard([(.164,.121,.129,5,157,0,0,.038),(.118,.189,.177,9,167,-.016,0,.038),
        (.045,.229,.229,24,154,-.016,0,.038),(-.091,.236,.227,36,146,-.018,0,.04),
        (-.21,.183,.164,60,118,-.023,0,.071)],'Candy',s,th=.018,bv=.005,n=15)
    strip(mirror([(.062,.141,.15),(.114,.113,.175),(.206,.037,.167),(.256,-.075,.104)],s),.006,'Wine')
    for r,z,m in [(.07,.236,'Wine'),(.057,.245,'Carbon'),(.039,.25,'Candy'),(.019,.256,'Titanium')]:
        cyl((-.038*s,-.085,z),(0,0,1),r,.011,m,.002,24)
    if HD:
        for j in range(8):
            angle=j*pi/4
            cyl((s*(-.038+.046*sin(angle)),-.085+.046*cos(angle),.254),(0,0,1),.0035,.006,'Titanium',.0004,8)
        for j in range(2):
            guard([(.076-.02*j,.205,.216,12,58,.011,0,.039),
                   (.068-.02*j,.209,.219,12,58,.011,0,.039)],'Wine',s,th=.003,bv=.0007,n=12)
    start('Elbow'+side,(sx,-.74,0))
    joint(.128)
    start('Fore'+side,(sx,-.74,0))
    longbone(.67,[(.022,.104,.117),(.23,.148,.164),(.43,.147,.158),(.72,.119,.127),
        (.86,.097,.102),(1,.09,.085)],'Carbon')
    longbone(.67,[(.089,.13,.142),(.222,.171,.183),(.38,.166,.176),
                    (.69,.131,.138),(.89,.106,.116)],'Crimson')
    for a,b,m in [(-32,44,'Candy'),(47,119,'Candy'),(123,192,'Crimson'),(196,324,'Candy')]:
        guard([(-.125,.167,.186,a,b,-.044),(-.236,.178,.188,a+3,b-3,-.042),
               (-.452,.141,.146,a+5,b-5,-.018),(-.576,.121,.123,a+4,b-6,-.025)],m,s)
    guard([(-.065,.173,.174,-32,109,-.068),(-.128,.191,.206,-52,127,-.071),
        (-.201,.185,.209,-29,114,-.084)],'Candy',s,n=18)
    for i,m in enumerate(['Steel','Candy','Wine','Titanium']):
        y=-.572-.025*i; r=.12-i*.007
        loft([(y,r,r),(y-.022,r,r)],m,.002,n=20,p=.75)
    # Mounted gauntlet channel
    guard([(-.162,.195,.189,49,97,-.031),(-.33,.184,.18,39,105,-.037),
         (-.531,.141,.131,41,87,-.012),(-.62,.127,.115,45,79,0)],'Wine',s,n=8)
    guard([(-.191,.202,.201,52,92,-.021),(-.323,.195,.189,44,99,-.021),
         (-.549,.149,.138,46,82,.006)],'Ruby',s,n=8)
    guard([(-.247,.207,.203,61,73,0),(-.401,.183,.17,60,70,0)],'Steel',s,n=4)
    guard([(-.251,.21,.207,63,70,0),(-.367,.192,.183,63,68,0)],'Plasma',s,n=3,bv=.001)
    for i in range(3):
        guard([(-.349-i*.037,.171-.006*i,.18-.008*i,0,23,.028),
               (-.365-i*.037,.166-.006*i,.179-.008*i,0,23,.028)],'Gap',s,n=5,bv=.001)
    guard([(-.344,.191,.189,32,113,-.049),(-.428,.16,.162,19,137,-.061),
            (-.611,.131,.131,45,122,.025),(-.67,.15,.134,59,105,-.012)],'Candy',s,th=.018,n=12)
    start('Palm'+side,(sx,-1.41,0))
    loft([(.052,.081,.076),(0,.104,.073),(-.097,.129,.072),(-.187,.121,.061),
        (-.241,.101,.048)],'Crimson',.005,n=20,p=.57)
    guard([(-.025,.104,.086,-45,45),(-.076,.128,.092,-56,56),
       (-.196,.126,.08,-57,57),(-.224,.11,.064,-49,49)],'Carbon',n=14)
    guard([(-.012,.104,.084,126,234),(-.109,.134,.094,115,245),
        (-.221,.115,.069,121,239)],'Candy',n=12)
    for r,z,m in [(.08,.093,'Steel'),(.074,.097,'Bronze'),(.067,.101,'Gap'),(.06,.105,'Titanium'),
                  (.055,.109,'Plasma'),(.049,.113,'Arc')]:
        cyl((0,-.123,z),(0,0,1),r,.008,m,.0015,24)
    for i in range(4):
        x=(i-1.5)*.056
        ball((x,-.199,-.056),(.027,.045,.028),'Ruby',12,6)

    hip=.237*s
    start('Thigh'+side,(hip,-1.4,0))
    longbone(1.07,[(-.059,.185,.204),(.075,.222,.24),(.272,.216,.239),(.52,.192,.209),
        (.79,.147,.163),(.96,.131,.142)],'Carbon')
    longbone(1.07,[(.05,.213,.242),(.20,.239,.255),(.36,.223,.245),(.71,.172,.184),(.81,.151,.17)],'Bronze')
    for a,b,mat in [(-47,35,'Champagne'),(38,111,'Champagne'),(115,192,'Crimson'),(195,310,'Candy')]:
        guard([(-.147,.247,.26,a,b,-.04),(-.303,.243,.267,a+4,b-2,-.02),
            (-.521,.219,.238,a+3,b-3,.013),(-.803,.178,.199,a+5,b-5,.016),
            (-.9,.158,.177,a+15,b-13,.014)],mat,s,n=10,th=.017,bv=.004)
    for i,m in enumerate(['Wine','Candy']):
        y=-.002-i*.097
        guard([(y,.24,.255,-66,129,-.045),(y-.048,.251,.269,-56,137,-.063),
            (y-.121,.247,.279,-44,134,-.049)],m,s,n=20,th=.021,bv=.003)
    guard([(-.173,.269,.273,47,126,-.062),(-.324,.259,.267,55,134,-.066),
          (-.606,.212,.233,61,114,-.017),(-.818,.18,.204,65,86,.007)],'Ruby',s,n=11)
    for i in range(3):
        guard([(-.738-i*.063,.195-i*.008,.212-i*.01,16,138,-.12),
               (-.796-i*.063,.184-i*.008,.207-i*.01,9,141,-.13)],'Crimson' if i!=1 else 'Steel',s,n=14)
    strip(mirror([(.016,-.26,.274),(.022,-.32,.272),(.044,-.47,.243),
                 (.066,-.572,.215)],s),.006,'Bronze')
    guard([(-.62,.21,.223,-2,5),(-.775,.196,.21,-12,14),(-.954,.181,.184,-18,22)],
          'Bronze',s,n=6)
    guard([(-.638,.211,.226,-1,4),(-.779,.197,.215,-9,12),(-.944,.183,.19,-15,19)],
          'Champagne',s,n=6)
    if HD:
        for j in range(4):
            cyl((s*(.144-j*.009),-.466-j*.043,.193-j*.004),(.38*s,0,1),.006,.007,'Bronze',.001,10)
        guard([(-.263,.253,.269,32,36,-.019),(-.537,.223,.244,37,39,-.017),(-.74,.195,.213,41,42,-.012)],
              'Bronze',s,n=4,th=.006,bv=.001)
    start('Knee'+side,(hip,-2.47,0))
    joint(.152)
    loft([(.203,.061,.05,.113),(.141,.129,.082,.122),(.053,.158,.106,.118),
          (-.074,.14,.099,.111),(-.156,.096,.069,.104)],'Crimson',.004,n=20,p=.66)
    cross('Candy',[(.193,-.061,.061,.168,.168,0,.012),(.136,-.117,.117,.192,.192,0,.027),
        (.053,-.126,.126,.209,.209,0,.037),(-.087,-.089,.089,.198,.198,0,.029),
        (-.172,-.044,.044,.174,.174,0,.021)],.026,.004)
    start('Shin'+side,(hip,-2.47,0))
    longbone(1.05,[(0,.126,.123),(.173,.164,.176),(.322,.174,.185),(.6,.136,.146),
          (.85,.107,.123),(1.01,.106,.119)],'Wine')
    for a,b,m in [(-28,39,'Candy'),(42,113,'Candy'),(116,169,'Champagne'),(172,251,'Crimson'),(254,329,'Candy')]:
        guard([(-.045,.151,.182,a+4,b-4,-.049),(-.215,.194,.214,a,b,-.033),
          (-.371,.192,.2,a+1,b-1,-.022),(-.73,.143,.155,a+4,b-4,.017),
          (-.902,.128,.14,a+6,b-7,.017)],m,s,n=10,th=.02,bv=.004)
    for i,m in enumerate(['Steel','Crimson','Crimson']):
        y=-.086-i*.075
        guard([(y,.192+i*.009,.207,21,145,-.015),(y-.067,.208,.216,25,154,-.045)],m,s,n=12)
    guard([(-.18,.195,.225,-23,26),(-.36,.192,.213,-31,33),(-.811,.135,.158,-22,24),
           (-.976,.122,.154,-34,34)],'Ruby',s,n=10)
    for i in range(3):
        y=-.821-.068*i
        loft([(y,.14,.151),(y-.054,.14,.152),(y-.067,.13,.144)],['Wine','Candy','Steel'][i],.003,n=20)
    start('Boot'+side,(hip,-3.52,0))
    loft([(.113,.113,.134,0),(.002,.133,.166,.018),(-.092,.148,.249,.094),
          (-.142,.156,.312,.141),(-.199,.154,.327,.155)],'Candy',.007,n=28,p=.65)
    loft([(-.169,.158,.329,.155),(-.202,.16,.331,.155),(-.239,.156,.325,.155)],'Carbon',.005,n=24,p=.54)
    for i in range(3):
        loft([(-.004-i*.037,.11+i*.013,.121,.089+i*.08),(-.057-i*.038,.14+i*.006,.151,.076+i*.08)],
             ['Crimson','Candy','Candy'][i],.004,n=20,p=.68)
    for r,m in [(.098,'Steel'),(.084,'Plasma'),(.063,'Arc')]:
        cyl((0,-.245-.02*(.1-r),.264),(0,1,0),r,.008,m,.001,20)

# One instance source for each articulated phalanx.
start('Digit',(0,-1.616,0))
loft([(.014,.026,.027),(0,.032,.033),(-.048,.03,.031),(-.084,.026,.028)],'Carbon',.001,n=12,p=.73)
guard([(.005,.033,.034,-127,127),(-.026,.036,.036,-133,133),
       (-.064,.031,.034,-127,127)],'Candy',n=12,th=.006,bv=.0015)
guard([(-.011,.033,.037,115,245),(-.055,.034,.033,103,257)],'Bronze',th=.006,n=8,bv=.001)
ball((0,-.072,0),(.027,.023,.028),'Steel',12,6)
if MK50:
    from runpy import run_path
    run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)),'mark50.py'),init_globals=globals())
    if not MASTER:
        # The web rig uses the supplied helmet and articulated gloves.
        for key in list(groups):
            if key in ('Visor','Cowl','Digit','PalmL','PalmR'):
                for obj in groups.pop(key): bpy.data.objects.remove(obj,do_unlink=True)
                bpy.data.objects.remove(parts.pop(key),do_unlink=True)
            elif key.startswith(('Pectoral','Abs')):
                parent='Chest' if key.startswith('Pectoral') else 'Spine'
                for obj in groups.pop(key):
                    obj.parent=parts[parent]
                    groups[parent].append(obj)
                bpy.data.objects.remove(parts.pop(key),do_unlink=True)
        # Constant across every triangle of a bevelled piece, even across
        # material seams. Used as a rigid travel vector by the web shader.
        for key,objects in groups.items():
            for obj in objects:
                mesh=obj.data
                mid=sum((v.co for v in mesh.vertices),Vector())/len(mesh.vertices)
                uv=mesh.uv_layers.new(name='Socket')
                for loop in uv.data: loop.uv=(mid.x+.5,.5-mid.z)
        print('AVENBOOM independent pieces',sum(map(len,groups.values())))
for name,obs in groups.items():
    with bpy.context.temp_override(active_object=obs[0],selected_editable_objects=obs):
        bpy.ops.object.join()
    obs[0].name=name+'_mesh'
    obs[0].data.name=name
    # Keep broad curved highlights smooth at the bevels.
    mod=obs[0].modifiers.new('Finish','WEIGHTED_NORMAL')
    mod.keep_sharp=True
    mod.weight=32
bpy.context.scene.unit_settings.scale_length=.405
bpy.context.scene.world=bpy.data.worlds.new('Studio')
bpy.context.scene.world.color=(.22,.22,.22)
root=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if HD and not MASTER and not MK50: bpy.ops.wm.save_as_mainfile(filepath=os.path.join(root,'Avenboom.blend'),compress=True)
# Keep the editable source at full resolution. Simplify subpixel bevels
# before baking the web model, especially those on the repeated phalanges.
for name,obs in groups.items():
    if HD:break
    if name in ('Visor','Cowl','Reactor','PectoralL','PectoralR'):continue
    obj=obs[0]
    dec=obj.modifiers.new('Web detail','DECIMATE')
    dec.ratio=.31 if name=='Digit' else .51
    obj.modifiers.move(1,0)
if not MASTER: bpy.ops.export_scene.gltf(filepath=os.path.join(root,'public','armor/mark50.glb' if MK50 else ('mark-iv-hd.glb' if HD else 'mark-iv.glb')),export_apply=True,
    export_format='GLB',export_yup=True,export_animations=False,export_texcoords=MK50,
    export_cameras=False,export_lights=False,export_extras=False)
print('Pivots',len(groups),'Source triangles',sum(len(f.vertices)-2 for obs in groups.values() for f in obs[0].data.polygons))
