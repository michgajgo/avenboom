"""Re-bake the supplied helmet in Blender world space, preserving split normals and UV seams."""
import sys
import bpy
import numpy as np

source, output = sys.argv[-2:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)
panels = {'Visor': [], 'Cowl': []}
for obj in bpy.context.scene.objects:
    if obj.type != 'MESH':
        continue
    mesh = obj.data
    mesh.calc_loop_triangles()
    matrix = obj.matrix_world
    normal_matrix = matrix.to_3x3().inverted().transposed()
    panel = 'Visor' if obj.name.startswith(('eye_low', 'face_low')) else 'Cowl'
    uv = mesh.uv_layers.active.data
    for tri in mesh.loop_triangles:
        for i in tri.loops:
            x, y, z = matrix @ mesh.vertices[mesh.loops[i].vertex_index].co
            a, b, c = (normal_matrix @ mesh.corner_normals[i].vector).normalized()
            u, v = uv[i].uv
            panels[panel].append((x, y, z, a, b, c, u, 1-v))
np.savez(output, **{k: np.array(v) for k, v in panels.items()})
