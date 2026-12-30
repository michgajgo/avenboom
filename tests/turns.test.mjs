import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {solve, studio} from '../src/rig.ts'
import {vec} from '../src/suit.ts'

const aspect=.75
function sample(yaw){
  const pose=[],world=[]
  const put=(i,x,y,z=0)=>{
    const p=vec(x,y,z).applyAxisAngle(vec(0,1),yaw)
    pose[i]={x:.5-p.x*.15/aspect,y:.28-p.y*.15,z:-p.z*.15/aspect,visibility:.98}
    world[i]={x:-p.x*.34,y:-p.y*.34,z:-p.z*.34}
  }
  for(let i=0;i<33;i++)put(i,0,.53,.2)
  for(const [i,s] of [-1,1].entries()){
    put(7+i,s*.185,.54)
    put(11+i,s*.50,0)
    put(13+i,s*.71,-.62,-.012)
    put(15+i,s*.86,-1.23,.163)
    for(const j of [17,19,21])put(j+i,s*.88,-1.46,.16)
    put(23+i,s*.24,-1.39)
    put(25+i,s*.32,-2.54,.076)
    put(27+i,s*.388,-3.61,.012)
    put(29+i,s*.388,-3.74,-.08)
    put(31+i,s*.388,-3.74,.31)
  }
  return {pose,world,hands:[],face:[],rotation:[],anatomical:[]}
}
const close=(a,b,eps=1e-6)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b)

test('the deployed GLB has a UV mapped rigid panel for every tracked joint',()=>{
  const b=readFileSync('public/armor/suit.glb')
  assert.equal(b.readUInt32LE(8),b.length)
  const model=JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)))
  const names=model.nodes.map(n=>n.name)
  assert.deepEqual(names.sort(),Object.keys(studio(0,0).bones).sort())
  assert.equal(names.filter(n=>n.startsWith('Finger')).length,30)
  for(const m of model.meshes){
    const p=m.primitives[0],a=p.attributes
    assert.equal(model.accessors[a.POSITION].count,model.accessors[a.TEXCOORD_0].count)
    assert.equal(model.accessors[a.POSITION].count,model.accessors[a.NORMAL].count)
    assert.ok(model.accessors[p.indices].count>0)
  }
})
test('turning through both profiles and the back keeps the same width and all sockets connected',()=>{
  const f=solve(sample(0),aspect)
  for(let i=0;i<=180;i++){
    const yaw=i*Math.PI/90
    const goal=solve(sample(yaw),aspect)
    close(goal.unit,.15525)
    const face=vec(0,0,1).applyQuaternion(goal.bones.Chest.q)
    close(face.z,Math.cos(yaw),.025)
    close(face.x,Math.sin(yaw),.025)
    const before=f.bones.Chest.q.clone()
    f.follow(goal,16.67)
    f.follow(goal,16.67)
    assert.ok(f.bones.Chest.q.angleTo(before)<.065)
    for(const [name,b] of Object.entries(f.bones)){
      if(!b.parent)continue
      const parent=f.bones[b.parent]
      const socket=b.anchor.clone().applyQuaternion(parent.q).add(parent.pos)
      close(socket.distanceTo(b.pos),0)
      close(b.q.length(),1)
      close(b.scale.x,1)
      if(!name.startsWith('Finger'))close(b.scale.y,1)
    }
    for(const side of ['L','R']){
      const pos=n=>f.bones[n+side].pos
      close(pos('Fore').distanceTo(pos('Upper')),Math.hypot(82,5,315)/492)
      close(pos('Fore').distanceTo(pos('Palm')),Math.hypot(107,53,290)/492)
      close(pos('Knee').distanceTo(pos('Thigh')),Math.hypot(46,24,573)/492)
      close(pos('Boot').distanceTo(pos('Knee')),Math.hypot(32,24,537)/492)
    }
    close(f.bones.Cowl.q.angleTo(f.bones.Visor.q),0)
    close(f.bones.Chest.q.angleTo(f.bones.Reactor.q),0)
    const chest=f.bones.Chest
    close(f.core().distanceTo(vec(0,-.337,.492).applyQuaternion(chest.q).add(chest.pos)),0)
  }
})
test('one inverted observation or a briefly hidden wrist cannot flip the armor',()=>{
  const f=solve(sample(0),aspect)
  const reversed=solve(sample(Math.PI),aspect)
  for(let i=0;i<6;i++)f.follow(reversed,16)
  close(f.bones.Chest.q.w,1)
  const hidden=sample(.02)
  hidden.pose[16]={x:.01,y:.1,z:0,visibility:.04}
  const previous=f.bones.ForeR.local.clone()
  const goal=solve(hidden,aspect)
  for(let i=0;i<8;i++)f.follow(goal,16)
  close(f.bones.ForeR.local.angleTo(previous),0)
  f.follow(solve(sample(.02),aspect),17)
  assert.ok(f.bones.Chest.q.w>.999)
})
test('a sustained turn is accepted even after a discontinuity',()=>{
  const f=solve(sample(0),aspect)
  for(let i=0;i<50;i++)f.follow(solve(sample(2.75),aspect),22)
  assert.ok(vec(0,0,1).applyQuaternion(f.bones.Chest.q).z<-.9)
})

