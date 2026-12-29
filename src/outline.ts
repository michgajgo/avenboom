import type { Frame } from './rig'
import { makeMatte } from './matte'
import { sides,vec } from './suit'

// Fallback silhouette for browsers without a segmentation delegate. Draw the
// volume of each bone in the same camera coordinates used by the projection.
export function bodyOutline(f:Frame,aspect:number,seg?:import("./matte").Matte){
  const w=Math.round(240*Math.min(1,aspect))
  const h=Math.round(240*Math.min(1,1/aspect))
  const mask=new Float32Array(w*h)
  if(seg){
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=Math.floor(y*seg.height/h)*seg.width+Math.floor(x*seg.width/w)
      if(seg.pixels[4*i+2]>10)mask[y*w+x]=1
    }
  }
  const u=f.unit*h
  function oval(p:ReturnType<typeof vec>,rx:number,ry=rx){
    const x=w*.5-h*f.center.x-p.x*u
    const y=h*(.5-f.center.y)-p.y*u
    rx*=u;ry*=u
    for(let j=Math.max(0,Math.ceil(y-ry));j<=Math.min(h-1,y+ry);j++){
      const dx=rx*Math.sqrt(Math.max(0,1-((j-y)/ry)**2))
      const left=Math.max(0,Math.ceil(x-dx)),right=Math.min(w,Math.ceil(x+dx))
      if(right>left)mask.fill(1,j*w+left,j*w+right)
    }
  }
  function capsule(a:string,b:string,r:number,r2=r){
    const p=f.bones[a].pos,q=f.bones[b].pos
    for(let i=0;i<=12;i++)oval(p.clone().lerp(q,i/12),r+(r2-r)*i/12)
  }
  const head=f.bones.Cowl
  oval(head.pos.clone().add(vec(0,.07)),head.scale.x*.375,head.scale.y*.438)
  capsule('Cowl','Neck',.193,.267)
  capsule('Chest','Pelvis',.535,.545)
  for(const s of sides){
    capsule('Upper'+s,'Elbow'+s,.219,.18)
    capsule('Elbow'+s,'Palm'+s,.18,.135)
    capsule('Palm'+s,'Finger'+s+'8',.166,.155)
    for(const i of [2,5,8,11,14])capsule('Palm'+s,'Finger'+s+i,.09,.075)
    capsule('Thigh'+s,'Knee'+s,.32,.214)
    capsule('Knee'+s,'Boot'+s,.192,.162)
    oval(f.bones['Boot'+s].pos.clone().add(vec(0,-.125)),.23,.28)
  }
  return makeMatte(mask,w,h)
}
