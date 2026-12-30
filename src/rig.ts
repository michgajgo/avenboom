import * as T from 'three'
import type { Dot, Finding } from './vision'
import type {Touch} from './sequence'
import type {Fit} from './wearer'
import { classify, pairHands, type Mode } from './gesture.ts'
import { clamp, sides, smooth, vec, type Side } from './suit.ts'

type Vector=T.Vector3
const DOWN=vec(0,-1)
const midpoint=(a:Vector,b:Vector)=>a.clone().lerp(b,.5)
const delta=(a:Vector,b:Vector)=>b.clone().sub(a)
const xy=(v:Vector)=>vec(v.x,v.y)
const rotation=(x=0,y=0,z=0)=>new T.Quaternion().setFromEuler(new T.Euler(x,y,z,'YXZ'))
const orientation=(right:Vector,up:Vector)=>{
  const y=up.clone().normalize()
  const z=right.clone().cross(y).normalize()
  if(z.lengthSq()<.01)return rotation()
  const x=y.clone().cross(z)
  return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,z))
}
const relative=(parent:T.Quaternion,q:T.Quaternion)=>parent.clone().invert().multiply(q)
const limit=(q:T.Quaternion,angle:number)=>rotation().rotateTowards(q,angle)
const angle=(v:Vector)=>v.lengthSq()<1e-7?rotation():rotation().setFromUnitVectors(DOWN,v.normalize())
const swing=(a:Vector,b:Vector,q:T.Quaternion)=>angle(delta(a,b).applyQuaternion(q.clone().invert()))

// Local rest offsets in tools/panels.py. Only the projection changes size.
// A plate always follows its parent's socket, even halfway between samples.
const UPPER=Math.hypot(82,5,315)/492, FORE=Math.hypot(107,53,290)/492
const THIGH=Math.hypot(46,24,573)/492, SHIN=Math.hypot(32,24,537)/492
// Factor q into a swing perpendicular to local Y and an axial twist.
// Constrain the two independently, including after temporal interpolation.
function rom(name:string,q:T.Quaternion){
  if(name==='Chest'||name==='Reactor'||name==='Visor'||name.startsWith('Finger'))return q.normalize()
  if(/^(Fore|Shin)/.test(name)){
    const x=2*Math.atan2(q.x*Math.sign(q.w||1),Math.abs(q.w))
    return rotation(name.startsWith('Fore')?clamp(x,-2.61,0):clamp(x,0,2.37))
  }
  const [cone,roll]=name.startsWith('Upper')?[3.11,1.68]:name.startsWith('Shoulder')?[1.6,.92]:
    name.startsWith('Boot')?[.76,.42]:name.startsWith('Thigh')?[2.27,.78]:
    name.startsWith('Palm')?[1.28,1.56]:name==='Neck'?[.19,.29]:
    name==='Cowl'?[.64,1.23]:name==='Pelvis'||name==='Spine'?[.23,.22]:[1.5,.4]
  const neutral=name.startsWith('Palm')?(name.endsWith('L')?1:-1)*Math.PI/2:0
  const axis=new T.Quaternion(0,q.y,0,q.w).normalize()
  const bend=limit(q.clone().multiply(axis.clone().invert()),cone)
  const rad=2*Math.atan2(axis.y,axis.w)-neutral
  const twist=clamp(Math.atan2(Math.sin(rad),Math.cos(rad)),-roll,roll)
  return bend.multiply(rotation(0,neutral+twist)).normalize()
}
// Orient the hinge plane with the upper limb, never by bending a knee or
// elbow sideways. Reduce pole influence close to full extension.
function hinge(root:T.Quaternion,turn:T.Quaternion,from:Vector,to:Vector,sign:number,trust:number){
  const dir=delta(from,to).normalize().applyQuaternion(root.clone().multiply(turn).invert())
  const plane=Math.hypot(dir.x,dir.z)
  const azimuth=Math.atan2(sign*dir.x,sign*dir.z)
  const influence=smooth(plane,.055,.32)*trust
  turn.multiply(rotation(0,clamp(azimuth,-1.63,1.63)*influence))
  return -sign*Math.atan2(plane,-dir.y)
}
const sizes=[.066,.083,.094,.086,.068]
type Joint={parent?:string,anchor:Vector,local:T.Quaternion,pos:Vector,q:T.Quaternion,scale:Vector,confidence:number}

