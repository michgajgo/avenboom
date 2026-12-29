"""Blender 4.3: blender -b --python-exit-code 1 -P blender/scripts/build_master.py"""
import bpy,sys,runpy,math,json,bmesh
from pathlib import Path
from mathutils import Vector,Matrix
from math import pi,cos,sin
import numpy as np

base=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(base/'scripts'))
from nano import bake, liners
out=base/'exports'
tex=base/'textures'
for p in (out,tex,base/'source'): p.mkdir(parents=True,exist_ok=True)
sys.argv.extend(['--avenboom-master','--high'])
factory=runpy.run_path(str(base.parent/'tools/forge.py'))
scene=bpy.context.scene
scene.unit_settings.scale_length=1
scene.render.threads_mode='FIXED'; scene.render.threads=2
scene.world.color=(.018,.023,.04)
materials=factory['mats']
palette={}
for name,m in materials.items():
    color,metal,rough=factory['palette'][name]
    rgb=tuple(int(color[i:i+2],16)/255 for i in (0,2,4))
    linear=tuple(x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4 for x in rgb)+(1,)
    coat=1. if name in ('Candy','Ruby','Crimson','Wine') else .18
    n=m.node_tree.nodes.get('Principled BSDF'); m.diffuse_color=linear
    for key,value in [('Base Color',linear),('Coat Weight',coat),('Coat Roughness',.065)]: n.inputs[key].default_value=value
    glow=3.5 if name in ('Plasma','Arc') else 0
    palette[name]=dict(name=name,color='#'+color,metallic=metal,roughness=rough,coat=coat,glow=glow)

# One reusable brushed micro-surface tile; other constant PBR channels are lossless swatches.
rng=np.random.default_rng(17)
def texture(name,rgb,data=True):
    arr=np.asarray(rgb,dtype=np.float32)
    if arr.ndim==1: arr=np.broadcast_to(arr,(4,4,3))
    h,w=arr.shape[:2]; im=bpy.data.images.new(name,w,h,alpha=False,is_data=data)
    im.pixels.foreach_set(np.dstack((arr,np.ones((h,w),np.float32))).astype(np.float32).ravel())
    im.filepath_raw=str(tex/(name+'.png')); im.file_format='PNG'; im.save()
    return im
groups=bake(tex,palette)
normal=bpy.data.images.load(str(tex/'armor_shell/HexNormal.png'))
normal.colorspace_settings.name='Non-Color'
for name,m in materials.items():
    v=palette[name]; basecolor=m.diffuse_color[:3]
    texture(name+'_Base',basecolor,False); texture(name+'_ORM',(1,v['roughness'],v['metallic']))
    texture(name+'_Coat',(v['coat'],.065,0)); texture(name+'_Emission',basecolor if v['glow'] else (0,0,0),False)
    if v['glow']: continue
    nodes=m.node_tree.nodes; links=m.node_tree.links
    img=nodes.new('ShaderNodeTexImage'); img.image=normal
    nm=nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value=.45
    links.new(img.outputs[0],nm.inputs[1]); links.new(nm.outputs[0],nodes.get('Principled BSDF').inputs['Normal'])

parts={}; parents={}; pivots={}; gantry={}; metal=.405
def register(obj,key,location,parent='',stage=False):
    obj.name=('G_' if stage else 'P_')+key; obj.data.name=obj.name
    obj.location=location; (gantry if stage else parts)[key]=obj
    parents[key]=parent; pivots[key]=Vector(location)

def parent_for(k):
    fixed={'Spine':'Pelvis','Chest':'Spine','Neck':'Chest','Cowl':'Neck','Jaw':'Cowl','Visor':'Cowl','Reactor':'Chest'}
    if k.startswith('Abs'):return 'Spine'
    s=k[-1]; chain={'Shoulder':'Upper','Upper':'Chest','Elbow':'Fore','Fore':'Upper','Palm':'Fore','Thigh':'Pelvis','Knee':'Shin','Shin':'Thigh','Boot':'Shin','Pectoral':'Chest'}
    par=chain.get(k[:-1]);return fixed.get(k,par+('' if par in ['Chest','Pelvis'] else s) if par else '')

