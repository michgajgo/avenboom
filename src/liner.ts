import * as T from 'three'
import {smooth, vec, type Parts,sides} from './suit'

// One continuous, overlapping flexible underlayer at joints. Even when the
// wrist turns edge-on, the end of the forearm remains inside the gauntlet.
// Red enamel, so a gap between plates reads as more armour and never as black.
function enamel(){
  const c=document.createElement('canvas');c.width=c.height=128
  const g=c.getContext('2d')!
  const shade=g.createRadialGradient(48,40,3,64,64,76)
  for(const [at,color] of [[0,'#ffd9cf'],[.12,'#e8504a'],[.45,'#a81723'],[1,'#6d0e19']] as const)shade.addColorStop(at,color)
  g.fillStyle=shade;g.fillRect(0,0,128,128)
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace
  return map
}

export class Liner {
  private mesh=new T.InstancedMesh(new T.SphereGeometry(1,14,10),
    new T.MeshMatcapMaterial({matcap:enamel()}),38)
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
    g.visible=age>3.85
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
    const upper=smooth(age,6.33,7.05)
    const lower=smooth(age,9.25,10.22)
    const c=p.Chest.position,waist=p.Pelvis.position
    for(const s of sides){
      const a=p['Upper'+s].position,b=p['Fore'+s].position,h=p['Palm'+s].position
      const t=p['Thigh'+s].position,k=p['Knee'+s].position,f=p['Boot'+s].position
      span(waist,t,.206*lower)
      span(t,k,.161*lower)
      span(k,f,.123*lower)
      span(k,k,.151*lower)
      span(f,f,.107*lower)
      span(a,b,.15*upper)
      span(b,b,.14*upper)
      span(b,h,.106*upper)
      span(h,h,.106*upper)
      span(a,p['Shoulder'+s].position,.177*smooth(age,3.85,4.3))
      span(c,a,.139*upper)
    }
    span(c.clone().lerp(waist,.24),waist.clone().lerp(c,.12),.365*smooth(age,4.75,5.2),.205)
    g.instanceMatrix.needsUpdate=true
  }
}
