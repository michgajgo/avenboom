import * as T from 'three'
import {sides,vec,clamp,smooth,type Suit,type Part} from './suit'
import {Trigger,type Mode} from './gesture'
import type { Frame } from './rig'
import {SEALED} from './sequence'

// The GPU integrates each seed from the core toward a moving socket. Only
// six endpoints and a time uniform change per draw, never the seed buffer.
function nanites(){
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.BufferAttribute(Float32Array.from({length:7500},()=>Math.random()),3))
  const uniforms={clock:{value:0},origin:{value:vec()},tips:{value:Array.from({length:6},()=>vec())}}
  const material=new T.ShaderMaterial({uniforms,transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`uniform vec3 origin,tips[6];uniform float clock;varying float opacity,gold;
      void main(){
        float t=fract(clock*2.8+position.x);
        float strand=floor(position.y*32.)/32.;
        float theta=strand*6.283185+clock*2.6+t*1.2;
        int k=int(position.z*6.);
        float begin=k<2?.01:k<4?1.38:2.76;
        float end=k<2?1.8:k<4?3.:4.2;
        float run=clamp((clock-begin)/(end-begin),0.,1.);
        vec3 offset=vec3(cos(theta),sin(theta),.72)*(.06+.16*sin(t*3.14159));
        float start=smoothstep(.03,.32,clock);
        vec3 ring=vec3(cos(theta),sin(theta),.5)*(.116+.03*t);
        vec3 point=mix(origin+ring,mix(origin,tips[k],1.-pow(1.-t,2.))+offset,start);
        opacity=sin(t*3.14159)*smoothstep(0.,.061,run)*(1.-smoothstep(.91,1.,run));
        gold=step(.77,position.y);
        gl_PointSize=1.05+position.x*2.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(point,1.);
      }`,fragmentShader:`varying float opacity,gold;void main(){
        float halo=1.-smoothstep(.05,.5,length(gl_PointCoord-.5));
        gl_FragColor=vec4(mix(vec3(.67,.857,1.),vec3(.98,.99,1.),gold),halo*opacity);
      }`})
  const points=new T.Points(geo,material)
  points.frustumCulled=false;points.visible=false
  return points
}

