import * as T from 'three'
import {CameraLayer} from './camera-layer'
import {Frame,studio} from './rig'
import {Effects} from './effects'
import {loadSuit,smooth,vec,type Suit} from './suit'

import {assemble} from './assembly'
import {Sequence,SEALED} from './sequence'
import {Aperture} from './aperture'
import {Liner} from './liner'
import {Gantry} from './gantry'
import {Sound} from './sound'

export class Stage {
  private camera=new T.OrthographicCamera(-1,1,1,-1,.01,80)
  private scene=new T.Scene()
  private renderer:T.WebGLRenderer
  private effects:Effects
  private frame?:Frame
  private target?:Frame
  private liner:Liner
  private gantry:Gantry
  private sound=new Sound()
  private seen=0
  private missing=false
  private software=false
  private aperture:Aperture
  private sequence=new Sequence()
  private pressed=false
  private beacon?:T.Vector3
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
      this.software=true
      this.quality=.82
      for(const obj of Object.values(this.suit.parts))obj.material.defines.FAST=1
    }
    this.camera.position.z=10
    this.scene.add(this.layer.mesh,suit.root)
    this.liner=new Liner(suit.root)
    this.gantry=new Gantry(this.scene,this.renderer)
    this.effects=new Effects(suit)
    this.aperture=new Aperture(suit.parts.Reactor)
  }
  static async create(canvas:HTMLCanvasElement){
    return new Stage(canvas,await loadSuit())
  }
  hit(x:number,y:number,time=performance.now()){
    this.sound.unlock()
    if(this.pressed)return
    const hub=this.beacon
    if(hub&&Math.hypot(hub.x-x,hub.y-y)<=hub.z){
      this.pressed=true
      this.sequence.tap(time)
      return
    }
    this.pointer=new T.Vector2(x/innerWidth,y/innerHeight)
  }
  move(x:number,y:number){
    this.pointer?.set(x/innerWidth,y/innerHeight)
  }
  get worn(){return this.sequence.at(performance.now())>=0}
  release(){this.pointer=undefined;this.pressed=false}
  reset(){
    this.frame=undefined
    this.target=undefined
    this.beacon=undefined
    this.sequence=new Sequence()
    this.effects.reset()
    this.release()
    this.layer.release()
    this.renderer.clear()
  }
  receive(f:Frame|null,t:number,now=performance.now()){
    if(!f){this.missing=true;return}
    if(!this.frame||(this.sequence.at(now)<0&&now-this.seen>(this.missing?2600:7000))){
      this.frame=f.copy()
      this.sequence=new Sequence()
      this.effects.reset()
    }
    this.target=f
    this.sequence.contact(f.pressing,t,f.pressDepth)
    this.missing=false
    this.seen=now
  }
  private resize(){
    const w=innerWidth,h=innerHeight
    const dpr=Math.min(devicePixelRatio,2,Math.sqrt((this.software?525000:1420000)/(w*h)))*this.quality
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
    const dt=t-this.lastDraw
    if(dt<13)return
    if(this.lastDraw&&t-this.lastDraw<3000){
      this.cost+=t-this.lastDraw
      this.samples++
    }
    if(this.samples>=14||this.cost>850){
      const delay=this.cost/this.samples
      if(delay>35)this.quality=Math.max(.63,this.quality-.12)
      if(delay<20)this.quality=Math.min(1,this.quality+.045)
      this.suit.paint.uniforms.economy.value=delay>38&&this.quality<.81?1:0
      this.samples=this.cost=0
    }
    this.lastDraw=t
    this.resize()
    if(video)this.layer.accumulate(this.renderer)
    if(video&&this.target&&this.frame)this.frame.follow(this.target,dt)
    const f=video?this.frame:studio(t/1000,.21+.125*Math.sin(t*.00045))
    // Drop stale tracking. After a longer absence the suit can assemble again.
    if(!f||video&&(!video.videoWidth||(this.sequence.at(t)<0&&t-this.seen>(this.missing?620:7000)))){
      this.renderer.clear()
      this.effects.reset()
      this.sound.at(-1)
      return
    }
    const {width,height}=this.fit(f,video)
    const age=video?this.sequence.at(t):SEALED
    const view={width,height,left:this.camera.left,right:this.camera.right,top:this.camera.top,bottom:this.camera.bottom}
    this.layer.set(!!video,video?(innerWidth/innerHeight)/(video.videoWidth/video.videoHeight):1,smooth(age,9.65,10.21),smooth(age,13.15,13.53),
      (this.camera.top-f.bones.Cowl.pos.y+.26*f.bones.Cowl.scale.y)/height)
    for(const [name,bone] of Object.entries(f.bones)){
      const p=this.suit.parts[name]
      p.position.copy(bone.pos)
      p.quaternion.copy(bone.q)
      p.scale.copy(bone.scale)
      p.visible=true
      if(name==='Visor'||name==='Cowl')p.scale.multiplyScalar(1.115)
      if(/^(Upper|Fore|Thigh|Shin|Shoulder|Elbow|Knee)/.test(name)){
        p.scale.x*=1.09
        p.scale.z*=1.09
      }
      assemble(p,age,f)
    }
    this.suit.syncHands()
    this.liner.draw(this.suit.parts,age)
    this.gantry.draw(f.bones.Chest,video?age:-1,t)
    this.sound.at(video?age:-1)
    this.aperture.spin(age)
    const reactor=this.suit.parts.Reactor
    const core=vec(0,0,.075*reactor.scale.z).applyQuaternion(reactor.quaternion).add(reactor.position)
    reactor.scale.multiplyScalar(1+.092*this.sequence.flash(t))
    this.beacon=video?vec((core.x-view.left)*innerWidth/width,(view.top-core.y)*innerHeight/height,
      Math.max(56,.319*innerHeight/height)):undefined
    const paint=this.suit.paint
    paint.probe(video,t)
    paint.uniforms.deployment.value=age
    paint.uniforms.power.value=(age<0?.83+.08*Math.sin(t*.004):.73+.27*smooth(age,.18,.54))+.72*this.sequence.flash(t)
    paint.uniforms.open.value=age>9&&age<13.48?1:0
    const touch=this.pointer&&!this.pressed?vec(this.camera.left+width*this.pointer.x,this.camera.top-height*this.pointer.y):null
    this.effects.render(f,t,age,touch,Math.hypot(height,width)*1.38)
    this.renderer.render(this.scene,this.camera)
  }
}