bpy.context.view_layer.update()
for key,objects in factory['groups'].items():
    obj=objects[0]; orig=obj.matrix_world.translation.copy(); obj.parent=None
    obj.matrix_basis=Matrix.Identity(4)
    if key=='Digit': continue
    obj.data.transform(Matrix.Diagonal((metal,metal,metal,1)))
    pos=orig*metal
    if key in ('Jaw','Visor'):
        offset=Vector((0,-.017,.045 if key=='Visor' else -.036)); pos+=offset;obj.data.transform(Matrix.Translation(-offset))
    register(obj,key,pos,parent_for(key))
for o in list(factory['parts'].values()):bpy.data.objects.remove(o,do_unlink=True)
digit=factory['groups']['Digit'][0]
for sign,s in [(-1,'L'),(1,'R')]:
    for i in range(5):
        for j in range(3):
            key=f'Digit{i}{j}{s}'; obj=digit.copy();obj.data=digit.data.copy();scene.collection.objects.link(obj)
            start=Vector((sign*(i-1.5)*.023,0,-.085)) if i<4 else Vector((-sign*.048,-.007,-.036))
            rot=Matrix.Rotation((sign*.74 if i==4 else (1.5-i)*.045*sign),4,'Y')
            obj.data.transform(rot @ Matrix.Scale(metal*(1-j*.08),4))
            register(obj,key,pivots['Palm'+s]+start+rot@Vector((0,0,-j*.031)),f'Digit{i}{j-1}{s}' if j else 'Palm'+s)
bpy.data.objects.remove(digit,do_unlink=True)

def hardware(key,pivot,parent='',stage=True):
    bm=bmesh.new(); mats=[]; pivot=Vector(pivot)
    def shape(at,size,mat='Steel',axis=None,angle=0):
        if mat not in mats:mats.append(mat)
        if axis:
            direction=Vector(axis).normalized(); orient=direction.to_track_quat('Z','Y').to_matrix().to_4x4()
            result=bmesh.ops.create_cone(bm,cap_ends=True,cap_tris=False,segments=24,radius1=size[0],radius2=size[0],depth=size[1])
        else:
            orient=Matrix.Rotation(angle,4,'Y') @ Matrix.Diagonal((*size,1)); result=bmesh.ops.create_cube(bm,size=1)
        verts=result['verts']; bmesh.ops.transform(bm,verts=verts,matrix=Matrix.Translation(Vector(at)-pivot)@orient)
        for v in verts:
            for f in v.link_faces:f.material_index=mats.index(mat)
    def finish():
        mesh=bpy.data.meshes.new(key); bm.to_mesh(mesh);bm.free()
        for m in mats:mesh.materials.append(materials[m])
        obj=bpy.data.objects.new(key,mesh); scene.collection.objects.link(obj);register(obj,key,pivot,parent,stage)
        bev=obj.modifiers.new('Machined edges','BEVEL');bev.width=.0017;bev.segments=4;bev.harden_normals=True
        obj.modifiers.new('Hard surface','WEIGHTED_NORMAL')
    return shape,finish