export class Frame {
  fit?:Fit
  scaleTrust=1
  private velocities:Record<string,number>={}
  pressing=false
  contacts:Partial<Record<Side,Touch>>={}
  center=vec()
  unit=1
  tracked={L:false,R:false}
  gestureReady={L:false,R:false}
  mode:Record<Side,Mode>={L:'off',R:'off'}
  bones:Record<string,Joint>={}
  private uncertain:Record<string,number>={}
  private candidate?:Frame
  private blocked?:Frame
  private resolve(b:Joint){
    b.pos.copy(b.anchor)
    b.q.copy(b.local)
    if(!b.parent)return
    const parent=this.bones[b.parent]
    b.pos.applyQuaternion(parent.q).add(parent.pos)
    b.q.premultiply(parent.q)
  }
  private link(name:string,parent:string|undefined,anchor=vec(),local=rotation(),confidence=1){
    local=rom(name,local)
    const joint={parent,anchor,local,pos:vec(),q:rotation(),scale:vec(1,1,1),confidence}
    const fit=this.fit
    if(fit){
      const {pad,width,spine,upper,fore,thigh,shin,head}=fit
      if(/^(Upper|Shoulder|Thigh)/.test(name))anchor.x*=width
      if(/^(Spine|Pelvis)/.test(name))anchor.y*=spine
      if(name==='Reactor')anchor.multiplyScalar(pad)
      if(name.startsWith('Fore'))anchor.y*=upper
      if(name.startsWith('Palm'))anchor.y*=fore
      if(name.startsWith('Shin'))anchor.y*=thigh
      if(name.startsWith('Boot'))anchor.y*=shin
      joint.scale.setScalar(pad)
      if(name==='Cowl'||name==='Visor')joint.scale.setScalar(head*pad)
    }
    this.resolve(joint)
    return this.bones[name]=joint
  }
  body(q:T.Quaternion,waist:T.Quaternion){
    this.link('Chest',undefined,vec(),q)
    this.link('Reactor','Chest',vec(0,-.337,.421))
    const twist=limit(relative(q,waist),.46)
    this.link('Spine','Chest',vec(0,-320/492,15/492),rotation().slerp(twist,.5))
    this.link('Pelvis','Spine',vec(0,-320/492,15/492),rotation().slerp(twist,.5))
  }
  core(){
    const r=this.bones.Reactor
    return vec(0,0,.071*r.scale.z).applyQuaternion(r.q).add(r.pos)
  }
  head(q:T.Quaternion){
    const local=relative(this.bones.Chest.q,q)
    const e=new T.Euler().setFromQuaternion(local,'YXZ')
    const turn=rotation(clamp(e.x,-.55,.51),clamp(e.y,-1.51,1.51),clamp(e.z,-.48,.48))
    this.link('Neck','Chest',vec(),rotation().slerp(turn,.18))
    this.link('Cowl','Neck',vec(0,.548,.094),rotation().slerp(turn,.82))
    this.link('Visor','Cowl')
  }
  arm(side:Side,a:Vector,b:Vector,c:Vector,upperConfidence=1,foreConfidence=1){
    const s=side==='L'?-1:1
    const root=this.bones.Chest.q
    const rest=rotation(.03,0,.26*s)
    // Start the swing from an abducted reference. Its opposite points
    // into the chest rather than straight up, avoiding a roll flip overhead.
    const reference=rotation(0,0,.94*s)
    const lift=swing(a,b,root.clone().multiply(reference)).premultiply(reference)
    const turn=rest.slerp(lift,upperConfidence)
    const socket=vec(s*266/492,0,0)
    const flex=hinge(root,turn,b,c,1,foreConfidence*upperConfidence)
    this.link('Upper'+side,'Chest',socket,turn,upperConfidence)
    this.link('Shoulder'+side,'Chest',socket,rotation().slerp(turn,.48),upperConfidence)
    const fold=rotation(clamp(flex,-2.61,0))
    this.link('Fore'+side,'Upper'+side,vec(0,-UPPER),rotation(-.19).slerp(fold,foreConfidence),foreConfidence)
    this.link('Elbow'+side,'Fore'+side,vec(),rotation().slerp(this.bones['Fore'+side].local.clone().invert(),.55),foreConfidence)
  }
  leg(side:Side,a:Vector,b:Vector,c:Vector,foot:T.Quaternion,upperConfidence=1,lowerConfidence=1){
    const s=side==='L'?-1:1
    const hip=this.bones.Pelvis.q
    const turn=rotation(-.04,0,s*.08).slerp(limit(swing(a,b,hip),2.28),upperConfidence)
    const flex=hinge(hip,turn,b,c,-1,upperConfidence*lowerConfidence)
    this.link('Thigh'+side,'Pelvis',vec(s*119/492),turn,upperConfidence)
    const bend=rotation(.08).slerp(rotation(clamp(flex,0,2.37)),lowerConfidence)
    this.link('Shin'+side,'Thigh'+side,vec(0,-THIGH),bend,lowerConfidence)
    this.link('Knee'+side,'Shin'+side,vec(),rotation().slerp(bend.clone().invert(),.5),lowerConfidence)
    this.link('Boot'+side,'Shin'+side,vec(0,-SHIN),limit(relative(this.bones['Shin'+side].q,foot),.77),lowerConfidence)
  }
  private fingers(side:Side,cloud:Vector[]|null,curl:number){
    const s=side==='L'?-1:1
    for(let i=0;i<5;i++){
      let parent='Palm'+side
      let start=vec([.14,.153,.065,-.025,-.093][i]*s, i===0?-.09:i===4?-.192:-.214,
        [.035,-.068,-.078,-.069,-.035][i])
      for(let j=0;j<3;j++){
        const id='Finger'+side+(i*3+j)
        const length=sizes[i]*[1,.81,.67][j]
        const spread=j===0?(i===0?.78:(2.5-i)*.048)*s:0
        let q=rotation(-.07-curl*(i===0?.31:.79),0,spread)
        if(cloud){
          const k=1+4*i+j
          const v=delta(cloud[k],cloud[k+1]).applyQuaternion(this.bones[parent].q.clone().invert()).normalize()
          // Keep knuckles hinged toward the palm. A noisy fingertip must
          // never rotate its plate through the palm or stretch the whole hand.
          const bend=clamp(Math.atan2(-v.z,-v.y),j===0?-.41:-.12,1.69)
          const freedom=i===0?.75:j===0?.39:.11
          q=rotation(bend,0,clamp(Math.asin(clamp(v.x,-1,1)),spread-freedom,spread+freedom))
        }
        this.link(id,parent,start,q,cloud?1:0)
        start=vec(0,-length)
        parent=id
      }
    }
  }
  simpleHand(side:Side,q:T.Quaternion|undefined,curl:number){
    const rest=rotation(0,side==='L'?Math.PI/2:-Math.PI/2)
    const local=q?relative(this.bones['Fore'+side].q,q):rest
    this.link('Palm'+side,'Fore'+side,vec(0,-FORE),local,0)
    this.fingers(side,null,curl)
  }
  hand(side:Side,cloud:Vector[]){
    const across=delta(cloud[17],cloud[5]).multiplyScalar(side==='L'?-1:1)
    const axis=delta(midpoint(cloud[5],cloud[17]),cloud[0])
    const palm=orientation(across,axis)
    const local=relative(this.bones['Fore'+side].q,palm)
    // Separate pronation (twist around the forearm) from wrist flexion.
    const twist=new T.Quaternion(0,local.y,0,local.w).normalize()
    const bend=limit(local.multiply(twist.clone().invert()),1.36)
    this.link('Palm'+side,'Fore'+side,vec(0,-FORE),bend.multiply(twist))
    this.fingers(side,cloud,0)
  }
  copy(){
    const frame=new Frame()
    frame.center.copy(this.center)
    frame.unit=this.unit
    frame.scaleTrust=this.scaleTrust
    frame.tracked=this.tracked
    frame.gestureReady=this.gestureReady
    frame.mode=this.mode
    frame.pressing=this.pressing
    for(const [name,b] of Object.entries(this.bones)){
      frame.link(name,b.parent,b.anchor.clone(),b.local.clone(),b.confidence).scale.copy(b.scale)
    }
    return frame
  }
  follow(next:Frame,ms:number){
    const dt=clamp(ms,1,85)
    // Require a second independent estimate for a sudden front/back swap.
    // Repeated display frames of one camera sample are not confirmation.
    if(this.blocked===next)return
    if(this.bones.Chest.q.angleTo(next.bones.Chest.q)>1.19&&
       (!this.candidate||this.candidate.bones.Chest.q.angleTo(next.bones.Chest.q)>.57)){
      this.candidate=this.blocked=next
      return
    }
    this.blocked=undefined
    this.candidate=next
    const motion=next.center.distanceTo(this.center)/this.unit
    const gain=1-Math.exp(-dt*(.017+Math.min(.045,motion*.31)))
    this.center.lerp(next.center,gain)
    const ratio=clamp(next.unit/this.unit,.75,1.32)
    this.unit*=1+next.scaleTrust*(ratio-1)*(1-Math.exp(-dt*(.006+Math.min(.015,Math.abs(1-ratio)*.09))))
    for(const key in this.bones){
      const a=this.bones[key],b=next.bones[key]
      a.anchor.lerp(b.anchor,gain)
      a.scale.lerp(b.scale,gain)
      const uncertain=b.confidence<.25
      this.uncertain[key]=uncertain?(this.uncertain[key]??0)+dt:0
      if(!uncertain||this.uncertain[key]>245){
        const arc=a.local.angleTo(b.local)
        // One Euro in rotation space. Shortest-arc distance is independent
        // of quaternion sign. Cutoff is measured in Hz, velocity in rad/s.
        const seconds=dt*.001,prev=this.velocities[key]??0
        const velocity=prev+(Math.min(12,arc/seconds)-prev)/(1+1/(2*Math.PI*3*seconds))
        this.velocities[key]=velocity
        const cutoff=uncertain?.76:1.85+.68*velocity*clamp(b.confidence,0,1)
        const weight=1/(1+1/(2*Math.PI*cutoff*seconds))
        const cap=key==='Chest'?.0058:key.startsWith('Finger')?.015:.009
        const filtered=a.local.clone().rotateTowards(b.local,Math.min(.29,dt*cap,arc*weight))
        const constrained=rom(key,filtered)
        if(a.local.angleTo(constrained)<.31)a.local.copy(constrained)
      }
      this.resolve(a)
    }
    this.tracked=next.tracked
    this.gestureReady=next.gestureReady
    this.mode=next.mode
    this.pressing=next.pressing
  }
}

