import * as T from 'three'
import {sides,vec,clamp,smooth,type Suit,type Part} from './suit'
import {Trigger,type Mode} from './gesture'
import type { Frame } from './rig'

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
    gl_FragColor=vec4(color,head*amount);
  }
`
function makeBeam(){
  const material=new T.ShaderMaterial({
    uniforms:{time:{value:0},amount:{value:0},burst:{value:0}},
    transparent:true,blending:T.AdditiveBlending,depthTest:false,depthWrite:false,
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
  private map=haloMap()
  private flares:Record<string,T.Sprite>={}
  private beams=sides.map(()=>makeBeam())
  private triggers=sides.map(()=>new Trigger())
  private started=[0,0]
  private previous:Mode[]=['off','off']
  private last=[0,0]
  private burstOrigin=[vec(),vec()]
  private burstAim=[vec(),vec()]
  private dock=new T.Group()
  private arms:T.Mesh[][]=[]
  private rnd=Array.from({length:38},(_,i)=>[Math.sin(i*33.7),Math.cos(i*44.4),i/38])
  constructor(private suit:Suit){
    suit.root.add(...this.beams,this.dock)
    const steel=new T.MeshStandardMaterial({color:0x363c46,metalness:.56,roughness:.35})
    const black=new T.MeshStandardMaterial({color:0x14171e,metalness:.31,roughness:.54})
    const rim=new T.MeshStandardMaterial({color:0x949dab,metalness:.62,roughness:.25})
    const amber=new T.MeshBasicMaterial({color:0xffc374})
    const barrel=new T.CylinderGeometry(.5,.5,1,14)
    const hub=new T.CylinderGeometry(.5,.5,1,24)
    // Paired retractable manipulators carry the shoulder shells to the wearer.
    for(let j=0;j<2;j++){
      const meshes:T.Mesh[]=[]
      for(let i=0;i<17;i++){
        const m=new T.Mesh(i<9?barrel:hub,[black,steel,rim,black,rim,steel,black,rim,amber,black,steel,black,rim,black,steel,rim,black][i])
        meshes.push(m)
        this.dock.add(m)
      }
      this.arms.push(meshes)
    }
    const k=new T.DirectionalLight(0xffedd7,3.1)
    k.position.set(-2,4,4)
    this.dock.add(k,new T.HemisphereLight(0xe0f5ff,0xffccc5,2.1))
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
  private mechanics(age:number){
    this.dock.visible=age>.45&&age<2.28
    if(!this.dock.visible)return
    const retraction=smooth(age,1.48,2.25)
    for(const [j,side] of sides.entries()){
      const s=j*2-1
      const shell=this.suit.parts['Shoulder'+side]
      const dock=shell.position.clone().add(vec(.19*s,.06,.02))
      const home=vec(s*3.8,1.62,-1)
      const p=dock.lerp(home,retraction)
      const wrist=p.clone().add(vec(.168*s,.185,.013))
      const joint=p.clone().add(vec(s*.68,.53-.22*smooth(age,.63,1.37),-.237))
      const fixed=vec(s*3.7,-1.52,-1.75)
      const arm=this.arms[j]
      function link(i:number,a:T.Vector3,b:T.Vector3,r:number){
        const m=arm[i],d=b.clone().sub(a)
        m.position.copy(a).lerp(b,.5)
        m.scale.set(r,d.length(),r)
        m.quaternion.setFromUnitVectors(vec(0,1),d.normalize())
      }
      link(0,fixed,joint,.154)
      link(1,joint,wrist,.127)
      link(2,joint.clone().lerp(wrist,.38),wrist,.076)
      const shift=vec(0,.081,.035)
      link(3,joint.clone().add(shift),wrist.clone().add(shift),.036)
      link(4,joint.clone().sub(shift),wrist.clone().sub(shift),.031)
      link(5,wrist,p,.102)
      link(6,p.clone().add(vec(0,-.025,0)),p.clone().add(vec(-s*.046,.039,0)),.15)
      link(7,joint.clone().lerp(fixed,.073),joint,.188)
      link(8,wrist.clone().lerp(p,.63),wrist.clone().lerp(p,.69),.105)
      for(const [index,center] of [joint,wrist].entries()){
        const size=index?.86:1.22
        for(let k=0;k<4;k++){
          const m=arm[9+index*4+k]
          m.position.copy(center).add(vec(0,0,k*.029*size))
          m.rotation.x=Math.PI/2
          const d=[.238,.192,.157,.102][k]*size
          m.scale.set(d,.128*size,d)
        }
      }
    }
  }
  reset(){
    this.triggers.forEach(t=>t.reset())
    this.previous=['off','off']
  }
  render(frame:Frame,t:number,age:number,pointer:T.Vector3|null,reach:number){
    for(const v of Object.values(this.flares))v.visible=false
    this.mechanics(age)
    const p=this.suit.parts
    const time=t/1000
    const spot=(part:Part,offset:T.Vector3)=>offset.multiply(part.scale).applyQuaternion(part.quaternion).add(part.position)
    const reactor=p.Reactor
    const front=vec(0,0,1).applyQuaternion(reactor.quaternion).z
    if(reactor.visible&&front>0){
      const c=spot(reactor,vec(0,0,.065))
      const k=(.71+.055*Math.sin(time*3.75)+.4*Math.exp(-(((age-.63)*7)**2)))*front
      this.shine('arc',c,.72,.64,0x39c3ff,k)
      this.shine('arcBloom',c,1.16,.053,0x9beaff,k*.46)
    }
    for(const [i,side] of sides.entries()){
      const s=2*i-1
      const eye=spot(p.Visor,vec(.127*s,-.002,.291))
      const eyes=smooth(age,2.83,2.98)
      const headOn=vec(0,0,1).applyQuaternion(p.Visor.quaternion).z
      const k=eyes*clamp(headOn,0,1)*(.64+.32*Math.exp(-(((age-3)*5)**2)))
      const size=p.Visor.scale.x
      this.shine('eye'+side,eye,.46*size,.21*size,0x51caff,k)
      this.shine('streak'+side,eye,.74*size,.022*size,0x81dfff,k*.65)
      const palm=p['Palm'+side]
      const c=spot(palm,vec(0,-.123,.14))
      const facing=vec(0,0,1).applyQuaternion(palm.quaternion).z
      const handScale=palm.scale.x
      if(palm.visible)this.shine('palm'+side,c,.44*handScale,.44*handScale,0x48bcff,.56*facing)
      const beam=this.beams[i]
      beam.visible=false
      const uni=this.suit.paint.uniforms
      uni.beamStrength.value[i]=0
      const touch=pointer&&(pointer.x>=0?1:0)===i
      const mode=age<1.62?'off':touch?'beam':this.triggers[i].update(frame.mode[side],t)
      if(mode!==this.previous[i]){this.started[i]=t;this.previous[i]=mode;this.last[i]=-1}
      if(mode==='off')continue
      const burst=mode==='burst'
      const dt=(t-this.started[i])/1000
      const phase=burst?(dt%.58)/.58:dt
      const cue=burst?1-smooth(phase,.25,.58):smooth(dt,0,.19)
      if(burst){
        // Draw the volley from the outer gauntlet instead of the closed palm.
        c.copy(spot(p['Fore'+side],vec(.096*s,-.577,.149)))
      }
      uni.beamStrength.value[i]=cue
      uni.beamPos.value[i].set(c.x,c.y)
      const halo=burst?0xff802c:0x40caff, hot=burst?0xffebaf:0xd9ffff
      const amp=(.91+.09*Math.sin(t*.041))*cue
      this.shine('flash'+side,c,1.19*handScale,.94*handScale,halo,amp*1.29,true)
      this.shine('core'+side,c,.37*handScale,.35*handScale,hot,amp*2,true)
      this.shine('ray'+side,c,1.96*handScale,.027*handScale,hot,amp,true)
      let aim=pointer?.clone().sub(c).setZ(0)??vec()
      if(!touch || aim.length()<.1){
        const normal=vec(0,0,1).applyQuaternion(palm.quaternion)
        aim=vec(s*.56+normal.x*.37,.17+normal.y*.39)
      }
      aim.normalize()
      if(burst){
        const shot=Math.floor(dt/.58)
        if(shot!==this.last[i]){
          this.last[i]=shot
          this.burstOrigin[i].copy(c)
          this.burstAim[i].copy(aim)
        }
        aim.copy(this.burstAim[i]);c.copy(this.burstOrigin[i])
      }
      const head=burst?phase*reach*1.72:reach*smooth(dt,.093,.274)
      const tail=burst?Math.max(0,head-.84):0
      beam.visible=head>.015
      beam.position.copy(c).addScaledVector(aim,(head+tail)*.5)
      beam.scale.set(head-tail,(burst?.34:.57)*handScale*(1+Math.sin(time*38)*.045),1)
      beam.rotation.z=Math.atan2(aim.y,aim.x)
      const u=beam.material.uniforms
      u.time.value=time;u.amount.value=burst?1:amp;u.burst.value=burst?1:0
      if(burst){
        const point=c.clone().addScaledVector(aim,head*.96)
        this.shine('warhead'+side,point,.38,.38,halo,1.44,true)
        this.shine('hottest'+side,point,.16,.16,hot,2.4,true)
      }
      for(const [j,[x,y,delay]] of this.rnd.entries()){
        const cycle=(time*2.15+delay)%1
        const at=c.clone().addScaledVector(aim,cycle*.53)
        at.x+=x*cycle*.47;at.y+=y*cycle*.53-.12*cycle*cycle
        const w=(1-cycle)*.067*handScale
        this.shine(side+j,at,w,w,hot,(1-cycle)*cue*1.6,true)
      }
    }
  }
}
