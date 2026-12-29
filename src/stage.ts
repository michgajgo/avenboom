import * as T from 'three'
import {CameraLayer} from './camera-layer'
import {Frame,studio} from './rig'
import {Effects} from './effects'
import {loadSuit,clamp,smooth,vec,type Suit,type Part} from './suit'

function assemble(p:Part,age:number){
  const name=p.name
  const side=name.endsWith('R')||name.startsWith('FingerR')?1:-1
  const arrive=(start:number,duration=.58)=>1-smooth(age,start,start+duration)
  let d=0
  if(name==='Reactor'){
    d=arrive(.02,.49)
    p.rotateZ(d*2.095)
    p.scale.multiplyScalar(1-d)
    p.position.z+=.164*d
  }else if(name==='Chest'||name==='Spine'||name==='Neck'||name==='Pelvis'){
    const delay=({Chest:.48,Spine:.66,Neck:1.54,Pelvis:.84})[name]
    d=arrive(delay,.51)
    p.scale.multiplyScalar(1-d)
  }else if(name.startsWith('Pectoral')){
    d=arrive(.55)
    p.position.add(vec(side*1.94*d,-d*.44,d*.64))
    p.rotateY(side*d*1.1)
  }else if(name.startsWith('Abs')){
    d=arrive(.72+.092*Number(name.slice(-1)),.46)
    p.position.add(vec(0,-d*.92,d*.86))
    p.rotateX(-.84*d)
    p.scale.multiplyScalar(1-d)
  }else if(name==='Visor'){
    d=arrive(2.24,.64)
    const hinge=vec(0,.214,.042).multiply(p.scale)
    const rel=hinge.clone().applyQuaternion(p.quaternion)
    p.rotateX(-d*1.59)
    p.position.add(rel.sub(hinge.applyQuaternion(p.quaternion)))
    p.position.y+=arrive(2.24,.345)*.47
    p.position.z+=.055*Math.sin(Math.PI*d)
  }else if(name==='Cowl'){
    d=arrive(1.78,.61)
    p.position.y+=1.73*d
    p.rotateX(-d*.68)
    p.scale.multiplyScalar(1-.31*d)
  }else if(name.startsWith('Shoulder')){
    d=arrive(.63,.85)
    p.position.add(vec(side*1.86*d,.85*d,.33*d))
    p.rotateZ(side*d*1.36)
  }else if(/^(Thigh|Shin|Knee|Boot)/.test(name)){
    const delay=name.startsWith('Thigh')?.86:name.startsWith('Boot')?1.17:1.03
    d=arrive(delay)
    p.position.add(vec(side*.77*d,-1.48*d,.49*d))
    p.rotateZ(side*d*.68)
  }else {
    const delay=name.startsWith('Upper')?.86:name.startsWith('Elbow')?1.03:name.startsWith('Fore')?1.13:1.29
    d=arrive(delay,.55)
    p.position.add(vec(side*1.54*d,-d*.27,-d*.35))
    p.rotateZ(side*.43*d)
  }
  p.visible=d<.999
  if(p.visible&&d>.82)p.scale.multiplyScalar(smooth(1-d,0,.18))
}

