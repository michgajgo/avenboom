import * as T from 'three'
import {smooth, vec, type Parts,sides} from './suit'

// One continuous, overlapping flexible underlayer at joints. Even when the
// wrist turns edge-on, the end of the forearm remains inside the gauntlet.
// Dark articulated material covers the gaps between rigid plates.
function enamel(){
  const c=document.createElement('canvas');c.width=c.height=128
  const g=c.getContext('2d')!
  const shade=g.createRadialGradient(48,40,3,64,64,76)
  for(const [at,color] of [[0,'#646d78'],[.12,'#333840'],[.45,'#13161c'],[1,'#07090c']] as const)shade.addColorStop(at,color)
  g.fillStyle=shade;g.fillRect(0,0,128,128)
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace
  return map
}

export class Liner {
  private mesh=new T.InstancedMesh(new T.SphereGeometry(1,20,14),
    new T.MeshMatcapMaterial({matcap:enamel()}),160)
  private obj=new T.Object3D()
  private down=vec(0,-1)
  private d=vec()
  constructor(root:T.Group){
    this.mesh.frustumCulled=false
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    root.add(this.mesh)
  }
  draw(p:Parts,age:number){
    const g=this.mesh
    g.visible=age>=0
    if(!g.visible)return
    g.count=0
    const span=(a:T.Vector3,b:T.Vector3,r:number,depth=r)=>{
      if(r<.005)return
      const v=this.d.subVectors(b,a)
      const len=v.length()
      const o=this.obj
      o.position.copy(a).lerp(b,.5)
      o.scale.set(r,len*.55+r*.72,depth)
      if(len>.001)o.quaternion.setFromUnitVectors(this.down,v.normalize())
      else o.quaternion.identity()
      o.updateMatrix()
      g.setMatrixAt(g.count++,o.matrix)
    }
    const upper=smooth(age,.60,1.01)
    const lower=smooth(age,1.46,2.03)
    const fingers=smooth(age,1.42,1.75)
    const cuff=(a:T.Vector3,b:T.Vector3,r:number)=>{
      span(a,b,r)
      for(let i=0;i<=4;i++){
        const center=a.clone().lerp(b,i/4)
        span(center,center,r*(1.05-.06*i/4))
      }
    }
    const c=p.Chest.position,waist=p.Pelvis.position
    for(const s of sides){
      const a=p['Upper'+s].position,b=p['Fore'+s].position,h=p['Palm'+s].position
      const t=p['Thigh'+s].position,k=p['Knee'+s].position,f=p['Boot'+s].position
      cuff(waist,t,.16*smooth(age,1.28,1.54))
      cuff(t,t.clone().lerp(k,lower),.137*smooth(age,1.47,1.66))
      span(k,k,.131*smooth(age,1.95,2.07))
      cuff(k,k.clone().lerp(f,smooth(age,2.05,2.64)),.083*smooth(age,2.05,2.24))
      span(f,f,.115*smooth(age,2.52,2.71))
      const hinge=vec(0,0,-.036).applyQuaternion(p['Elbow'+s].quaternion).add(b)
      cuff(a,a.clone().lerp(hinge,upper),.107*smooth(age,.61,.81))
      span(hinge,hinge,.111*smooth(age,.92,1.05))
      cuff(hinge,hinge.clone().lerp(h,smooth(age,1.02,1.43)),.091*smooth(age,1.02,1.21))
      span(h,h,.085*smooth(age,1.3,1.48))
      span(a,p['Shoulder'+s].position,.177*smooth(age,.48,.71))
      cuff(c,a,.143*smooth(age,.42,.69))
      cuff(c.clone().lerp(waist,.28),a,.129*smooth(age,.56,.85))
      for(let i=0;i<15;i++){
        const digit=p['Finger'+s+i]
        const length=[.066,.083,.094,.086,.068][Math.floor(i/3)]*[1,.81,.67][i%3]
        const tip=vec(0,-length).applyQuaternion(digit.quaternion).add(digit.position)
        span(digit.position,tip,fingers*(i<3?.028:i>=12?.021:.026))
      }
    }
    const torso=smooth(age,.68,1.01)
    span(c.clone().lerp(waist,.24),c.clone().lerp(waist,.24+.64*smooth(age,.73,1.32)),.315*torso,.217*torso)
    for(let i=1;i<=6;i++){
      const at=c.clone().lerp(waist,i/7)
      const reach=smooth(age,.48+i*.117,.66+i*.117)
      span(at,at,.319*reach,.213*reach)
    }
    const collar=vec(0,.18,0).applyQuaternion(p.Neck.quaternion)
    const skull=vec(0,-.155,-.066).applyQuaternion(p.Cowl.quaternion).add(p.Cowl.position)
    cuff(c,collar,.15*smooth(age,2.78,3.01))
    cuff(collar,skull,.157*smooth(age,2.96,3.36))
    g.instanceMatrix.needsUpdate=true
  }
}
