import {smooth,vec,type Part} from './suit'
import type {Frame} from './rig'
import {SEALED} from './sequence'

// Travel time of the plating front in local coordinates. The same route is
// used when the suit retracts, so it never pulls away from a moving limb.
export function arrival(name:string,x:number,y:number,z:number){
  const radial=Math.hypot(x,y+.337,(z-.421)*.51)
  if(name==='Reactor'||name==='Digit')return -2
  if(name==='Chest'||name.startsWith('Pectoral'))return .49+radial*4.11
  if(name==='Spine'||name.startsWith('Abs'))return 1.86-y*3.16+Math.abs(x)*.88
  if(name==='Pelvis')return 4.77-y*2.15+Math.abs(x)*.62
  if(name.startsWith('Shoulder'))return 3.06+Math.hypot(x,y,z)*2.83-y*.33
  if(name.startsWith('Upper'))return 3.41-y*2.22+Math.abs(x)*.42
  if(name.startsWith('Elbow'))return 5.04-y
  if(name.startsWith('Fore'))return 5.05-y*2.15
  if(name.startsWith('Palm'))return 6.54-y*2.68
  if(name.startsWith('Thigh'))return 4.98-y*2.14+Math.abs(x)*.38
  if(name.startsWith('Knee'))return 7.32-y*1.4
  if(name.startsWith('Shin'))return 7.29-y*1.96
  if(name.startsWith('Boot'))return 9.38-y*1.7+z*.69
  if(name==='Neck')return 8.52+y*4.38
  if(name==='Cowl')return 10.17+y*2.22+.42*z
  if(name==='Visor')return 11.51+(.359-y)*1.21
  return 0
}

export function assemble(p:Part,age:number,f:Frame){
  const name=p.name
  if(name==='Reactor'){
    const k=smooth(age,.03,.79)
    const hub=f.bones.Pelvis.pos.clone().multiplyScalar(.274)
    hub.z=p.position.z
    p.position.lerp(hub,.65*(1-smooth(age,.26,1.18)))
    p.scale.multiplyScalar(.93+.07*k+.037*Math.sin(k*Math.PI))
    p.rotateZ(-1.04*(1-k))
    return
  }
  if(age===SEALED)return
  if(age<0){p.visible=false;return}
  if(name.startsWith('Finger')){
    const i=Number(name.slice(7))
    const t=6.81+.18*(i%3)+.05*Math.floor(i/3)
    const k=smooth(age,t,t+.39)
    p.visible=k>0
    p.scale.y*=k
    return
  }
  p.visible=age>=p.geometry.userData.first-.11
  if(!p.visible)return
  if(name==='Neck')p.scale.y*=.41+.59*smooth(age,12.95,13.62)
  if(name==='Visor'||name==='Cowl'){
    const raised=1-smooth(age,12.51,13.53)
    p.position.y-=.055*raised
    if(name==='Visor'){
      const hinge=vec(0,.186,.047).multiply(p.scale)
      const pre=hinge.clone().applyQuaternion(p.quaternion)
      p.rotateX(-1.396*raised)
      p.position.add(pre.sub(hinge.applyQuaternion(p.quaternion)))
      p.position.y+=.055*raised
      p.position.z+=.082*Math.sin(Math.PI*raised)
    }
  }
}
