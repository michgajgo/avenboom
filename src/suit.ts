import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { finishes, makePaint } from './metal.ts'
import {arrival} from './assembly.ts'

export type Part=T.Mesh<T.BufferGeometry,T.ShaderMaterial>
export type Parts=Record<string,Part>
export const sides=['L','R'] as const
export type Side=typeof sides[number]
export const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
export const smooth=(v:number,a:number,b:number)=>T.MathUtils.smoothstep(v,a,b)
export const clamp=T.MathUtils.clamp
async function geometry(file:string){
  const {scene}=await new GLTFLoader().loadAsync(file)
  const shapes=new Map<string,T.BufferGeometry>()
  // Merge the submeshes for each rigid attachment into one draw call while
  // retaining the individual material properties of every piece.
  for(const pivot of scene.children){
    const sub:T.BufferGeometry[]=[]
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
        rgb[k*3]=m[0];rgb[k*3+1]=m[1];rgb[k*3+2]=m[2]
        finish[k*2]=m[3];finish[k*2+1]=m[4]
      }
      if(file.endsWith('mark50.glb')){
        const uv=geo.attributes.uv, lock=new Float32Array(count)
        for(let k=0;k<count;k++)lock[k]=arrival(pivot.name,uv.getX(k)-.5,uv.getY(k)-.5,.31)
        geo.setAttribute('lockTime',new T.BufferAttribute(lock,1))
      }
      geo.setAttribute('activation',new T.BufferAttribute(activation,1))
      geo.setAttribute('pigment',new T.BufferAttribute(rgb,3))
      geo.setAttribute('finish',new T.BufferAttribute(finish,2))
      sub.push(geo)
    })
    const g=mergeGeometries(sub)
    g.computeBoundingSphere()
    shapes.set(pivot.name,g)
    sub.forEach(g=>g.dispose())
  }
  return shapes
}
// Batch rigid pieces by texture. Each vertex has exactly one panel index.
// Each panel has a uniform scale. Limb calibration only moves the sockets.
function batch(root:T.Group,parts:Parts,material:T.ShaderMaterial){
  const panels=Object.values(parts).filter(p=>p.material===material)
  const transform=new Float32Array(panels.length*4)
  const orientation=new Float32Array(panels.length*4)
  const radial=new Float32Array(panels.length*2)
  material.uniforms.radial={value:radial}
  material.defines.PANEL_COUNT=panels.length
  material.uniforms.transform={value:transform}
  material.uniforms.orientation={value:orientation}
  const combined=mergeGeometries(panels.map(({geometry},i)=>{
    const index=new Uint8Array(geometry.attributes.position.count).fill(i)
    geometry.setAttribute('panel',new T.BufferAttribute(index,1))
    return geometry
  }))
  const mesh=new T.Mesh(combined,material)
  mesh.frustumCulled=false
  root.add(mesh)
  return (visible:boolean)=>{
    mesh.visible=visible
    if(!visible)return
    for(let i=0;i<panels.length;i++){
      const p=panels[i]
      p.position.toArray(transform,i*4)
      transform[i*4+3]=p.scale.y
      radial[2*i]=p.scale.x;radial[2*i+1]=p.scale.z
      p.quaternion.toArray(orientation,i*4)
    }
  }
}

export async function loadSuit(lite=false){
  const paint=makePaint()
  const root=new T.Group()
  const parts:Parts={}
  const maps=new T.TextureLoader()
  async function atlas(sheet:string){
    const [albedo,surface]=await Promise.all([sheet,sheet+'-surface'].map(async file=>{
      const texture=await maps.loadAsync('./armor/'+file+'.webp')
      texture.flipY=false
      return texture
    }))
    const detail={value:null as T.Texture|null}
    const material=new T.ShaderMaterial({
      vertexShader:paint.material.vertexShader,fragmentShader:paint.material.fragmentShader,
      defines:{ATLAS:1,...(sheet==='mask'?{HELMET:1}:{})},
      uniforms:{...paint.uniforms,albedo:{value:albedo},surface:{value:surface},detail}
    })
    const enhance=async()=>{
      const map=await maps.loadAsync('./armor/'+sheet+'-normal.webp')
      map.flipY=false
      detail.value=map
    }
    return {material,enhance}
  }
  const [{scene},body,mask,kit,shell]=await Promise.all([
    new GLTFLoader().loadAsync('./armor/suit.glb'),atlas('body'),atlas('mask'),geometry('./armor/kit.glb'),geometry('./armor/mark50.glb')
  ])
  for(const child of scene.children){
    if(!(child instanceof T.Mesh))continue
    const name=child.name
    if(shell.has(name))continue
    const g=child.geometry as T.BufferGeometry
    const pos=g.attributes.position, activation=new Float32Array(pos.count)
    for(let i=0;i<pos.count;i++)activation[i]=arrival(name,pos.getX(i),pos.getY(i),pos.getZ(i))
    g.setAttribute('activation',new T.BufferAttribute(activation,1))
    const head=name==='Visor'||name==='Cowl'
    const part=new T.Mesh(g,head?mask.material:body.material)
    part.name=name
    parts[name]=part
  }
  for(const [name,g] of kit)parts[name]=new T.Mesh(g,paint.material)
  const detail={value:null as T.Texture|null}
  const ceramic=new T.ShaderMaterial({
    vertexShader:paint.material.vertexShader,fragmentShader:paint.material.fragmentShader,
    uniforms:{...paint.uniforms,detail},defines:{SHELL:1}
  })
  for(const [name,g] of shell)parts[name]=new T.Mesh(g,ceramic)
  parts.Trigger=new T.Mesh(shell.get('Reactor')!,paint.material)
  const materials=[body.material,mask.material,ceramic,paint.material]
  const plates=batch(root,parts,ceramic)
  const armor=batch(root,parts,body.material)
  const helmet=batch(root,parts,mask.material)
  const sync=(visible:boolean)=>{armor(visible);helmet(visible);plates(visible)}
  if(lite)paint.uniforms.economy.value=1
  const enhance=()=>{
    const relief=maps.loadAsync('./armor/coat-normal.webp').then(map=>{
      map.wrapS=map.wrapT=T.RepeatWrapping
      detail.value=map
    })
    void Promise.all([body.enhance(),mask.enhance(),relief]).then(()=>{
      paint.uniforms.normalMaps.value=1
    }).catch(()=>console.warn('Using vertex normals'))
    paint.loadFinish()
  }
  return {parts,paint,root,materials,enhance,sync}
}
export type Suit=Awaited<ReturnType<typeof loadSuit>>
