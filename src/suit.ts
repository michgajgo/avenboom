import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { finishes, makePaint } from './metal'

export type Part=T.Mesh<T.BufferGeometry,T.ShaderMaterial>
export type Parts=Record<string,Part>
export const sides=['L','R'] as const
export type Side=typeof sides[number]
export const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
export const smooth=(v:number,a:number,b:number)=>T.MathUtils.smoothstep(v,a,b)
export const clamp=T.MathUtils.clamp
export async function loadSuit(){
  const paint=makePaint()
  const {scene}=await new GLTFLoader().loadAsync('./suit.glb')
  const root=new T.Group()
  const parts:Parts={}
  // Merge the submeshes for each rigid attachment into one draw call while
  // retaining the individual material properties of every piece.
  for(const pivot of scene.children){
    const sub:T.BufferGeometry[]=[]
    pivot.traverse(child=>{
      if(!(child instanceof T.Mesh))return
      const geo=child.geometry as T.BufferGeometry
      const count=geo.attributes.position.count
      const rgb=new Float32Array(count*3), finish=new Float32Array(count*2)
      const m=finishes[child.material.name]
      if(!m) throw new Error('Unknown coating '+child.material.name)
      for(let k=0;k<count;k++){
        rgb[k*3]=m[0];rgb[k*3+1]=m[1];rgb[k*3+2]=m[2]
        finish[k*2]=m[3];finish[k*2+1]=m[4]
      }
      geo.setAttribute('pigment',new T.BufferAttribute(rgb,3))
      geo.setAttribute('finish',new T.BufferAttribute(finish,2))
      sub.push(geo)
    })
    const p=new T.Mesh(mergeGeometries(sub),paint.material)
    if(pivot.name==='Cowl'){
      p.material=p.material.clone()
      p.material.defines={OPEN_COWL:1}
      p.material.uniforms=paint.uniforms
    }
    p.position.copy(pivot.position)
    p.name=pivot.name
    parts[p.name]=p
    if(p.name!=='Digit')root.add(p)
    sub.forEach(g=>g.dispose())
  }
  for(const side of sides){
    for(let i=0;i<15;i++){
      const p=parts.Digit.clone()
      p.name='Finger'+side+i
      parts[p.name]=p
      root.add(p)
    }
  }
  return {parts,paint,root}
}
export type Suit=Awaited<ReturnType<typeof loadSuit>>
