import * as T from 'three'
import {Frame,studio} from './rig'
import {Composite} from './composite'
import type {Finding} from './vision'
import {Effects} from './effects'
import {loadSuit,sides,smooth,vec,type Suit} from './suit'
import {Trigger,type Mode} from './gesture'

import {Sequence,SEALED,VISOR} from './sequence'
import {automatic,Guard,presets,type Quality} from './quality'
import {Liner} from './liner'
import {Sound} from './sound'

export class Stage {
  private camera=new T.OrthographicCamera(-1,1,1,-1,.01,80)
  private scene=new T.Scene()
  private effects:Effects
  private frame?:Frame
  private target?:Frame
  private liner:Liner
  private sound=new Sound()
  private seen=0
  private missing=false
  private hands=[new Trigger(),new Trigger()]
  private handSeen=-Infinity
  private sequence=new Sequence()
  private press?:T.Vector3
  private enhanced=false
  private permitHD=false
  private beacon?:T.Vector3
  private pointer?:T.Vector2
  private size=vec()
  private subject=0
  private composite=new Composite(this.scene)
  private lastProbe=-Infinity
  private lastDraw=0
  private guard:Guard
  private auto:Quality
  private previous=-1
  private pulse=-Infinity
  private lid=0
  private reduce=matchMedia('(prefers-reduced-motion: reduce)').matches
  visor=false
  get sealed(){return this.sequence.at(performance.now())===SEALED}
  get calibrated(){return this.composite.calibrated}
  get hasWearer(){return this.subject!==0}
  get following(){return !!this.target&&!this.missing&&performance.now()-this.seen<1000}
  get quality(){return this.guard.current}
  choose(q:'Auto'|Quality){this.guard.reset(q==='Auto'?this.auto:q)}
  private fence:WebGLSync|null=null
  private constructor(private renderer:T.WebGLRenderer,private suit:Suit,private software:boolean,low:boolean){
    const gl=renderer.getContext()
    const ext=gl.getExtension('WEBGL_debug_renderer_info')
    const hardware=navigator.userAgent+' '+(ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'')
    this.auto=automatic(/Android/i.test(navigator.userAgent),(navigator as Navigator & {deviceMemory?:number}).deviceMemory??6,gl.getParameter(gl.MAX_TEXTURE_SIZE),software,hardware)
    this.guard=new Guard(this.auto)
    if(software){
      for(const material of suit.materials)material.defines.FAST=1
    }
    this.permitHD=!low&&gl.getParameter(gl.MAX_TEXTURE_SIZE)>=4096
    if(low)this.suit.paint.uniforms.economy.value=1
    this.camera.position.z=10
    this.scene.add(suit.root)
    suit.root.add(suit.parts.Trigger)
    this.liner=new Liner(suit.root)
    this.effects=new Effects(suit)
  }
  static async create(canvas:HTMLCanvasElement){
    const memory=(navigator as Navigator & {deviceMemory?:number}).deviceMemory??6
    const renderer=new T.WebGLRenderer({canvas,antialias:memory>=8||memory>=4&&navigator.hardwareConcurrency>4,
      alpha:true,powerPreference:'high-performance'})
    const gl=renderer.getContext()
    const ext=gl.getExtension('WEBGL_debug_renderer_info')
    const cpu=!!ext&&/swiftshader|llvmpipe|software/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
    const low=cpu||memory<4
    return new Stage(renderer,await loadSuit(low),cpu,low)
  }
  private onCore(x:number,y:number){
    const hub=this.beacon
    return !!hub&&this.following&&this.calibrated&&Math.hypot(hub.x-x,hub.y-y)<=hub.z
  }
  hit(x:number,y:number,time=performance.now()){
    this.sound.unlock()
    if(this.press)return
    if(this.onCore(x,y)){
      this.press=vec(x,y,time)
      return
    }
    this.sequence.cancelScreen()
    this.pointer=new T.Vector2(x/innerWidth,y/innerHeight)
  }
  move(x:number,y:number){
    if(this.press&&Math.hypot(x-this.press.x,y-this.press.y)>18)this.cancel()
    this.pointer?.set(x/innerWidth,y/innerHeight)
  }
  finish(x:number,y:number,time:number){
    const p=this.press
    if(p){
      if(time>=p.z&&time-p.z<430&&Math.hypot(x-p.x,y-p.y)<=18&&this.onCore(x,y))this.sequence.tap(time)
      else this.sequence.cancelScreen()
    }
    this.release()
  }
  cancel(){this.sequence.clearTouches();this.resetHands();this.release()}
  private resetHands(){this.hands.forEach(hand=>hand.reset());this.handSeen=-Infinity}
  get worn(){return this.sequence.at(performance.now())>=0}
  get locked(){return this.worn?this.subject:0}
  endWear(){
    this.visor=false;this.lid=0;this.previous=-1;this.pulse=-Infinity
    this.sequence=new Sequence()
    this.sound.at(-1)
    this.effects.reset()
    this.resetHands()
    this.release()
  }
  release(){this.pointer=undefined;this.press=undefined}
  reset(){
    this.frame=undefined
    this.target=undefined
    this.beacon=undefined
    this.subject=0
    this.lastProbe=-Infinity
    this.composite.clear()
    this.missing=false
    this.suit.paint.probe(null)
    this.endWear()
    this.renderer.clear()
  }
  receive(f:Frame|null,t:number,now=performance.now(),data?:Finding,aspect=1){
    if(data?.empty&&data.snapshot&&!this.worn){
      this.cancel();this.composite.capture(data.snapshot,aspect);this.missing=true;return
    }
    if(!f||data&&this.subject&&this.subject!==data.id){
      if(data?.snapshot&&'close' in data.snapshot)data.snapshot.close()
      this.cancel()
      this.missing=true
      return
    }
    if(data?.layer&&data.snapshot){
      this.composite.accept(data.snapshot,data.layer,aspect,data.face,data.pose)
      if(now-this.lastProbe>470){
        this.suit.paint.probe(data.layer)
        this.lastProbe=now
      }
      if(!this.subject){this.frame=undefined;this.subject=data.id}
    }
    if(!this.frame||(this.sequence.at(now)<0&&now-this.seen>(this.missing?2600:7000))){
      this.release()
      this.frame=f.copy()
      this.sequence=new Sequence()
      this.effects.reset()
    }
    if((this.permitHD||this.quality==='Ultra')&&!this.enhanced&&this.quality!=='Saver'){
      this.enhanced=true
      this.suit.enhance()
    }
    this.target=f
    if(this.calibrated){
      if(now-this.seen>=1000)this.cancel()
      this.sequence.contact('L',f.contacts.L,t)
      this.sequence.contact('R',f.contacts.R,t)
    }
    if(this.sequence.at(now)!==SEALED||f.pressing)this.resetHands()
    else{
      const fresh=data?.handsFresh!==false&&t>this.handSeen
      if(fresh)this.handSeen=t
      for(const [i,side] of sides.entries()){
        if(!f.gestureReady[side])this.hands[i].reset()
        else if(fresh)this.hands[i].update(f.mode[side],t)
      }
    }
    this.missing=false
    this.seen=now
  }
  invalidate(){
    this.size.set(0,0,0)
    this.resize()
  }
  private resize(){
    const w=innerWidth,h=innerHeight
    const tier=presets[this.quality]
    const dpr=Math.min(devicePixelRatio,tier.dpr,Math.sqrt((this.software?400000:tier.pixels)/(w*h)))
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
    // Bound outstanding draws to a single frame. Never block pointer events
    // or queue old poses behind a slow software rasterizer.
    const gl=this.renderer.getContext() as WebGL2RenderingContext
    if(this.fence){
      if(gl.clientWaitSync(this.fence,0,0)===gl.TIMEOUT_EXPIRED)return
      gl.deleteSync(this.fence)
      this.fence=null
    }
    if(video&&this.frame&&this.lastDraw)this.guard.sample(dt)
    this.suit.paint.uniforms.economy.value=Number(this.quality==='Saver'||this.software)
    this.lastDraw=t
    this.resize()
    const following=!video||!this.missing&&t-this.seen<1000
    if(video&&following&&this.target&&this.frame)this.frame.follow(this.target,dt)
    const f=video?this.frame:studio(t/1000,.21+.125*Math.sin(t*.00045))
    const age=video?this.sequence.at(t):SEALED
    // During a dropout hold the last suit over the plate until deliberate exit.
    if(!f||video&&(!video.videoWidth||age<0&&t-this.seen>(this.missing?740:4200))){
      this.beacon=undefined
      this.renderer.clear()
      this.effects.reset()
      this.sound.at(-1)
      return
    }
    const {width,height}=this.fit(f,video)
    if(age<SEALED)this.visor=false
    const wasOpen=this.lid
    this.lid=age<SEALED?1-smooth(age,VISOR,SEALED):Math.min(1,Math.max(0,this.lid+(this.visor?1:-1)*dt/350))
    if(video&&age===SEALED&&(this.previous<SEALED||wasOpen>0&&this.lid===0)){
      this.pulse=t;this.sound.lock()
    }
    this.previous=age
    const flash=1-smooth(t-this.pulse,0,180)
    if(!this.reduce&&flash>0){
      this.camera.left+=.009*flash*Math.sin(t*.17);this.camera.right+=.009*flash*Math.sin(t*.17)
      this.camera.top+=.006*flash*Math.sin(t*.24);this.camera.bottom+=.006*flash*Math.sin(t*.24)
      this.camera.updateProjectionMatrix()
    }
    const facing=vec(0,0,1).applyQuaternion(f.bones.Cowl.q).z
    this.composite.show(video?age:-1,!following||facing<.18?0:this.lid*smooth(age,2.75,3.13),f,!following)
    for(const [name,bone] of Object.entries(f.bones)){
      const p=this.suit.parts[name]
      p.visible=age>=0
      p.position.copy(bone.pos)
      p.quaternion.copy(bone.q)
      p.scale.copy(bone.scale)
    }
    if(age>=0&&(age<SEALED||this.lid>0)){
      // The faceplate settles onto its brow hinge, independently of head
      // yaw. Both pieces still use the same neck and helmet transforms.
      const visor=this.suit.parts.Visor
      const hinge=vec(0,.206,.149)
      const pivot=hinge.clone().applyQuaternion(visor.quaternion).add(visor.position)
      visor.rotateX(-1.29*this.lid)
      visor.position.copy(pivot).sub(hinge.applyQuaternion(visor.quaternion))
      for(const side of ['L','R']){
        const shell=this.suit.parts['Shoulder'+side]
        const lift=1-smooth(age,.5,.79)
        const sign=side==='L'?-1:1
        shell.position.add(vec(-sign*.064,.049,-.015).applyQuaternion(shell.quaternion).multiplyScalar(lift))
        shell.rotateZ(sign*.21*lift)
      }
    }
    this.liner.draw(this.suit.parts,age)
    this.sound.at(video?age:-1)
    const {Trigger:disc,Reactor:reactor}=this.suit.parts
    disc.visible=age<.72
    disc.quaternion.copy(reactor.quaternion)
    disc.position.copy(reactor.position)
    disc.scale.setScalar((.86+.06*this.sequence.flash(t))*(1-smooth(age,.41,.72)))
    if(age>=0&&age<.46){
      reactor.scale.multiplyScalar(.01+.99*smooth(age,.16,.44))
    }
    const active=age<0?disc:reactor
    const core=vec(0,0,.071*active.scale.z).applyQuaternion(active.quaternion).add(active.position)

    const coreFacing=vec(0,0,1).applyQuaternion(active.quaternion).z
    this.beacon=video&&following&&coreFacing>.18?vec((core.x-this.camera.left)*innerWidth/width,(this.camera.top-core.y)*innerHeight/height,
      Math.max(22,.15*active.scale.x*innerHeight/height)):undefined
    this.suit.sync(age>=0)
    const paint=this.suit.paint
    paint.uniforms.deployment.value=age
    paint.uniforms.eyePower.value=(1-this.lid)*smooth(age,4.05,SEALED)
    paint.uniforms.power.value=(age<0?.83+.08*Math.sin(t*.004):.73+.27*smooth(age,.18,.54))+.72*this.sequence.flash(t)
    const usable=following&&!this.target?.pressing
    const touch=usable&&this.pointer&&!this.press?vec(this.camera.left+width*this.pointer.x,this.camera.top-height*this.pointer.y):null
    const modes:readonly Mode[]=usable&&t-this.handSeen<650?this.hands.map(hand=>hand.active):['off','off']
    this.effects.render(modes,t,age,touch,Math.hypot(height,width)*1.38,this.reduce?0:presets[this.quality].particles,this.lid,flash)
    this.renderer.render(this.scene,this.camera)
    if(video instanceof HTMLVideoElement&&this.suit.paint.uniforms.economy.value){
      this.fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0)
      gl.flush()
    }
  }
}
