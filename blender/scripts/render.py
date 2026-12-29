import bpy,math,sys
from pathlib import Path
from mathutils import Vector
root=Path(__file__).resolve().parents[1]
bpy.ops.wm.open_mainfile(filepath=str(root/'source/Avenboom.blend'))
scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=12;scene.cycles.max_bounces=5
scene.cycles.use_adaptive_sampling=True;scene.cycles.adaptive_threshold=.055
import _cycles
scene.cycles.use_denoising=getattr(_cycles,"with_openimagedenoise",False); scene.render.resolution_percentage=100
scene.render.resolution_x=900;scene.render.resolution_y=1120
scene.view_settings.view_transform='AgX';scene.view_settings.look='AgX - Medium High Contrast'
def aim(o,target):o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
for i,(pos,color,power,w,h) in enumerate([
    ((-1.5,-1.5,1.6),(1,.81,.65),115,1.4,2.5),((1.5,-.6,.8),(.75,.85,1),85,.34,2.6),
    ((-.55,.75,.4),(.28,.6,1),115,.24,2.8),((.85,.65,.3),(1,.34,.16),65,.23,2.3),
    ((0,-1.2,-1.6),(1,.73,.45),29,1.6,.18),((.35,-2.2,.27),(.75,.88,1),32,.85,.15)]):
    light=bpy.data.lights.new(str(i),'AREA');light.shape='RECTANGLE';light.color=color;light.energy=power;light.size=w;light.size_y=h
    o=bpy.data.objects.new('Softbox',light);scene.collection.objects.link(o);o.location=pos;aim(o,(0,0,-.38))
cam=bpy.data.cameras.new('Lens');o=bpy.data.objects.new('Camera',cam);scene.collection.objects.link(o);scene.camera=o
cam.lens=57;o.location=(.54,-3.58,-.11);aim(o,(0,0,-.57))
scene.render.filepath=str(root/'exports/Inspection.png');bpy.ops.render.render(write_still=True)
scene.render.resolution_x=1120;scene.render.resolution_y=900
o.location=(-.24,-1.19,.105);aim(o,(0,0,-.02));cam.lens=62
scene.render.filepath=str(root/'exports/Detail.png');bpy.ops.render.render(write_still=True)
print('AVENBOOM Cycles renders complete')
