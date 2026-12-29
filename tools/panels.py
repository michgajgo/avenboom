"""Convert the supplied Iron Man and Iron Man Helmet models into rigid pieces.
Run python tools/panels.py <iron_man.glb> <iron_man_helmet.glb> with Blender,
NumPy, SciPy and Pillow installed. Source-specific dimensions are in mesh units.
"""
from pathlib import Path
import io
import json
import struct
import subprocess
import sys
import tempfile
import numpy as np
from PIL import Image, ImageChops
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial.transform import Rotation

out = Path(__file__).resolve().parents[1] / 'public' / 'armor'
out.mkdir(parents=True,exist_ok=True)
body, helmet = map(Path, sys.argv[1:])

def read(path):
    data = path.read_bytes()
    end = 20 + int.from_bytes(data[12:16], 'little')
    info = json.loads(data[20:end])
    def view(idx):
        v = info['bufferViews'][idx]
        start = end+8+v.get('byteOffset',0)
        return memoryview(data)[start:start+v['byteLength']]
    def accessor(idx):
        m = info['accessors'][idx]
        dtype = {5126:'<f4',5123:'<u2',5125:'<u4'}[m['componentType']]
        return np.frombuffer(view(m['bufferView']),dtype=dtype,
            count=m['count']*{'SCALAR':1,'VEC3':3,'VEC2':2}[m['type']],offset=m.get('byteOffset',0)).reshape(m['count'],-1)
    def image(idx):
        return Image.open(io.BytesIO(view(info['images'][info['textures'][idx]['source']]['bufferView'])))
    return info,accessor,image

def finish(image,name,width):
    def resized(idx,dim=1024):
        return image(idx).resize((dim,dim),Image.Resampling.LANCZOS)
    # The helmet is a specular/glossiness material. Its diffuse sheet is
    # nearly black over metals. Preserve the coloured specular component.
    color = resized(0,width).convert('RGB')
    if name=='mask':
        color = ImageChops.lighter(color,resized(1,width).convert('RGB'))
    color.save(out/(name+'.webp'),quality=95)
    glow = np.asarray(resized(2).convert('RGB')).max(axis=2)
    material = resized(1)
    if name=='mask':
        rough = ImageChops.invert(material.getchannel('A'))
        metal = material.getchannel('R')
    else:
        rough,metal = material.getchannel('G'),material.getchannel('B')
    Image.merge('RGB',(Image.fromarray(glow),rough,metal)).save(out/(name+'-surface.webp'),lossless=True)
    resized(3).convert('RGB').save(out/(name+'-normal.webp'),quality=91)

# Store each independent transform as one indexed primitive with unchanged UVs.
model = {'asset':{'version':'2.0','copyright':'Grant Riley & Ashwani-Tyagi, CC BY-NC 4.0. Adapted for Avenboom. See licenses/NOTICE.txt.'},
         'scene':0,'scenes':[{'nodes':[]}],'nodes':[],'meshes':[],'bufferViews':[],'accessors':[]}
blob = bytearray()
def array(data,fmt):
    idx = len(model['bufferViews'])
    kind = 'SCALAR' if fmt!='<f4' else 'VEC'+str(data.shape[1])
    entry = {'bufferView':idx,'componentType':{'<f4':5126,'<u2':5123,'<u4':5125}[fmt],
             'count':len(data),'type':kind}
    data = data.astype(fmt)
    if kind=='VEC3':
        entry.update(min=data.min(axis=0).tolist(),max=data.max(axis=0).tolist())
    model['accessors'].append(entry)
    model['bufferViews'].append({'buffer':0,'byteOffset':len(blob),'byteLength':data.nbytes})
    blob.extend(data.tobytes())
    blob.extend(bytes(-len(blob)%4))
    return idx

def panel(name,xyz,normal,uv,tris):
    normal = normal/np.maximum(np.linalg.norm(normal,axis=1,keepdims=True),1e-8)
    attrs = dict(POSITION=array(xyz,'<f4'),NORMAL=array(normal,'<f4'),TEXCOORD_0=array(uv,'<f4'))
    indices = array(tris.ravel(),'<u2' if len(xyz)<65535 else '<u4')
    idx = len(model['meshes'])
    model['meshes'].append({'name':name,'primitives':[dict(attributes=attrs,indices=indices)]})
    model['nodes'].append({'name':name,'mesh':idx})
    model['scenes'][0]['nodes'].append(idx)

def axes(v):
    return np.asarray(v)[...,[0,2,1]]*[1.,1.,-1.]

with tempfile.TemporaryDirectory() as d:
    temp = Path(d)/'helmet.npz'
    subprocess.run(['blender','-b','-t','2','--factory-startup','--python-exit-code','1',
        '-P',str(Path(__file__).with_name('helmet.py')),'--',str(helmet),str(temp)],check=True)
    for name,data in np.load(temp).items():
        rows,tris = np.unique(data,axis=0,return_inverse=True)
        scale = np.array([.157,.163,.136])
        panel(name,axes(rows[:,:3]-[0,0,2.22])*scale,axes(rows[:,3:6])/scale,rows[:,6:],tris)

a,accessor,image = read(body)
p,n,u,t = [],[],[],[]
for m in a['meshes']:
    k = m['primitives'][0]
    t.append(accessor(k['indices']).astype(int).reshape(-1,3)+sum(map(len,p)))
    for arr,name in zip([p,n,u],['POSITION','NORMAL','TEXCOORD_0']):
        arr.append(accessor(k['attributes'][name]))
