import bpy,json,struct
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from math import sin,cos,pi
from PIL import Image

root=Path(__file__).resolve().parents[1];out=root/'exports'
data=json.loads((out/'assembly.json').read_text()); manifest={x['mesh']:x for x in data['parts']}
assert (out/'Workshop.usdc').stat().st_size>1000
for group in data['tiles']:
    for channel in ['BaseColor','Metallic','Roughness','Coat','Emissive','HexNormal','AO']:
        for ext in ['png','webp']:
            with Image.open(root/'textures'/group/(channel+'.'+ext)) as image:
                assert image.size==(4096,4096)
                image.verify()

def check_liner(objs):
    pivots={p['id']:Vector(p['pivot']) for p in data['parts']}
    margins=[];joins={}
    for ref in data['reference']:
        obj=objs[ref['mesh']];mesh=obj.data
        tree=BVHTree.FromPolygons([obj.matrix_world @ v.co for v in mesh.vertices],[p.vertices[:] for p in mesh.polygons])
        a,b=[pivots[ref[k]] for k in ('start','end')]
        axis=(b-a).normalized();u=axis.orthogonal().normalized();v=axis.cross(u)
        for step in range(9):
            for i in range(24):
                angle=(i+.5)*pi/12
                dist=tree.ray_cast(a.lerp(b,step/8),cos(angle)*u+sin(angle)*v)[3]
                assert dist is not None, (obj.name,step,i)
                margins.append(dist/ref['bodyRadius']-1)
        for key,point,direction in [('start',a,-axis),('end',b,axis)]:
            depth=tree.ray_cast(point,direction)[3]
            joins.setdefault(ref[key],[]).append(depth or 0)
    expected={'Chest','Spine','Pelvis','Cowl'}|{n+s for s in 'LR' for n in ('Upper','Fore','Palm','Thigh','Shin','Boot')}
    assert set(joins)==expected and len(data['reference'])==15
    gaps=[k for k,depth in joins.items() if min(depth)<.01]
    assert not gaps and min(margins)>=.05,(gaps,min(margins))
    print('AVENBOOM reference minimum',round(min(margins)*100,2),'% gaps',len(gaps))
for f in ['Avenboom.glb','Web.glb','Avenboom.fbx','Web.fbx','Workshop.fbx']:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    path=str(out/f);skinned=f.startswith('Avenboom')
    if f.endswith('fbx'):bpy.ops.import_scene.fbx(filepath=path,use_anim=False)
    else:bpy.ops.import_scene.gltf(filepath=path,disable_bone_shape=True)
    objs={o.name:o for o in bpy.context.scene.objects if o.type=='MESH'}
    assert set(objs)==set(manifest), (f,len(objs), list(set(manifest)-set(objs))[:5])
    check_liner(objs)
    if skinned:
        rig=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
        assert set(rig.data.bones.keys())=={p['id'] for p in data['parts']}
        assert all(o.vertex_groups.get(manifest[k]['id']) is not None for k,o in objs.items())
    else:
        assert max((o.matrix_world.translation-Vector(manifest[k]['pivot'])).length for k,o in objs.items())<.001
    heights=[(obj.matrix_world@Vector(pt)).z for key,obj in objs.items() if key.startswith('P_') for pt in obj.bound_box]
    h=max(heights)-min(heights);assert 1.60<h<2.1,(f,h)
    assert all(o.data.uv_layers and len(o.data.materials)>0 for o in objs.values())
    print('AVENBOOM',f,len(objs),round(h,4),'m',sum(len(o.data.loop_triangles) for o in objs.values()),'triangles')