// All projected coordinates are in video-height units, with the selfie mirror
// applied exactly once. World landmarks supply the missing depth component.
export function solve(data:Finding,aspect:number,exposure:Finding=data):Frame|null{
  const project=(p:Dot)=>vec((.5-p.x)*aspect,.5-p.y,-p.z*aspect)
  const pose=data.pose, world=data.world
  const f=new Frame()
  f.fit=data.fit
  const hasFace=data.face.length>454
  const hasPose=pose.length>=33 && Math.max(pose[11].visibility??1,pose[12].visibility??1)>.28
  if(!hasPose&&!hasFace)return null
  const face=data.face.map(project)
  const mark=pose.map(p=>xy(project(p)))
  const faceSpan=hasFace?face[234].distanceTo(face[454])/.399:0
  const faceCenter=hasFace?midpoint(face[33],face[263]):vec()
  const z=(i:number)=>-(world[i]?.z||0)/.34
  const raw=hasPose?mark[11].distanceTo(mark[12]):0
  const spanX=hasPose?world[12]?.x-world[11]?.x:1
  const spanZ=hasPose?world[12]?.z-world[11]?.z:0
  const yawFactor=Number.isFinite(spanX+spanZ)?Math.abs(spanX)/Math.max(.1,Math.hypot(spanX,spanZ)):1
  const hipMid=hasPose?midpoint(mark[23],mark[24]):vec()
  f.center=hasPose?midpoint(mark[11],mark[12]):xy(faceCenter).add(vec(0,-.51*faceSpan))
  const spineLength=hipMid.distanceTo(f.center)
  // When shoulders overlap in the image, projected torso length remains
  // measurable and is independent of yaw. No division by a vanishing span.
  const hipsVisible=hasPose&&Math.min(pose[23].visibility??1,pose[24].visibility??1)>.42
  const vertical=hipsVisible?spineLength/1.39:yawFactor>.54?raw/yawFactor:
    (faceSpan>.04?faceSpan*.88:Math.hypot(raw,((pose[11]?.z||0)-(pose[12]?.z||0))*aspect))
  f.scaleTrust=hipsVisible?1:yawFactor>.54?.42:0
  const frontal=raw/Math.max(.26,yawFactor)
  const blend=.73*smooth(yawFactor,.31,.89)
  f.unit=hasPose?T.MathUtils.lerp(vertical,clamp(frontal,.67*vertical,1.36*vertical),blend):faceSpan*.88
  if(f.unit<.042||!isFinite(f.unit))return null
  if(hasFace&&f.unit<.6*faceSpan&&hasPose&&raw>.3*faceSpan) f.unit=.68*faceSpan
  if(hasPose){
    f.center.y+=f.unit*.023
    f.unit*=1.035
  }
  const unit=f.unit
  const z0=(z(11)+z(12))*.5
  const joints=mark.map((v,i)=>v.sub(f.center).divideScalar(unit).setZ(clamp(z(i)-z0,-1.42,1.69)))
  const transform=(v:Vector)=>xy(v).sub(f.center).divideScalar(unit)
  const hip=hipsVisible?transform(hipMid):vec(0,-1.4)
  const confidentHip=hipsVisible
  hip.x=clamp(hip.x,confidentHip?-.98:-.31,confidentHip?.98:.31)
  hip.y=clamp(hip.y,-1.74,confidentHip?-.69:-1.13)
  hip.z=confidentHip?clamp((z(23)+z(24))*.5-z0,-.56,.48):0
  const right=hasPose?delta(joints[11],joints[12]):vec(1)
  const up=hip.clone().negate()
  const hips=hasPose?delta(joints[23],joints[24]):right
  if(confidentHip&&hips.dot(right)>0)right.lerp(hips.clone().normalize(),.19)
  if(right.length()<.16&&confidentHip)right.copy(hips)
  const q=orientation(right,up)
  const waist=confidentHip&&hips.dot(right)>0?q.clone().slerp(orientation(hips,up),.52):q.clone()
  f.body(q,waist)
  const front=vec(0,0,1).applyQuaternion(q).z
  const match=hasFace&&front>-.08&&(!hasPose||transform(faceCenter).distanceTo(xy(joints[0]))<.69)
  if(match&&data.rotation.length===16){
    const ang=new T.Euler().setFromRotationMatrix(new T.Matrix4().fromArray(data.rotation),'YXZ')
    f.head(rotation(ang.x-.105,-ang.y,-ang.z))
  }else{
    const ears=hasPose?delta(joints[7],joints[8]):right
    const turn=q.clone()
    if(front>.27&&ears.dot(right)>.12)turn.slerp(orientation(ears,up),.51)
    f.head(turn)
  }

  const clouds=data.hands.map(hand=>hand.map(d=>project(d).sub(f.center).divideScalar(unit)))
  // Use the same reactor position before and after assembly. The raw
  // exposure preserves short knocks which the display filters smooth away.
  const core=xy(f.core())
  const touchDistance=(d:Dot)=>transform(project(d)).distanceTo(core)
  const observed=exposure.pose, metres=exposure.world
  const canTouch=hasPose&&front>.46&&[11,12].every(k=>(observed[k]?.visibility??0)>.5)
  // Associate hands by distance to both wrists before solving either arm.
  // With a cropped pose the model may put a wrist below the image. Match
  // an otherwise unassigned hand to the nearest shoulder in that case.
  const matchHand=data.handSlots?sides.map((_,i)=>clouds[i]?.length===21?i:-1):pairHands(clouds.map((cloud,j)=>sides.map((side,i)=>{
    if(cloud.length!==21)return Infinity
    const wrist=joints[15+i]
    const weak=!hasPose||(pose[15+i].visibility??0)<.56
    const d=hasPose?xy(cloud[0]).distanceTo(xy(wrist)):Infinity
    const projected=vec(.51*(i*2-1),0).applyQuaternion(q)
    const estimate=.37+xy(cloud[0]).distanceTo(xy(projected))*.46
    const wrongHand=data.anatomical?.[j]&&data.anatomical[j]!==side
    if(!weak&&d>1.04)return Infinity
    return (weak?Math.min(d,estimate):d)+(wrongHand?(weak?.56:.32):0)
  })))
  for(const [i,side] of sides.entries()){
    const s=2*i-1
    const shoulder=vec(s*266/492*(data.fit?.width??1),0,0).applyQuaternion(q)
    const elbow=hasPose?joints[13+i]:shoulder.clone().add(vec(.13*s,-.72))
    const wrist=hasPose?joints[15+i]:elbow.clone().add(vec(0,-.65))
    const pick=matchHand[i]
    if(canTouch&&(observed[15+i]?.visibility??0)>.38){
      const cloud=exposure.hands[pick],index=observed[19+i]
      const depth=metres.length>=33?((metres[11].z+metres[12].z)*.5-metres[15+i].z)/.34:undefined
      const aligned=cloud?.length===21&&transform(project(cloud[0])).distanceTo(transform(project(observed[15+i])))<.39
      let distance=Infinity
      if(aligned){
        // Never interpret a repeated hand inference as another press.
        if(exposure.handsFresh!==false)distance=Math.min(...[8,12,16,9].map(k=>touchDistance(cloud[k])))
      }else if(!cloud&&(index?.visibility??0)>.57){
        distance=touchDistance(index)*1.13
      }
      if(Number.isFinite(distance)){
        if(distance<.29)f.pressing=true
        if(depth==null||depth>-.19&&depth<1.06)f.contacts[side]={distance,depth}
      }
    }
    const confidence=(j:number)=>hasPose?smooth(pose[j].visibility??1,.18,.64):0
    if(pick>=0){
      const cloud=clouds[pick]
      const c=cloud[0]
      const length=c.distanceTo(cloud[9])/.224
      const breadth=cloud[5].distanceTo(cloud[17])/.181
      const handSize=clamp(.56*length+.44*breadth,.74,2.32)
      f.tracked[side]=true
      wrist.x=c.x;wrist.y=c.y
      const toward=clamp((handSize-1)*1.1,-.18,1.4)
      if(front>.2||!hasPose){
        wrist.z=Math.max(wrist.z,toward,.62*smooth(wrist.y,-.66,-.21))
      }
      const dz=wrist.z-c.z
      cloud.forEach(v=>v.z+=dz)
      const rawHand=exposure.hands[pick]
      const rawWrist=observed[15+i],rawElbow=observed[13+i],rawShoulder=observed[11+i]
      if(rawHand?.length===21&&rawWrist&&rawElbow&&rawShoulder){
        const lifted=rawHand[0].y<rawShoulder.y+.34*unit||
          rawHand[0].y<rawElbow.y-.19*unit&&rawHand[0].y<rawShoulder.y+.57*unit
        const handLength=project(rawHand[0]).distanceTo(project(rawHand[9]))
        f.gestureReady[side]=lifted&&(rawWrist.visibility??1)>.32&&(rawElbow.visibility??1)>.29&&
          handLength>.075*unit&&handLength<.90*unit
        f.mode[side]=classify(rawHand,aspect,f.gestureReady[side],side)
      }
    }
    if(pick>=0&&(!hasPose||(pose[13+i].visibility??0)<.45)){
      const projected=midpoint(shoulder,wrist).add(vec(s*.27,-.43,-.12).applyQuaternion(q))
      elbow.lerp(projected,.85)
    }
    if(pick>=0){
      // Two-link IK. Keep the observed elbow as the pole and move the
      // wrist only if the target is outside the reachable annulus.
      const axis=delta(shoulder,wrist)
      const upper=UPPER*(data.fit?.upper??1),fore=FORE*(data.fit?.fore??1)
      const length=clamp(axis.length(),.37,upper+fore-.001)
      if(axis.lengthSq()>.001){
        axis.normalize()
        const along=(upper*upper-fore*fore+length*length)/(2*length)
        const radius=Math.sqrt(Math.max(0,upper*upper-along*along))
        const pole=delta(shoulder,elbow).projectOnPlane(axis)
        const rest=vec(.22*s,-.84,-.34).applyQuaternion(q).projectOnPlane(axis)
        if(pole.length()<.19)pole.lerp(rest,1-smooth(pole.length(),.02,.19))
        elbow.copy(shoulder).addScaledVector(axis,along).addScaledVector(pole.normalize(),radius)
        wrist.copy(shoulder).addScaledVector(axis,length)
      }
    }
    f.arm(side,shoulder,elbow,wrist,pick>=0?1:confidence(13+i),pick>=0?1:confidence(15+i))
    if(pick>=0)f.hand(side,clouds[pick])
    else f.simpleHand(side,undefined,.36)

    const thigh=hip.clone().add(vec(s*119/492,0).applyQuaternion(waist))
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
    if(data.fit&&confidence(27+i)>.35){
      const axis=delta(thigh,ankle),a=THIGH*data.fit.thigh,b=SHIN*data.fit.shin
      const length=clamp(axis.length(),Math.abs(a-b)+.03,a+b-.001)
      axis.normalize()
      const pole=delta(thigh,knee).projectOnPlane(axis)
      const rest=vec(.12*s,0,1).applyQuaternion(waist).projectOnPlane(axis)
      pole.lerp(rest,1-smooth(pole.length(),.03,.18))
      const along=(a*a-b*b+length*length)/(2*length)
      knee.copy(thigh).addScaledVector(axis,along).addScaledVector(pole.normalize(),Math.sqrt(Math.max(0,a*a-along*along)))
      ankle.copy(thigh).addScaledVector(axis,length)
    }
    f.leg(side,thigh,knee,ankle,foot,confidence(25+i),confidence(27+i))
  }
  return f
}

export function studio(t:number,yaw:number){
  const f=new Frame()
  const q=rotation(0,yaw,0)
  const local=(v:Vector)=>v.applyQuaternion(q)
  const breath=Math.sin(t*1.95)
  f.body(q,q)
  f.head(q.clone().multiply(rotation(.036+.031*Math.sin(.8*t),-.09+Math.sin(t*.51)*.145,-.022)))
  for(const side of sides){
    const s=side==='L'?-1:1
    const a=local(vec(s*.515,.008*breath,0))
    const b=local(vec(s*.693,-.71,-.068))
    const c=local(vec(s*.753,-1.322+s*.032,.242+s*.033))
    f.arm(side,a,b,c,1,1)
    f.simpleHand(side,q.clone().multiply(rotation(-.2,-s*1.32,0)),.54)
    f.leg(side,local(vec(s*.233,-1.403)),local(vec(s*.319,-2.465,.068)),
      local(vec(s*.425,-3.506,-.073)),q.clone().multiply(rotation(0,.156*s)),1)
  }
  return f
}