p,n,u,t = map(np.concatenate,[p,n,u,t])
# Weld only for connected component detection. Retain every original seam.
_,idx = np.unique(np.round(p,2),axis=0,return_inverse=True)
idx = idx.ravel()
tri = idx[t]
e = coo_matrix((np.ones(len(t)*3),(tri.ravel(),tri[:,[1,2,0]].ravel())),shape=(idx.max()+1,)*2)
count,c = connected_components(e,directed=False)
c = c[idx]
centers = p[t].mean(axis=1)
parts = {}
def add(key,face_indices):
    parts.setdefault(key,[]).append(face_indices)

for label in range(count):
    points = p[c==label]
    low,high = points.min(0),points.max(0)
    x,y,z = (low+high)*.5
    side = 'R' if x>0 else 'L'
    x = abs(x)
    faces = np.flatnonzero(c[t[:,0]]==label)
    # The source includes a few disconnected flat decal scraps outside
    # the gauntlets. They would float when the elbow and forearm separate.
    if x>425 and 1410<z<1640 and len(points)<=8:
        continue
    if z>2030:
        continue  # replaced with the separately supplied helmet
    if x<54 and y<-170 and 1730<z<1840:
        name = 'Reactor'
    elif z<1130 and x<300:
        if low[2]<100 and high[2]>1100:
            # A continuous strip behind the knee runs through both bones.
            cut = centers[faces,2]>700
            add('Thigh'+side,faces[cut])
            faces = faces[~cut]
            name = 'Shin'+side
        else:
            name = ('Boot' if z<=183 else 'Shin' if z<=575 else 'Knee' if z<=722 else 'Thigh')+side
    elif x>247 or (x>207 and z>=1735 and abs(y)<73):
        if x>350 and z<1275:
            if z<1152 or (y<-105 and z<1235):
                finger = 0 if y<-105 and z>=1150 else 1 if y<-70 else 2 if y<-30 else 3 if y<12 else 4
                name = 'Digit'+side+str(finger)
            else:
                name = 'Palm'+side
        else:
            name = ('Shoulder' if z>=1820 else 'Upper' if z>1610 else 'Elbow' if z>1530 else 'Fore')+side
    elif x<30 and 1960<z<=2030 and abs(y)<45:
        name = 'Neck'
    else:
        name = 'Pelvis' if z<=1345 else 'Spine' if z<1599 else 'Chest'
    add(name,faces)

pivots = dict(Chest=(0,30,1880),Neck=(0,30,1880),Reactor=(0,-195,1789),
              Spine=(0,15,1560),Pelvis=(0,0,1240))
links = {}
for side,s in [('R',1),('L',-1)]:
    for names,point in [('Upper Shoulder',(s*266,30,1880)),('Elbow Fore',(s*348,35,1565)),
                        ('Palm',(s*455,-18,1275)),('Thigh',(s*119,0,1240)),
                        ('Knee Shin',(s*165,-24,667)),('Boot',(s*197,0,130))]:
        for name in names.split():
            pivots[name+side] = point
    for start,end in [('Upper','Fore'),('Fore','Palm'),('Thigh','Shin'),('Shin','Boot')]:
        links[start+side] = end+side

for name,groups in parts.items():
    faces = t[np.concatenate(groups)]
    s = 1 if 'R' in name else -1
    if name.startswith('Digit'):
        thumb = name[-1]=='0'
        axis = 1 if thumb else 2
        z = p[faces,axis]
        fractions = (z.max()-z.mean(axis=1))/np.ptp(z)
        segment = np.digitize(fractions,[.41,.74])
        for k in range(3):
            ids,ix = np.unique(faces[segment==k],return_inverse=True)
            rot = Rotation.from_euler('y',s*np.pi/2)
            if thumb:
                rot = Rotation.from_euler('z',-s*np.pi/2)*Rotation.from_euler('y',s*np.pi/2)
            xyz = rot.apply(axes(p[ids]))
            xyz -= (xyz.min(0)+xyz.max(0))/2
            xyz /= [510,np.ptp(xyz[:,1])/.089,510]
            # Author each phalanx at its rest length. No animated stretching.
            length=[.066,.083,.094,.086,.068][int(name[6])]*[1,.81,.67][k]
            xyz[:,1] = (xyz[:,1]-.042)*length/.084
            panel('Finger'+name[5]+str(3*int(name[6])+k),xyz,rot.apply(axes(n[ids]))*[1,.084/length,1],u[ids],ix)
        continue
    ids,ix = np.unique(faces,return_inverse=True)
    points = axes(p[ids]-pivots[name])/492
    normals = axes(n[ids])
    rot = Rotation.identity()
    if name in links:
        axis = axes(pivots[links[name]])-axes(pivots[name])
        axis /= np.linalg.norm(axis)
        rot = Rotation.from_quat([*np.cross(axis,[0,-1,0]),1-axis[1]])
    elif name.startswith('Palm'):
        rot = Rotation.from_euler('y',s*np.pi/2)
    panel(name,rot.apply(points),rot.apply(normals),u[ids],ix)
model['buffers'] = [{'byteLength':len(blob)}]
header = json.dumps(model,separators=(',',':')).encode()
header += b' '*(-len(header)%4)
with (out/'suit.glb').open('wb') as f:
    f.write(struct.pack('<4sIII4s',b'glTF',2,28+len(header)+len(blob),len(header),b'JSON'))
    f.write(header)
    f.write(struct.pack('<I4s',len(blob),b'BIN\0'))
    f.write(blob)
finish(image,'body',2048)
finish(read(helmet)[2],'mask',2048)
