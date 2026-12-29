import bpy,json,struct
from pathlib import Path
from mathutils import Vector

root=Path(__file__).resolve().parents[1];out=root/'exports'
data=json.loads((out/'assembly.json').read_text()); manifest={x['mesh']:x for x in data['parts']}
for f in ['Avenboom.glb','Web.glb','Avenboom.fbx','Web.fbx','Workshop.fbx']:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    path=str(out/f);skinned=f.startswith('Avenboom')
    if f.endswith('fbx'):bpy.ops.import_scene.fbx(filepath=path,use_anim=False)
    else:bpy.ops.import_scene.gltf(filepath=path,disable_bone_shape=True)
    objs={o.name:o for o in bpy.context.scene.objects if o.type=='MESH'}
    assert set(objs)==set(manifest), (f,len(objs), list(set(manifest)-set(objs))[:5])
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