function haloMap(){
  const c=document.createElement('canvas')
  c.width=c.height=128
  const ctx=c.getContext('2d')!
  const g=ctx.createRadialGradient(64,64,0,64,64,64)
  for(const [r,k] of [[0,1],[.07,.89],[.15,.56],[.23,.32],[.37,.16],[.68,.046],[1,0]]){
    g.addColorStop(r,'rgba(255,255,255,'+k+')')
  }
  ctx.fillStyle=g
  ctx.fillRect(0,0,128,128)
  return new T.CanvasTexture(c)
}
const boltShader=/*glsl*/`
  varying vec2 uvp;
  uniform float time,amount,burst;
  void main(){
    float x=uvp.x;
    float y=uvp.y*2.-1.;
    float width=mix(.37,1.,smoothstep(0.,1.,x));
    float zig=.048*sin(x*17.+time*34.)+.019*sin(x*52.-time*66.);
    float d=abs(y+zig*width)/width;
    float head=1.-smoothstep(.83,1.,x);
    float p=fract(x*3.-time*5.);
    float fleck=.48+.52*pow(max(.0,1.-p),4.);
    float corona=exp(-d*4.1)*(.86+fleck*.61);
    float core=1.-smoothstep(.04,.146,d);
    float edge=(1.-smoothstep(.01,.045,abs(d-.166-.031*sin(x*36.+time*9.))))*.34;
    vec3 blue=mix(vec3(.06,.52,1.),vec3(1.,.254,.036),burst);
    vec3 color=blue*(corona+edge)+vec3(.82,1.,1.)*core;
    float comet=smoothstep(.02,.98,x);
    color*=mix(1.,comet,burst);
    // The camera is a separate layer below the transparent WebGL canvas.
    // A dark pixel on this beam's quad must leave that layer visible.
    float fade=head*amount;
    float density=clamp(max(color.r,max(color.g,color.b))*fade*.84,0.,1.);
    gl_FragColor=vec4(color*fade,density);
  }
`
function makeBeam(){
  const material=new T.ShaderMaterial({
    uniforms:{time:{value:0},amount:{value:0},burst:{value:0}},
    transparent:true,blending:T.CustomBlending,depthTest:false,depthWrite:false,
    blendSrc:T.OneFactor,blendDst:T.OneFactor,
    blendSrcAlpha:T.OneFactor,blendDstAlpha:T.OneMinusSrcAlphaFactor,
    vertexShader:`varying vec2 uvp;
      void main(){uvp=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:boltShader
  })
  const plane=new T.Mesh(new T.PlaneGeometry(1,1),material)
  plane.renderOrder=8
  plane.visible=false
  return plane
}
export class Effects {
  private spray=nanites()
  private shock=new T.Mesh(new T.RingGeometry(.94,1,80),new T.MeshBasicMaterial({transparent:true,
    color:0x7df9ff,blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide}))
  private map=haloMap()
  private flares:Record<string,T.Sprite>={}
  private beams=Array.from({length:7},makeBeam)
  private mounts:Part[]=[]
  private joint=vec(0,-1,0)
  private charge=-1
  private triggers=sides.map(()=>new Trigger())
  private started=[0,0]
  private previous:Mode[]=['off','off']
  private shots=Array.from({length:6},()=>({id:-1,origin:vec(),aim:vec()}))
  constructor(private suit:Suit){
    for(let i=0;i<6;i++){
      const mount=suit.parts.Pod.clone()
      mount.visible=false
      this.mounts.push(mount)
    }
    suit.root.add(...this.beams,...this.mounts,this.spray,this.shock)
  }
  private fit(slot:number,name:string,origin:T.Vector3,axis:T.Vector3,k:number,width:number,length=width){
    const part=this.mounts[slot]
    part.visible=k>.002
    part.geometry=this.suit.parts[name].geometry
    part.position.copy(origin)
    part.quaternion.setFromUnitVectors(this.joint,axis)
    part.scale.set(width*Math.sqrt(k),length*k,width*Math.sqrt(k))
    return part
  }
  private shoot(slot:number,origin:T.Vector3,axis:T.Vector3,t:number,length:number,width:number,energy:number,travel?:number){
    if(energy<=.003||length<=.005)return
    const ray=this.beams[slot]
    const offset=travel??0
    ray.visible=true
    ray.position.copy(origin).addScaledVector(axis,offset+length*.5)
    ray.scale.set(length,width,1)
    ray.rotation.z=Math.atan2(axis.y,axis.x)
    const u=ray.material.uniforms
    u.amount.value=energy
    u.time.value=t*.001
    u.burst.value=travel===undefined?0:1
  }
  private shine(name:string,p:T.Vector3,w:number,h:number,color:number,intensity:number,screen=false){
    let s=this.flares[name]
    if(!s){
      s=new T.Sprite(new T.SpriteMaterial({
        map:this.map,blending:T.AdditiveBlending,transparent:true,
        depthTest:!screen,depthWrite:false,toneMapped:false
      }))
      this.suit.root.add(s)
      s.renderOrder=9
      this.flares[name]=s
    }
    s.visible=intensity>.008
    if(!s.visible)return
    s.position.copy(p)
    s.material.color.setHex(color)
    s.scale.set(w,h,1)
    s.material.opacity=intensity
  }
  reset(){
    this.triggers.forEach(t=>t.reset())
    this.previous=['off','off']
    this.charge=-1
  }
  render(frame:Frame,t:number,age:number,pointer:T.Vector3|null,reach:number,count:number,opening:number,flash:number){
    for(const v of Object.values(this.flares))v.visible=false
    for(const beam of this.beams)beam.visible=false
    for(const mount of this.mounts)mount.visible=false
    const p=this.suit.parts
    const time=t/1000
    const spot=(part:Part,offset:T.Vector3)=>offset.multiply(part.scale).applyQuaternion(part.quaternion).add(part.position)
    const reactor=age<.46?p.Trigger:p.Reactor
    this.shock.visible=age>=0&&age<.35
    if(this.shock.visible){
      this.shock.position.copy(spot(reactor,vec(0,0,.095)))
      this.shock.scale.setScalar(.14+1.55*smooth(age,0,.35))
      this.shock.material.opacity=.8*(1-smooth(age,0,.35))
    }
    this.spray.visible=age>=0&&age<SEALED&&count>0
    if(this.spray.visible){
      this.spray.geometry.setDrawRange(0,count)
      const u=this.spray.material.uniforms
      u.clock.value=age;u.origin.value.copy(reactor.position)
      for(const [i,s] of sides.entries()){
        const end=(index:number,a:string,b:string,start:number,stop:number)=>{
          const tip=u.tips.value[index]
          tip.copy(p[a].position).lerp(p[b].position,smooth(age,start,stop))
          this.shine('wave'+index,tip,.5,.45,0x7df9ff,.38*smooth(age,start,start+.08)*(1-smooth(age,stop-.04,stop)))
        }
        if(age<.59)end(i,'Reactor','Upper'+s,.1,.59)
        else if(age<1.02)end(i,'Upper'+s,'Fore'+s,.59,1.02)
        else end(i,'Fore'+s,'Palm'+s,1.02,1.75)
        if(age<2.04)end(i+2,'Thigh'+s,'Knee'+s,1.45,2.04)
        else end(i+2,'Knee'+s,'Boot'+s,2.04,2.95)
        end(i+4,'Neck','Visor',2.8,4.2)
      }
    }
    const front=vec(0,0,1).applyQuaternion(reactor.quaternion).z
    if(reactor.visible&&front>0){
      const c=spot(reactor,vec(0,0,.087))
      const k=(age<0?1.03:.8)*(.97+.055*Math.sin(time*3.75)+.4*Math.exp(-(((age-.63)*7)**2)))*front
      this.shine('arc',c,.68*reactor.scale.x,.62*reactor.scale.x,0x39c3ff,k+flash*2)
      this.shine('arcBloom',c,1.18*reactor.scale.x,.053,0x9beaff,k*.46)
    }
    for(const [i,side] of sides.entries()){
      const s=2*i-1
      const eye=spot(p.Visor,vec(.093*s,-.002,.203))
      const eyes=smooth(age,4.08,4.2)*(1-opening)
      const headOn=vec(0,0,1).applyQuaternion(p.Visor.quaternion).z
      const k=eyes*clamp(headOn,0,1)*(.62+.65*flash)
      const size=p.Visor.scale.x
      this.shine('eye'+side,eye,.46*size,.21*size,0x51caff,k)
      this.shine('streak'+side,eye,.74*size,.022*size,0x81dfff,k*.65)
      const palm=p['Palm'+side]
      const c=spot(palm,vec(0,-.123,.081))
      const facing=vec(0,0,1).applyQuaternion(palm.quaternion).z
      const handScale=palm.scale.x
      if(palm.visible&&age>1.59)this.shine('palm'+side,c,.44*handScale,.44*handScale,0x48bcff,.56*facing)
      const uni=this.suit.paint.uniforms
      uni.beamStrength.value[i]=0
      const touch=pointer&&(pointer.x>=0?1:0)===i
      const trigger=this.triggers[i]
      const armed=age===SEALED&&!frame.pressing
      if(!armed||touch)trigger.reset()
      const mode=!armed?'off':touch?'beam':trigger.update(frame.mode[side],t)
      const slot=3*i
      if(mode!==this.previous[i]){
        this.started[i]=t
        this.previous[i]=mode
        for(let j=0;j<3;j++)this.shots[slot+j].id=-1
      }
      if(mode==='off')continue
      const dt=(t-this.started[i])*.001
      const grow=smooth(dt,0,.28)
      const fore=p['Fore'+side]
      const axis=palm.position.clone().sub(fore.position).normalize()
      const normal=vec(0,0,1).applyQuaternion(palm.quaternion)
      const wrist=palm.position.clone()
      // Attachments grow out of the hand or the shoulder socket. All fire
      // origins below come from these same transforms, including during roll.
      if(mode==='shield'){
        const hub=spot(palm,vec(0,-.122,-.159))
        const disc=this.fit(slot,'Shield',hub,axis,grow,handScale)
        disc.quaternion.copy(palm.quaternion).multiply(new T.Quaternion(0,1,0,0))
        disc.scale.setScalar(grow*handScale)
        this.shine('shield'+side,spot(disc,vec(0,0,.138)),1.24*handScale,1.24*handScale,0x36d5ff,.78*grow)
        continue
      }
      if(mode==='blade'||mode==='hammer'){
        const blade=mode==='blade'
        const dir=blade?p['Finger'+side+'5'].position.clone().sub(wrist).normalize():axis
        if(dir.lengthSq()<.5)dir.copy(axis)
        const hub=blade?spot(palm,vec(0,-.089,-.121)):wrist
        const tool=this.fit(slot,blade?'Blade':'Hammer',hub,dir,grow,handScale,handScale)
        const tip=spot(tool,vec(0,blade?-1.13:-.37,.06))
        this.shine('edge'+side,tip,.72,.72,0x58dbff,grow*.88)
        uni.beamPos.value[i].set(tip.x,tip.y)
        uni.beamStrength.value[i]=.45*grow
        continue
      }
      const volley=mode==='volley',array=mode==='array'
      const burst=mode==='burst'||volley
      const halo=burst?0xff802c:0x40caff
      const hot=burst?0xffebaf:0xd9ffff
      if(mode==='burst'){
        const dir=axis.clone().lerp(vec(.34*s,.14,1).normalize(),.41).normalize()
        const cannon=this.fit(slot,'Cannon',wrist,dir,grow,handScale)
        c.copy(spot(cannon,vec(0,-.445,0)))
      }
      if(volley||array)c.copy(spot(p['Shoulder'+side],vec(.074*s,.142,.025)))
      let aim=touch?pointer.clone().sub(c).setZ(0):vec()
      if(aim.length()<.1){
        if(array||volley)aim.set(s,.36+.25*Math.tanh(palm.position.y),0)
        else if(burst)aim.set(.36*s+.58*axis.x,.13+.52*axis.y,0)
        else aim.set(s*.39+normal.x,.14+normal.y,0)
      }
      if(aim.lengthSq()<.01)aim.x=s
      aim.normalize()
      const delay=mode==='beam'?0:.23
      const cue=smooth(dt,delay,delay+.14)
      uni.beamStrength.value[i]=cue
      uni.beamPos.value[i].set(c.x,c.y)
      const amp=(.95+.045*Math.sin(t*.034))*cue
      const count=volley||array?3:1
      for(let j=0;j<count;j++){
        const id=slot+j
        const origin=c.clone()
        const dir=aim.clone()
        if(volley||array){
          const a=(j-1)*.28*s
          dir.set(aim.x*Math.cos(a)-aim.y*Math.sin(a),aim.x*Math.sin(a)+aim.y*Math.cos(a),0)
          const anchor=c.clone().add(vec((j-1)*s*.119,.096-.052*j,-.05*j).multiplyScalar(grow))
          const nozzle=dir.clone().setZ(1.05).normalize()
          const pod=this.fit(id,'Pod',anchor,nozzle,grow,.53,.83)
          origin.copy(spot(pod,vec(0,-.327,0)))
        }
        const w=count===1?handScale:.49
        let power=amp
        if(burst){
          const clock=dt-delay-j*.105
          if(clock<0)continue
          const cycle=volley?.94:.57
          const phase=clock%cycle/cycle
          const shot=this.shots[id]
          if(shot.id!==Math.floor(clock/cycle)){
            shot.id=Math.floor(clock/cycle)
            shot.origin.copy(origin)
            shot.aim.copy(dir)
          }
          const length=phase*reach*1.92
          const tail=Math.max(0,length-(volley?.57:.89))
          this.shoot(id,shot.origin,shot.aim,t,length-tail,.38*w,1,tail)
          const tip=shot.origin.clone().addScaledVector(shot.aim,length)
          this.shine('shot'+id,tip,.53*w,.53*w,halo,1.44,true)
          this.shine('hot'+id,tip,.19*w,.19*w,hot,2,true)
          power=1-smooth(phase,.07,.42)
        }else{
          this.shoot(id,origin,dir,t,reach*smooth(dt,delay+.069,delay+.25),.54*w,amp)
        }
        this.shine('flash'+id,origin,1.18*w,.85*w,halo,power*1.29,true)
        this.shine('core'+id,origin,.31*w,.35*w,hot,power*2,true)
        this.shine('ray'+id,origin,1.67*w,.028*w,hot,power,true)
      }
    }
    if(!pointer&&this.previous[0]==='beam'&&this.previous[1]==='beam'){
      if(this.charge<0)this.charge=t
      const dt=(t-this.charge)*.001
      const k=smooth(dt,.14,.78)
      const heart=spot(reactor,vec(0,0,.098))
      this.shine('charge',heart,1.3,1.3,0x42ceff,k*1.7,true)
      this.shine('chargeLine',heart,2.6,.077,0xcaffff,k,true)
      const dir=vec(0,0,1).applyQuaternion(reactor.quaternion)
      dir.set(dir.x,-.49+dir.y*.31,0).normalize()
      this.shoot(6,heart,dir,t,reach*smooth(dt,.78,1.06),1.24,k)
    }else this.charge=-1
  }
}
