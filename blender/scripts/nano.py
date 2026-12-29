"""Tiling PBR bakes (not a camera projection) and closed, bone-local carbon liners."""
from math import pi, sin, cos
from mathutils import Vector
import bpy
import numpy as np
from PIL import Image


def bake(folder, palette, resolution=4096):
    # Periodic odd-row hexagonal lattice; the height derivative wraps at both seams.
    u = np.arange(resolution, dtype=np.float32) / resolution
    x, y = u[None, :] * 56, u[:, None] * 64
    def metric(x, y):
        dx, dy = abs(x - np.rint(x)), abs(y - np.rint(y)) * 1.73205
        return np.maximum(dx, dx*.5 + dy*.866025)
    line = np.clip((np.minimum(metric(x,y), metric(x+.5,y+.5))-.42)*15, 0, 1)
    groups = dict(armor_shell='Candy', undersuit='Carbon', visor='Champagne', arc_core='Arc', repulsors='Plasma')
    import os
    if os.getenv('AVENBOOM_REUSE_TILES')=='1': return groups
    for group, finish in groups.items():
        v = palette[finish]
        rgb = np.array(list(bytes.fromhex(v['color'][1:])), dtype=np.float32) / 255
        path = folder/group
        path.mkdir(exist_ok=True)
        def write(key, field):
            pixels = np.rint(np.clip(field,0,1)*255).astype(np.uint8)
            im = Image.fromarray(pixels)
            im.save(path/(key+'.png'), compress_level=3)
            im.save(path/(key+'.webp'), lossless=True, method=1)
        strength = .45 if group=='undersuit' else .12
        albedo = rgb*(1-strength*line[...,None])
        write('BaseColor',albedo)
        write('Metallic',v['metallic']*(1-.06*line))
        write('Roughness',v['roughness']+.14*line)
        write('AO',1.-.52*line)
        write('Coat',v['coat']*(1-.22*line))
        write('Emissive',albedo if v['glow'] else np.zeros_like(albedo))
        slope = [(np.roll(line,1,i)-np.roll(line,-1,i))*strength for i in (1,0)]
        n = np.stack([*slope,np.ones_like(line)], axis=2)
        write('HexNormal',.5+.5*n/np.linalg.norm(n,axis=2,keepdims=True))
    return groups


def liners(pivots, register, material):
    # Reference body radii in metres. Socket centres are shared by both
    # adjoining capsules so their round ends also intersect during flexion.
    spans = [('Chest','Spine',.112), ('Spine','Pelvis',.095), ('Chest','Cowl',.052)]
    for side in 'LR':
        spans.extend([('Chest','Upper'+side,.057), ('Upper'+side,'Fore'+side,.046),
                      ('Fore'+side,'Palm'+side,.037), ('Pelvis','Thigh'+side,.064),
                      ('Thigh'+side,'Shin'+side,.057), ('Shin'+side,'Boot'+side,.042)])
    refs = []
    for a,b,body in spans:
        start,end = pivots[a],pivots[b]
        axis = end-start
        rotation = axis.to_track_quat('Z','Y')
        radius = body*1.075
        key = 'Inner'+b
        verts,faces = [],[]
        count = 32
        for j in range(16):
            lat = ((j if j<8 else j-1)/7-1)*pi*.49
            z = radius*sin(lat)+(axis.length if j>=8 else 0)
            for k in range(count):
                t = k*2*pi/count
                verts.append(rotation @ Vector((cos(t)*radius*cos(lat),sin(t)*radius*cos(lat),z)))
                if j:
                    i = j*count+k
                    n = j*count+(k+1)%count
                    faces.append((i-count,n-count,n,i))
        faces.extend([tuple(reversed(range(count))),tuple(range(len(verts)-count,len(verts)))])
        mesh = bpy.data.meshes.new(key)
        mesh.from_pydata(verts,[],faces)
        mesh.materials.append(material)
        for polygon in mesh.polygons: polygon.use_smooth=True
        obj = bpy.data.objects.new(key,mesh)
        bpy.context.scene.collection.objects.link(obj)
        register(obj,key,start,a)
        refs.append(dict(mesh=obj.name,start=a,end=b,bodyRadius=body))
    return refs