export class Stage {
  private camera=new T.OrthographicCamera(-1,1,1,-1,.01,80)
  private scene=new T.Scene()
  private renderer:T.WebGLRenderer
  private effects:Effects
  private frame?:Frame
  private seen=0
  private missing=false
  private stamp=0
  private started=0
  private pointer?:T.Vector2
  private size=vec()
  layer=new CameraLayer()
  private lastDraw=0
  private quality=1
  private cost=0
  private samples=0
  private constructor(canvas:HTMLCanvasElement,private suit:Suit){
    this.renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'high-performance'})
    const gl=this.renderer.getContext()
    const ext=gl.getExtension('WEBGL_debug_renderer_info')
    if(ext&&/swiftshader|llvmpipe|software/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))){
      this.quality=.75
      for(const obj of Object.values(this.suit.parts))obj.material.defines.FAST=1
    }
    this.camera.position.z=10
    this.scene.add(this.layer.mesh,suit.root)
    this.effects=new Effects(suit)
  }
  static async create(canvas:HTMLCanvasElement){
    return new Stage(canvas,await loadSuit())
  }
  hit(x:number,y:number){
    this.pointer=new T.Vector2(x/innerWidth,y/innerHeight)
  }
  release(){this.pointer=undefined}
  reset(){
    this.frame=undefined
    this.effects.reset()
    this.release()
    this.layer.release()
    this.renderer.clear()
  }
  receive(f:Frame|null,t:number,now=performance.now()){
    if(!f){this.missing=true;return}
    if(!this.frame||now-this.seen>(this.missing?1250:7000)){
      this.frame=f
      this.started=now
      this.effects.reset()
    } else this.frame.follow(f,t-this.stamp)
    this.missing=false
    this.stamp=t
    this.seen=now
  }
  private resize(){
    const w=innerWidth,h=innerHeight
    const dpr=Math.min(devicePixelRatio,2,Math.sqrt(1610000/(w*h)))*this.quality
    if(this.size.x===w&&this.size.y===h&&this.size.z===dpr)return
    this.size.set(w,h,dpr)
    this.renderer.setSize(Math.round(w*dpr),Math.round(h*dpr),false)
  }
  private fit(f:Frame,video:HTMLVideoElement|null){
    const w=innerWidth,h=innerHeight
    const aspect=video?video.videoWidth/video.videoHeight:1
    // Reproduce CSS object-fit:cover, including any part cropped off each side.
    const pixels=Math.max(w/aspect,h)
    const height=video?h/(pixels*f.unit):Math.max(2.68,1.77*h/w)
    const width=height*w/h
    const cx=-f.center.x/f.unit,cy=video?-f.center.y/f.unit:.945-height*.5
    this.camera.left=cx-width*.5;this.camera.right=cx+width*.5
    this.camera.bottom=cy-height*.5;this.camera.top=cy+height*.5
    this.camera.updateProjectionMatrix()
    return {width,height}
  }
  draw(t:number,video:HTMLVideoElement|null){
    if(t-this.lastDraw<14)return
    if(this.lastDraw&&t-this.lastDraw<200){
      this.cost+=t-this.lastDraw
      this.samples++
    }
    if(this.samples>=45){
      const delay=this.cost/this.samples
      if(delay>37)this.quality=Math.max(.65,this.quality-.12)
      if(delay<21)this.quality=Math.min(1,this.quality+.045)
      this.samples=this.cost=0
    }
    this.lastDraw=t
    this.resize()
    const f=video?this.frame:studio(t/1000,.21+.125*Math.sin(t*.00045))
    // Drop stale tracking. After a longer absence the suit can assemble again.
    if(!f||video&&(!video.videoWidth||t-this.seen>(this.missing?240:7000))){
      this.renderer.clear()
      this.effects.reset()
      return
    }
    const {width,height}=this.fit(f,video)
    const age=video?(t-this.started)/1000:5
    this.layer.set(!!video,video?(innerWidth/innerHeight)/(video.videoWidth/video.videoHeight):1,smooth(age,2.79,3.12))
    for(const [name,bone] of Object.entries(f.bones)){
      const p=this.suit.parts[name]
      p.position.copy(bone.pos)
      p.quaternion.copy(bone.q)
      p.scale.copy(bone.scale)
      p.visible=true
      if(age<3)assemble(p,age)
    }
    if(age<2.89&&age>1.45){
      this.suit.parts.Neck.scale.y*=.41+.59*smooth(age,2.67,2.89)
    }
    const paint=this.suit.paint
    paint.probe(video,t)
    paint.uniforms.power.value=.35+.65*smooth(age,.22,.46)
    paint.uniforms.open.value=age<2.815?1:0
    const touch=this.pointer?vec(this.camera.left+width*this.pointer.x,this.camera.top-height*this.pointer.y):null
    this.effects.render(f,t,age,touch,Math.hypot(height,width)*1.38)
    this.renderer.render(this.scene,this.camera)
  }
}
