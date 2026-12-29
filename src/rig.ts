import * as T from 'three'
import type { Dot, Finding } from './vision'
import { classify, type Mode } from './gesture'
import { clamp, sides, vec, type Side } from './suit'
type Vector=T.Vector3
const DOWN=vec(0,-1)
const midpoint=(a:Vector,b:Vector)=>a.clone().lerp(b,.5)
const delta=(a:Vector,b:Vector)=>b.clone().sub(a)
const xy=(v:Vector)=>vec(v.x,v.y)
const rotation=(x=0,y=0,z=0)=>new T.Quaternion().setFromEuler(new T.Euler(x,y,z,'YXZ'))
const direction=(v:Vector)=>new T.Quaternion().setFromUnitVectors(DOWN,v.normalize())
const orientation=(right:Vector,up:Vector)=>{
  const y=up.clone().normalize()
  const z=right.clone().cross(y).normalize()
  if(z.lengthSq()<.01)return rotation()
  const x=y.clone().cross(z)
  return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,z))
}

export class Frame {
  pressing=false
  pressDepth?:number
  center=vec()
  unit=1
  mode:Record<Side,Mode>={L:'off',R:'off'}
  bones:Record<string,{pos:Vector,q:T.Quaternion,scale:Vector}>={}
  add(names:string,pos:Vector,q=rotation(),scale=vec(1,1,1)){
    for(const name of names.split(' '))this.bones[name]={pos:pos.clone(),q:q.clone(),scale:scale.clone()}
  }
  attach(name:string,bone:string,offset:Vector){
    const b=this.bones[bone]
    this.add(name,b.pos.clone().add(offset.multiply(b.scale).applyQuaternion(b.q)),b.q,b.scale)
  }
  bone(name:string,a:Vector,b:Vector,length:number,width=1){
    const v=delta(a,b)
    this.add(name,a,direction(v.clone()),vec(width,Math.max(.2,v.length()/length),width))
  }
  body(hip:Vector,q:T.Quaternion,waist:T.Quaternion,width:number){
    const k=hip.length()/1.4
    const scale=vec(width,k,1)
    this.add('Chest PectoralL PectoralR',vec(),q,scale)
    this.attach('Reactor','Chest',vec(0,-.337,.421))
    // Keep the emitter round under strong foreshortening.
    this.bones.Reactor.scale.y=width
    this.bones.Reactor.scale.z=1.12
    this.add('Spine Abs0 Abs1 Abs2 Abs3',hip.clone().multiplyScalar(.65/1.4),q.clone().slerp(waist,.32),vec(width*1.08,k,1.055))
    this.add('Pelvis',hip,waist,vec(width,1,1))
  }
  head(pos:Vector,q:T.Quaternion,size:number){
    this.add('Cowl Visor',pos,q,vec(size*1.035,size,size*1.03))
    const neck=pos.clone().add(vec(0,-.16*size,-.015).applyQuaternion(q))
    this.add('Neck',vec(),direction(neck.clone().negate()),vec(Math.sqrt(size),clamp(neck.length()/.256,.55,2.65),Math.sqrt(size)))
  }
  arm(side:Side,a:Vector,b:Vector,c:Vector,thickness:number,palmSize:number){
    this.bone('Upper'+side,a,b,.74,thickness)
    const q=this.bones['Upper'+side].q
    this.add('Shoulder'+side,a,rotation().slerp(q,.54),vec(thickness,thickness,thickness))
    this.bone('Fore'+side,b,c,.67,Math.max(thickness,palmSize*.83))
    this.add('Elbow'+side,b,q,vec(thickness,thickness,thickness))
  }
  leg(side:Side,a:Vector,b:Vector,c:Vector,q:T.Quaternion,foot:T.Quaternion,thickness:number){
    this.bone('Thigh'+side,a,b,1.07,thickness)
    this.bone('Shin'+side,b,c,1.05,thickness)
    this.add('Knee'+side,b,q,vec(thickness,1,thickness))
    this.add('Boot'+side,c,foot,vec(thickness,1,thickness))
  }
  simpleHand(side:Side,at:Vector,q:T.Quaternion,size:number,curl:number){
    const s=side==='L'?-1:1
    this.add('Palm'+side,at,q,vec(size,size,size))
    for(let i=0;i<5;i++){
      const thumb=i===0
      const point=vec(thumb?-.102*s:(i-2.5)*.057*s,thumb?-.064:-.216,.009)
      let bend=thumb?.3:.09
      const spread=thumb?-.64*s:(i-2.5)*.053*s
      for(let j=0;j<3;j++){
        const length=(thumb?.075:[0,.081,.088,.083,.066][i])*[1,.80,.68][j]
        const offset=point.clone().multiplyScalar(size).applyQuaternion(q).add(at)
        bend+=curl*(thumb?.34:.82)
        const turn=rotation(-bend,0,spread)
        this.add('Finger'+side+(3*i+j),offset,q.clone().multiply(turn),vec(size,size*length/.084,size))
        point.add(vec(0,-length,0).applyQuaternion(turn))
      }
    }
  }
  hand(side:Side,cloud:Vector[],size:number){
    const wrist=cloud[0]
    const across=delta(cloud[5],cloud[17]).multiplyScalar(side==='L'?1:-1)
    const axis=delta(midpoint(cloud[5],cloud[17]),wrist)
    const q=orientation(across,axis)
    if(this.mode[side]==='beam' && vec(0,0,1).applyQuaternion(q).z<0)q.multiply(rotation(0,Math.PI))
    // The palmar emitter must face the lens when the palm faces the lens.
    this.add('Palm'+side,wrist,q,vec(size,clamp(axis.length()/.212,.6*size,1.25*size),size))
    for(let i=0;i<5;i++){
      const first=1+i*4
      for(let j=0;j<3;j++){
        this.bone('Finger'+side+(i*3+j),cloud[first+j],cloud[first+j+1],.083,size*(i===0?1.15:i===4?.85:1))
      }
    }
  }
  copy(){
    const frame=new Frame()
    frame.center.copy(this.center)
    frame.unit=this.unit
    frame.mode=this.mode
    frame.pressing=this.pressing
    for(const [name,b] of Object.entries(this.bones))frame.add(name,b.pos,b.q,b.scale)
    return frame
  }
  // Use a shared, time-based response for every joint instead of easing each
  // armor plate independently. Refit both endpoints after interpolation.
  follow(next:Frame,ms:number){
    const dt=clamp(ms,1,110)
    const motion=next.center.distanceTo(this.center)/this.unit
    const gain=1-Math.exp(-dt*(.026+Math.min(.055,motion*.43)))
    const rotationGain=1-Math.exp(-dt*.026)
    this.center.lerp(next.center,gain)
    this.unit=T.MathUtils.lerp(this.unit,next.unit,gain)
    const bones=this.bones
    for(const key in bones){
      const a=bones[key],b=next.bones[key]
      a.pos.lerp(b.pos,gain)
      a.q.slerp(b.q,rotationGain)
      a.scale.lerp(b.scale,gain)
    }
    const chest=bones.Chest,hip=bones.Pelvis.pos
    const k=hip.length()/1.4
    chest.scale.y=k
    for(const key of ['PectoralL','PectoralR']){
      bones[key].q.copy(chest.q)
      bones[key].scale.copy(chest.scale)
      bones[key].pos.copy(chest.pos)
    }
    bones.Reactor.pos.set(0,-.337,.421).multiply(chest.scale).applyQuaternion(chest.q).add(chest.pos)
    bones.Reactor.q.copy(chest.q)
    for(const key of ['Spine','Abs0','Abs1','Abs2','Abs3']){
      bones[key].pos.copy(hip).multiplyScalar(.65/1.4)
      bones[key].scale.y=k
      bones[key].q.copy(chest.q).slerp(bones.Pelvis.q,.32)
    }
    bones.Visor.pos.copy(bones.Cowl.pos)
    bones.Visor.q.copy(bones.Cowl.q)
    const v=vec()
    const connect=(a:string,b:string,length:number)=>{
      const start=bones[a]
      v.subVectors(bones[b].pos,start.pos)
      const l=v.length()
      if(l<.015)return
      start.scale.y=l/length
      start.q.setFromUnitVectors(DOWN,v.normalize())
    }
    for(const s of sides){
      bones['Shoulder'+s].pos.copy(bones['Upper'+s].pos)
      bones['Elbow'+s].pos.copy(bones['Fore'+s].pos)
      bones['Knee'+s].pos.copy(bones['Shin'+s].pos)
      connect('Upper'+s,'Fore'+s,.74)
      connect('Fore'+s,'Palm'+s,.67)
      connect('Thigh'+s,'Shin'+s,1.07)
      connect('Shin'+s,'Boot'+s,1.05)
      for(let i=0;i<15;i+=3){
        connect('Finger'+s+i,'Finger'+s+(i+1),.084)
        connect('Finger'+s+(i+1),'Finger'+s+(i+2),.084)
      }
    }
    this.mode=next.mode
    this.pressing=next.pressing
  }
}