test('overhead, crossed arms, 90 degree head turn and missing hips stay rigid',()=>{
  const f=solve(sample(0),aspect)
  const root=f.unit
  for(let i=0;i<320;i++){
    const a=i*Math.PI/80
    const goal=sample(a)
    goal.fit={pad:1.06,head:1.06,spine:.93,width:1.08,upper:.94,fore:1.06,thigh:1.03,shin:1.08}
    for(let j=0;j<2;j++){
      const s=2*j-1
      const x=Math.sin(a)*s
      goal.pose[13+j].x=.5+.26*x
      goal.pose[13+j].y=.28+.2*Math.cos(a)
      goal.pose[15+j].x=.5-.3*x
      goal.pose[15+j].y=.28+.27*Math.cos(a)
      if(i%80>20&&i%80<60)goal.pose[23+j]= {x:0,y:2,z:.1,visibility:0}
    }
    const target=solve(goal,aspect)
    const q=target.bones.Chest.q.clone()
    target.head(q.multiply(q.clone().setFromAxisAngle(vec(0,1),Math.PI/2)))
    const before=Object.values(f.bones).map(b=>b.q.clone())
    f.follow(target,16.667)
    close(f.unit,root,.001)
    let j=0
    for(const [key,b] of Object.entries(f.bones)){
      assert.ok([...b.pos.toArray(),...b.q.toArray(),...b.scale.toArray()].every(Number.isFinite),key)
      close(b.q.length(),1)
      close(b.scale.x,b.scale.y);close(b.scale.y,b.scale.z)
      assert.ok(b.q.angleTo(before[j++])<1,key)
      if(key.startsWith('Fore'))assert.ok(b.local.x<=1e-7&&b.local.angleTo(q.clone().identity())<=2.61001)
      if(key.startsWith('Shin'))assert.ok(b.local.x>=-1e-7&&b.local.angleTo(q.clone().identity())<=2.37001)
    }
  }
})

test('each Mark 50 triangle has a rigid latch and normalized shading normals',()=>{
  const shader=readFileSync('src/metal.ts','utf8')
  assert.doesNotMatch(shader,/swell|vertex\.xyz\s*\+=\s*norm/)
  assert.match(shader,/norm\.y\s*\/=\s*pose\.w;\s*norm\s*=\s*normalize\(norm\);/)
  const b=readFileSync('public/armor/mark50.glb'),end=20+b.readUInt32LE(12)
  const gltf=JSON.parse(b.toString('utf8',20,end))
  function buffer(id){
    const a=gltf.accessors[id],v=gltf.bufferViews[a.bufferView]
    const Type={5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[a.componentType]
    return new Type(b.buffer,b.byteOffset+end+8+(v.byteOffset??0)+(a.byteOffset??0),a.count*({VEC2:2,VEC3:3}[a.type]??1))
  }
  const sockets=new Set()
  for(const m of gltf.meshes)for(const {attributes:a,indices} of m.primitives){
    const normal=buffer(a.NORMAL),uv=buffer(a.TEXCOORD_0),ix=buffer(indices)
    for(let j=0;j<ix.length;j+=3){
      const u=uv[ix[j]*2],v=uv[ix[j]*2+1]
      sockets.add(m.name+' '+u+' '+v)
      for(const id of [ix[j+1],ix[j+2]]){close(u,uv[id*2],1e-4);close(v,uv[id*2+1],1e-4)}
    }
    for(let j=0;j<normal.length;j+=3){
      const n=vec(normal[j],normal[j+1],normal[j+2]).divideScalar(1.06).normalize()
      close(n.length(),1,1e-3)
    }
  }
  assert.ok(sockets.size>300,sockets.size)
})

test('resolve the same fresh fingertip on the tracked reactor, not the wrist alone',()=>{
  const data=sample(0), f=solve(data,aspect)
  const p=f.core().multiplyScalar(f.unit).add(f.center)
  const core={x:.5-p.x/aspect,y:.5-p.y,z:0,visibility:.99}
  const wrist={...core,x:core.x+.28*f.unit/aspect}
  data.pose[15]=wrist
  data.world[15].z=-.14
  data.hands=[Array.from({length:21},()=>({...wrist}))]
  data.anatomical=['L']
  data.hands[0][8]=core
  const exact=solve(data,aspect)
  assert.ok(exact.contacts.L.distance<.001)
  assert.equal(exact.pressing,true)
  data.handsFresh=false
  assert.equal(solve(data,aspect).contacts.L,undefined)
  data.handsFresh=true
  data.world[15].z=-.57
  assert.equal(solve(data,aspect).contacts.L,undefined)
  data.world[15].z=-.13
  data.hands[0][8]=wrist
  data.hands[0][0]=data.pose[15]=core
  assert.ok(solve(data,aspect).contacts.L.distance>.22)
})