floor=-1.535
for sign,s in [(-1,'L'),(1,'R')]:
    add,end=hardware('Flap'+s,(sign*.162,.112,.016),'Chest',False)
    add((sign*.145,.129,-.085),(.114,.033,.231),'Candy',angle=-sign*.19)
    for i in range(7):add((sign*(.158-i*.005),.15,-.025-i*.022),(.086,.012,.012),'Steel')
    add((sign*.162,.121,.007),(.015,.118),'Titanium',(1,0,0)); end()
    add,end=hardware('Rails'+s,(sign*.077,.094,-.22),'Spine',False)
    for i in range(10):add((sign*.081,.098,-.16-.033*i),(.031,.033,.026),'Titanium')
    add((sign*.081,.092,-.31),(.014,.36),'Steel',(0,0,1));end()
    x=sign*.89
    add,end=hardware('Hatch'+s,(x,.32,-.42))
    add((x,.41,-.42),(.42,.095,2.28));add((x,.351,-.42),(.31,.035,2.14),'Carbon')
    for i in range(18):
        add((x,.32,.55-.11*i),(.265,.05,.078),'Steel',angle=.09*sign)
        add((x-sign*.16,.319,.55-.11*i),(.012,.011,.09),'Plasma')
    end()
    for j,z in enumerate([-.1,-.96]):
        k=s+str(j); tx=sign*.42; h=.24 if j==0 else -.3
        add,end=hardware('Boom'+k,(x,.23,z))
        add((x,.23,z+h/2),(.124,.14,abs(h)),'Steel')
        for a in [-1,1]:add((x+a*.069,.23,z+h/2),(.014,abs(h)),'Titanium',(0,0,1))
        for dz in [0,h]:
            for r,y,m in [(.091,.215,'Carbon'),(.071,.161,'Titanium'),(.049,.14,'Bronze'),(.036,.128,'Steel'),(.009,.119,'Plasma')]:add((x,y,z+dz),(r,.057),m,(0,1,0))
        end();add,end=hardware('Reach'+k,(x,.23,z+h),'Boom'+k)
        axis=Vector((tx-x,-.23,-h)); center=Vector((x,.23,z+h))+axis*.5
        for a in [-1,1]:add(center+Vector((0,a*.035,0)),(.027,axis.length),'Titanium',axis)
        add(center-axis*.17,(.072,axis.length*.54),'Steel',axis)
        for i in range(6):add(center-axis*(.38-i*.063),(.076,.009),'Bronze',axis)
        end();add,end=hardware('Clamp'+k,(tx,0,z),'Reach'+k)
        add((tx,0,z),(.062,.109),'Steel',(0,1,0))
        for a in [-1,1]:
            add((tx-sign*.061,0,z+a*.049),(.125,.048,.027),'Bronze',angle=sign*a*.32)
            add((tx-sign*.121,0,z+a*.055),(.026,.058,.048),'Titanium')
        end()
add,end=hardware('Deck',(0,0,floor));add((0,0,floor-.084),(1.14,.145),'Steel',(0,0,1))
for i in range(48):
    t=2*pi*i/48
    for r,rad,m in [(.91,.03,'Titanium'),(.78,.014,'Plasma')]:add((r*cos(t),r*sin(t),floor-.009),(rad,.012),m,(0,0,1))
end()

