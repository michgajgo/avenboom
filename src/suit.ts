import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { finishes, makePaint } from './metal'

import {arrival} from './assembly'

export type Part=T.Mesh<T.BufferGeometry,T.ShaderMaterial>
export type Parts=Record<string,Part>
export const sides=['L','R'] as const
export type Side=typeof sides[number]
export const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
export const smooth=(v:number,a:number,b:number)=>T.MathUtils.smoothstep(v,a,b)
export const clamp=T.MathUtils.clamp
async function geometry(file:string,high=false){
  const {scene}=await new GLTFLoader().loadAsync(file)
  const shapes=new Map<string,T.BufferGeometry>()
  // Merge the submeshes for each rigid attachment into one draw call while
  // retaining the individual material properties of every piece.
  for(const pivot of scene.children){
    const sub:T.BufferGeometry[]=[]
    let first=Infinity
    pivot.traverse(child=>{
      if(!(child instanceof T.Mesh))return
      const geo=child.geometry as T.BufferGeometry
      const count=geo.attributes.position.count
      const pos=geo.attributes.position, activation=new Float32Array(count)
      const rgb=new Float32Array(count*3), finish=new Float32Array(count*2)
      const m=finishes[child.material.name]
      if(!m) throw new Error('Unknown coating '+child.material.name)
      for(let k=0;k<count;k++){
        activation[k]=arrival(pivot.name,pos.getX(k),pos.getY(k),pos.getZ(k))
        first=Math.min(first,activation[k])
        rgb[k*3]=m[0];rgb[k*3+1]=m[1];rgb[k*3+2]=m[2]
        finish[k*2]=m[3];finish[k*2+1]=m[4]
      }
      geo.setAttribute('activation',new T.BufferAttribute(activation,1))
      geo.setAttribute('pigment',new T.BufferAttribute(rgb,3))
      geo.setAttribute('finish',new T.BufferAttribute(finish,2))
      sub.push(geo)
    })
    const g=mergeGeometries(sub)
    g.userData.first=first
    g.computeBoundingSphere()
    shapes.set(pivot.name,g)
    sub.forEach(g=>g.dispose())
    if(high&&shapes.size%4===0)await new Promise(resolve=>setTimeout(resolve,0))
  }
  return shapes
}
export async function loadSuit(){
  const paint=makePaint()
  const root=new T.Group()
  const parts:Parts={}
  const base=await geometry('./mark-iv.glb')
  for(const [name,g] of base){
    const p=new T.Mesh(g,paint.material)
    if(name==='Cowl'){
      p.material=p.material.clone()
      p.material.defines={OPEN_COWL:1}
      p.material.uniforms=paint.uniforms
    }
    p.name=name
    parts[p.name]=p
    if(p.name!=='Digit')root.add(p)
  }
  // Thirty linked digits share the same source mesh and one GPU submission.
  const digits=new T.InstancedMesh(parts.Digit.geometry,paint.material,30)
  digits.frustumCulled=false
  digits.instanceMatrix.setUsage(T.DynamicDrawUsage)
  root.add(digits)
  const phalanges:Part[]=[]
  for(const side of sides){
    for(let i=0;i<15;i++){
      const p=parts.Digit.clone()
      p.name='Finger'+side+i
      parts[p.name]=p
      phalanges.push(p)
    }
  }
  let hd:Map<string,T.BufferGeometry>|undefined
  void geometry('./mark-iv-hd.glb',true).then(result=>{hd=result}).catch(()=>console.warn('Standard detail mesh in use'))
  let high=false
  const syncHands=()=>{
    const detailed=!!hd&&paint.uniforms.economy.value===0
    if(detailed!==high){
      const shapes=detailed?hd!:base
      for(const [name,g] of shapes)parts[name].geometry=g
      digits.geometry=parts.Digit.geometry
      high=detailed
    }
    digits.count=0
    for(const p of phalanges){
      if(!p.visible)continue
      p.updateMatrix()
      digits.setMatrixAt(digits.count++,p.matrix)
    }
    digits.instanceMatrix.needsUpdate=true
  }
  return {parts,paint,root,syncHands}
}
export type Suit=Awaited<ReturnType<typeof loadSuit>>
