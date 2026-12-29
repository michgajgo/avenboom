import * as T from 'three'
import {smooth, vec, type Parts,sides} from './suit'

// One continuous, overlapping flexible underlayer at joints. Even when the
// wrist turns edge-on, the end of the forearm remains inside the gauntlet.
// Dark articulated material covers the gaps between rigid plates.
function enamel(){
  const c=document.createElement('canvas');c.width=c.height=128
  const g=c.getContext('2d')!
  const shade=g.createRadialGradient(48,40,3,64,64,76)
  for(const [at,color] of [[0,'#adb1be'],[.12,'#494654'],[.45,'#241a23'],[1,'#090c14']] as const)shade.addColorStop(at,color)
  g.fillStyle=shade;g.fillRect(0,0,128,128)
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace
  return map
}

export class Liner {
  private mesh=new T.InstancedMesh(new T.SphereGeometry(1,14,10),
    new T.MeshMatcapMaterial({matcap:enamel()}),64)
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
    const upper=smooth(age,3.52,4.56)
    const lower=smooth(age,5.25,6.41)
    const fingers=smooth(age,5.21,5.69)
    const c=p.Chest.position,waist=p.Pelvis.position
    for(const s of sides){
      const a=p['Upper'+s].position,b=p['Fore'+s].position,h=p['Palm'+s].position
      const t=p['Thigh'+s].position,k=p['Knee'+s].position,f=p['Boot'+s].position
      span(waist,t,.158*lower)
      span(t,k,.119*lower)
      span(k,k,.108*lower)
      span(f,f,.089*lower)
      const hinge=vec(0,0,-.036).applyQuaternion(p['Elbow'+s].quaternion).add(b)
      span(hinge,hinge,.082*upper)
      span(hinge,h,.069*upper)
      span(h,h,.076*upper)
      span(a,p['Shoulder'+s].position,.177*smooth(age,1.83,2.39))
      span(c,a,.127*upper)
      for(let i=0;i<15;i++){
        const digit=p['Finger'+s+i]
        const tip=vec(0,-.084*digit.scale.y).applyQuaternion(digit.quaternion).add(digit.position)
        span(digit.position,tip,fingers*(i<3?.028:i>=12?.021:.026))
      }
    }
    span(c.clone().lerp(waist,.24),waist.clone().lerp(c,.12),.303*smooth(age,2.82,3.24),.205)
    const collar=vec(0,.18,0).applyQuaternion(p.Neck.quaternion)
    const skull=vec(0,-.055,-.065).applyQuaternion(p.Cowl.quaternion).add(p.Cowl.position)
    span(collar,skull,.155*smooth(age,5.81,6.38),.177)
    g.instanceMatrix.needsUpdate=true
  }
}