// All projected coordinates are in video-height units, with the selfie mirror
// applied exactly once. World landmarks supply the missing depth component.
export function solve(data:Finding,aspect:number):Frame|null{
  const project=(p:Dot)=>vec((.5-p.x)*aspect,.5-p.y,-p.z*aspect)
  const pose=data.pose, world=data.world
  const f=new Frame()
  const hasFace=data.face.length>454
  const hasPose=pose.length>=33 && Math.max(pose[11].visibility??1,pose[12].visibility??1)>.28
  if(!hasPose&&!hasFace)return null
  const face=data.face.map(project)
  const mark=pose.map(p=>xy(project(p)))
  const faceSpan=hasFace?face[234].distanceTo(face[454])/.399:0
  const faceCenter=hasFace?midpoint(face[33],face[263]):vec()
  const z=(i:number)=>-(world[i]?.z||0)/.34
  const raw=hasPose?mark[11].distanceTo(mark[12]):0
  const yawFactor=hasPose?Math.max(.34,Math.abs(world[12].x-world[11].x)/
    Math.max(.12,Math.hypot(world[12].x-world[11].x,world[12].z-world[11].z))):1
  const hipMid=hasPose?midpoint(mark[23],mark[24]):vec()
  f.center=hasPose?midpoint(mark[11],mark[12]):xy(faceCenter).add(vec(0,-.51*faceSpan))
  const spineLength=hipMid.distanceTo(f.center)
  const frontal=raw/yawFactor
  f.unit=hasPose?T.MathUtils.lerp(frontal,clamp(spineLength/1.46,frontal*.81,frontal*1.34),yawFactor<.71?.78:.31):faceSpan*.88
  if(f.unit<.042||!isFinite(f.unit))return null
  if(hasFace&&f.unit<.6*faceSpan&&hasPose&&raw>.3*faceSpan) f.unit=.68*faceSpan
  if(hasPose){
    f.center.y+=f.unit*clamp((f.unit-.08)*.39,.018,.119)
    f.unit*=1.05
  }
  const unit=f.unit
  const z0=(z(11)+z(12))*.5
  const joints=mark.map((v,i)=>v.sub(f.center).divideScalar(unit).setZ(clamp(z(i)-z0,-1.42,1.69)))
  const transform=(v:Vector)=>xy(v).sub(f.center).divideScalar(unit)
  const hip=hasPose?transform(hipMid):vec(0,-1.4)
  const confidentHip=hasPose&&(pose[23].visibility??0)>.42
  hip.x=clamp(hip.x,confidentHip?-.98:-.31,confidentHip?.98:.31)
  hip.y=clamp(hip.y,-1.74,confidentHip?-.69:-1.13)
  hip.z=confidentHip?clamp((z(23)+z(24))*.5-z0,-.56,.48):0
  const right=hasPose?delta(joints[11],joints[12]):vec(1)
  const front=right.x>=0?1:-1
  const q=orientation(right,hip.clone().negate())
  const waist=hasPose&&confidentHip?q.clone().slerp(orientation(delta(joints[23],joints[24]),hip.clone().negate()),.55):q.clone()
  const width=clamp(right.length()*1.095,1.09,1.22)
  f.body(hip,q,waist,width)
  const match=hasFace&&(!hasPose||transform(faceCenter).distanceTo(xy(joints[0]))<.69)
  if(match){
    const m=data.rotation
    const size=clamp((.64*faceSpan+.36*face[10].distanceTo(face[152])/.505)/unit,.89,1.7)
    const ang=new T.Euler()
    if(m.length===16)ang.setFromRotationMatrix(new T.Matrix4().fromArray(m),'YXZ')
    const headQ=rotation(clamp(ang.x-.105,-.74,.78),-ang.y,-ang.z)
    const center=transform(faceCenter).setZ(.12+clamp(size-1,0,.6)*.3)
    const shift=vec(0,0,.214*size).applyQuaternion(headQ)
    center.sub(xy(shift))
    f.head(center,headQ,size)
  }else if(hasPose){
    const eye=midpoint(joints[2],joints[5]), ear=midpoint(joints[7],joints[8])
    const size=clamp(xy(joints[7]).distanceTo(xy(joints[8]))*2.8,1.11,1.36)
    const rightEar=delta(joints[7],joints[8])
    const turn=orientation(rightEar,vec(0,1))
    const roll=Math.atan2(rightEar.y*front,Math.abs(rightEar.x))
    turn.multiply(rotation(clamp((eye.y-joints[0].y-.109)*2.1,-.31,.48),0,clamp(roll,-.75,.75)))
    const center=xy(ear).lerp(xy(eye),.38)
    center.y+=.036
    center.z=clamp(ear.z,-.23,.38)
    f.head(center,turn,size)
  }

  const clouds=data.hands.map(hand=>hand.map(d=>project(d).sub(f.center).divideScalar(unit)))
  // Fingertips or palm center touching the sternum. When the hand is too
  // small for the hand model, use the pose model's index and thumb tips.
  const core=xy(f.bones.Reactor.pos)
  const chest=xy(hip).multiplyScalar(.284)
  const near=(v:Vector,r:number)=>Math.min(xy(v).distanceTo(core),xy(v).distanceTo(chest))<r
  f.pressing=clouds.some(c=>[4,8,12,16,20,9].some(i=>near(c[i],.206))) ||
    hasPose&&[15,16,17,18,19,20,21,22].some(i=>(pose[i].visibility??0)>.54 && near(joints[i],.197))
  if(f.pressing&&hasPose){
    const nearest=[15,16].filter(i=>(pose[i].visibility??0)>.52)
      .sort((a,b)=>xy(joints[a]).distanceTo(core)-xy(joints[b]).distanceTo(core))[0]
    if(nearest!=null&&near(joints[nearest],.62)) f.pressDepth=joints[nearest].z
  }
  // Associate hands by distance to both wrists before solving either arm.
  // With a cropped pose the model may put a wrist below the image. Match
  // an otherwise unassigned hand to the nearest shoulder in that case.
  const matchHand=[-1,-1]
  const pairs=clouds.flatMap((cloud,j)=>sides.map((_,i)=>{
    const wrist=joints[15+i]
    const s=i*2-1
    const cost=hasPose?xy(cloud[0]).distanceTo(xy(wrist)):Infinity
    const weak=!hasPose||(pose[15+i].visibility??0)<.61
    const projected=vec(.51*s,0).applyQuaternion(q)
    const estimate=.55+xy(cloud[0]).distanceTo(xy(projected))*.44
    return {j,i,cost:weak?Math.min(cost,estimate):cost,weak}
  }))
  for(const pair of pairs.sort((a,b)=>a.cost-b.cost)){
    if(matchHand[pair.i]<0&&!matchHand.includes(pair.j)&&pair.cost<(pair.weak?1.38:.82)) matchHand[pair.i]=pair.j
  }
  for(const [i,side] of sides.entries()){
    const s=2*i-1
    const shoulder=vec(.508*s*width,0,0).applyQuaternion(q)
    if(hasPose)shoulder.lerp(joints[11+i],.24)
    const elbow=hasPose?joints[13+i]:shoulder.clone().add(vec(.13*s,-.72))
    const wrist=hasPose?joints[15+i]:elbow.clone().add(vec(0,-.65))
    const pick=matchHand[i]
    let handSize=1
    if(pick>=0){
      const cloud=clouds[pick]
      const c=cloud[0]
      handSize=clamp(c.distanceTo(cloud[9])/.224,.78,2.42)
      wrist.x=c.x;wrist.y=c.y
      wrist.z=Math.max(wrist.z,clamp((handSize-1)*1.1,-.18,1.4))
      if(wrist.y>-.32)wrist.z=Math.max(wrist.z,.66)
      const dz=wrist.z-c.z
      cloud.forEach(v=>v.z+=dz)
      f.mode[side]=classify(data.hands[pick],aspect,wrist.y>-.39||wrist.y>elbow.y+.06)
      f.hand(side,cloud,handSize)
    }else{
      let palm=direction(delta(elbow,wrist))
      if(hasPose&&(pose[19+i].visibility??0)>.4){
        const fingers=midpoint(joints[19+i],joints[17+i])
        if(fingers.distanceTo(wrist)>.08)palm=direction(delta(wrist,fingers))
      }
      palm.multiply(rotation(0,s*1.12,0))
      f.simpleHand(side,wrist,palm,1,.45)
    }
    if(pick>=0&&(!hasPose||(pose[13+i].visibility??0)<.45)){
      const projected=midpoint(shoulder,wrist).add(vec(s*.27,-.43,-.12))
      elbow.lerp(projected,.85)
    }
    if(wrist.z>.54 && wrist.y>-.49)elbow.z=Math.max(elbow.z,.23)
    f.arm(side,shoulder,elbow,wrist,clamp(1.08+elbow.z*.13,1.075,1.3),handSize)

    const thigh=hip.clone().add(vec(s*.226*width,0).applyQuaternion(waist))
    if(hasPose&&confidentHip)thigh.lerp(joints[23+i],.39)
    const knee=hasPose?joints[25+i]:thigh.clone().add(vec(0,-1.07))
    const ankle=hasPose?joints[27+i]:knee.clone().add(vec(0,-1.05))
    const foot=waist.clone()
    if(hasPose && (pose[31+i].visibility??0)>.32){
      const toe=delta(joints[29+i],joints[31+i])
      foot.slerp(rotation(clamp(-toe.y,-.48,.48),Math.atan2(toe.x,toe.z)),.65)
    }
    if(hasPose && (pose[31+i].visibility??0)>.24){
      const sole=joints[31+i]
      ankle.x+=clamp(sole.x-ankle.x,-.158,.158)*.44
      ankle.y=Math.min(ankle.y,Math.max(ankle.y-.16,sole.y+.164))
    }
    f.leg(side,thigh,knee,ankle,waist,foot,1.105)
  }
  return f
}

export function studio(t:number,yaw:number){
  const f=new Frame()
  const q=rotation(0,yaw,0)
  const local=(v:Vector)=>v.applyQuaternion(q)
  const breath=Math.sin(t*1.95)
  f.body(vec(0,-1.394-.009*breath),q,q,1)
  f.head(local(vec(.01,.376+.009*breath,.062)),q.clone().multiply(rotation(.036+.031*Math.sin(.8*t),-.09+Math.sin(t*.51)*.145,-.022)),1)
  for(const side of sides){
    const s=side==='L'?-1:1
    const a=local(vec(s*.515,.008*breath,0))
    const b=local(vec(s*.693,-.71,-.068))
    const c=local(vec(s*.753,-1.322+s*.032,.242+s*.033))
    f.arm(side,a,b,c,1,1)
    f.bones['Shoulder'+side].q.premultiply(q)
    f.simpleHand(side,c,q.clone().multiply(rotation(-.2,-s*1.32,0)),1,.54)
    f.leg(side,local(vec(s*.233,-1.403)),local(vec(s*.319,-2.465,.068)),
      local(vec(s*.425,-3.506,-.073)),q,q.clone().multiply(rotation(0,.156*s)),1)
  }
  return f
}