def select(obs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:o.select_set(True)
    bpy.context.view_layer.objects.active=obs[0]
reference=liners(pivots,register,materials['Carbon'])
allmesh={**parts,**gantry};select(list(allmesh.values()))
bpy.ops.object.convert(target='MESH')
for o in allmesh.values():
    # Stable box projection for repeating detail maps, independent of FBX up axis.
    mesh=o.data; uv=mesh.uv_layers.new(name='Detail'); xyz=np.empty(len(mesh.vertices)*3,np.float32)
    mesh.vertices.foreach_get('co',xyz); idx=np.empty(len(mesh.loops),np.int32);mesh.loops.foreach_get('vertex_index',idx)
    norms=np.empty(len(mesh.loops)*3,np.float32);mesh.loops.foreach_get('normal',norms)
    axis=np.argmax(abs(norms.reshape(-1,3)),axis=1); points=xyz.reshape(-1,3)[idx]
    uv.data.foreach_set('uv',np.take_along_axis(points,(axis[:,None]+[1,2])%3,axis=1).ravel()*3)

bpy.context.view_layer.update()
def make_rig():
    arm=bpy.data.armatures.new('Avenboom');rig=bpy.data.objects.new('ArmorRig',arm);scene.collection.objects.link(rig);select([rig]);bpy.ops.object.mode_set(mode='EDIT')
    for k,p in pivots.items():
        bone=arm.edit_bones.new(k);bone.head=p;bone.tail=p+Vector((0,0,.025))
    for k,par in parents.items():
        if par:arm.edit_bones[k].parent=arm.edit_bones[par]
    bpy.ops.object.mode_set(mode='OBJECT')
    for k,o in allmesh.items():
        o.parent=rig;vg=o.vertex_groups.new(name=k);vg.add(list(range(len(o.data.vertices))),1,'REPLACE')
        o.modifiers.new('Rigid bind','ARMATURE').object=rig
    return rig

def fbx(name,objs):
    select(objs);bpy.ops.export_scene.fbx(filepath=str(out/(name+'.fbx')),use_selection=True,add_leaf_bones=False,
        use_mesh_modifiers=True,bake_anim=False,axis_forward='-Z',axis_up='Y',apply_scale_options='FBX_SCALE_UNITS',path_mode='STRIP')
def glb(name,objs):
    select(objs);bpy.ops.export_scene.gltf(filepath=str(out/(name+'.glb')),use_selection=True,export_format='GLB',export_yup=True,
        export_animations=False,export_skins=True,export_all_influences=False,export_extras=True)

manifest=dict(unit='m',axis='Blender Z-up, -Y front',widthScale=1.0,materials=list(palette.values()),
    reference=reference,tiles=groups,duration=4.2,retract=2.4,
    parts=[dict(id=k,mesh=o.name,parent=parents[k],pivot=list(pivots[k]),stage=k in gantry) for k,o in allmesh.items()],
    cues=[dict(id=k,time=t) for k,t in [('Hatch',0),('Chest',.35),('Arms',.54),('Body',1.24),('ArmsLock',1.38),('Gloves',1.75),('Legs',2.42),('Boots',2.95),('Helmet',3.85),('Visor',3.85),('Ignition',4.08),('Ready',4.2)]])
(out/'assembly.json').write_text(json.dumps(manifest,indent=2))
fbx('Workshop',list(allmesh.values()))
if 'usd_export' in dir(bpy.ops.wm):
    bpy.ops.wm.usd_export(filepath=str(out/'Workshop.usdc'),selected_objects_only=True,export_animation=False)
else:
    import subprocess
    with subprocess.Popen(['python3',str(base/'scripts/usd_mesh.py'),str(out/'Workshop.usdc')],stdin=subprocess.PIPE,text=True) as job:
        for k,obj in allmesh.items():
            m=obj.data
            json.dump([obj.name,list(obj.location),[list(v.co) for v in m.vertices],
                [p.loop_total for p in m.polygons],[l.vertex_index for l in m.loops],
                [list(t.uv) for t in m.uv_layers.active.data],
                [[list(a.diffuse_color[:3]),a.metallic,a.roughness] for a in m.materials],
                [p.material_index for p in m.polygons]],job.stdin)
            job.stdin.write('\n')
    if job.returncode: raise RuntimeError('OpenUSD export failed')
rig=make_rig();select([rig,*allmesh.values()]);bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=str(base/'source/Avenboom.blend'),compress=True)
fbx('Avenboom',[rig,*allmesh.values()]);glb('Avenboom',[rig,*allmesh.values()])
for k,o in allmesh.items():
    o.parent=None; o.modifiers.clear();o.vertex_groups.clear()
    if len(o.data.polygons)>380 and not k.startswith('Inner') and k not in ['Visor','Reactor','Cowl']:
        mod=o.modifiers.new('Web','DECIMATE');mod.ratio=.26 if k in parts else .45
select(list(allmesh.values()));bpy.ops.object.convert(target='MESH')
fbx('Web',list(allmesh.values()));glb('Web',list(allmesh.values()))
print('AVENBOOM',bpy.app.version_string,'parts',len(parts),'gantry',len(gantry),'web triangles',sum(len(o.data.loop_triangles) for o in allmesh.values()))
