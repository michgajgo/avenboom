import type {Finding,Dot} from './vision'
import {AutoFit} from './wearer.ts'
type Detector=Awaited<ReturnType<typeof import('./vision')['makeDetector']>>

const alpha=(dt:number,hz:number)=>1/(1+1/(2*Math.PI*hz*dt))
export class Euro {
  private value=0
  private raw=0
  private speed=0
  private last=-Infinity
  sample(x:number,t:number,confidence=1){
    const dt=(t-this.last)*.001
    if(dt<=0)return this.value
    this.last=t
    if(dt>.32){this.speed=0;return this.value=this.raw=x}
    const trust=Math.max(0,Math.min(1,(confidence-.14)/.62))
    const delta=(x-this.raw)/dt
    this.speed+=alpha(dt,3)*(trust*Math.max(-4,Math.min(4,delta))-this.speed)
    this.raw=x
    const gain=alpha(dt,1.25+13*Math.abs(this.speed))*trust
    this.value+=gain*(x-this.value)+this.speed*Math.min(.032,dt)*(1-gain)*.57
    return this.value
  }
}

// Keep the mask tied to the unfiltered exposure; smooth only the rig input.
export class Motion {
  private bank:Record<string,Euro[]>={}
  private id=-1
  private fit=new AutoFit()
  filter(f:Finding,aspect:number){
    if(this.id!==f.id){this.bank={};this.id=f.id;this.fit=new AutoFit()}
    if(f.pose.length<33)return f
    const cloud=(key:string,dots:Dot[],weights=dots)=>{
      const filters=this.bank[key]??=[]
      return dots.map((d,i)=>{
        const run=(j:number,x:number)=>(filters[i*3+j]??=new Euro()).sample(x,f.t,weights[i]?.visibility)
        return {x:run(0,d.x),y:run(1,d.y),z:run(2,d.z),visibility:d.visibility}
      })
    }
    const pose=cloud('pose',f.pose),world=cloud('world',f.world,f.pose),face=cloud('face',f.face)
    const hands=f.hands.map((hand,i)=>{
      const dist=(p:Dot)=>Math.hypot((p.x-hand[0].x)*aspect,p.y-hand[0].y)
      const side=f.anatomical[i]??(dist(pose[15])<dist(pose[16])?'L':'R')
      return cloud(side,hand)
    })
    return {...f,pose,world,face,hands,fit:this.fit.update(pose,world,face,aspect)}
  }
}

export class Tracking {
  private worker?:Worker
  private local?:Detector
  private busy=false
  private ready=false
  private lastFrame=-1
  private lastTime=-1
  private base=new URL('./',document.baseURI).href
  private timer=0
  private stopped=false
  private startup=0
  private fallbackStarted=false
  private motion=new Motion()
  private deliver(result:Finding){this.found(this.motion.filter(result,this.video.videoWidth/this.video.videoHeight),result)}

  private video:HTMLVideoElement
  private found:(result:Finding,exposure:Finding)=>void
  private failed:()=>void
  private full:boolean
  constructor(video:HTMLVideoElement,found:(result:Finding,exposure:Finding)=>void,failed:()=>void,full=false){
    this.video=video;this.found=found;this.failed=failed;this.full=full
    if(typeof OffscreenCanvas==='undefined'||typeof createImageBitmap==='undefined'){
      void this.fallback()
      return
    }
    try {
      this.worker=new Worker(new URL('./vision.worker.ts',import.meta.url),{type:'module'})
      this.worker.onmessage=({data})=>{
        if(data.fault){void this.fallback(data.fault);return}
        if(data.ready){clearTimeout(this.startup);this.ready=true;return}
        this.busy=false
        clearTimeout(this.timer)
        this.deliver(data.result)
      }
      this.worker.onerror=e=>{e.preventDefault();void this.fallback(e.message)}
      this.worker.postMessage({base:this.base,full})
      this.startup=window.setTimeout(()=>void this.fallback('Initialization timed out'),35000)
    } catch(e){void this.fallback(e)}
  }

  private async fallback(error?:unknown){
    if(this.stopped||this.fallbackStarted)return
    this.fallbackStarted=true
    if(error)console.warn('Using main-thread vision',error)
    this.stopWorker()
    this.ready=false
    this.busy=false
    try{
      const {makeDetector}=await import('./vision')
      this.local=await makeDetector(this.base,false,this.full)
      if(this.stopped){this.local.close();return}
      this.ready=true
    } catch(e){console.error(e);this.failed()}
  }
  private stopWorker(){
    clearTimeout(this.startup)
    clearTimeout(this.timer)
    this.worker?.terminate()
    this.worker=undefined
  }
  stop(){
    this.stopped=true
    this.local?.close()
    this.stopWorker()
  }
  step(t:number,locked:number){
    const v=this.video
    if(this.stopped||!this.ready||this.busy||v.readyState<2||v.currentTime===this.lastFrame||t-this.lastTime<31)return
    this.lastFrame=v.currentTime
    this.lastTime=t
    if(this.worker){
      this.busy=true
      const worker=this.worker
      this.timer=window.setTimeout(()=>void this.fallback('Vision timed out'),7000)
      createImageBitmap(v).then(input=>{
        if(worker!==this.worker){input.close();return}
        worker.postMessage({input,t,locked},[input])
      }).catch(e=>void this.fallback(e))
    }else if(this.local){
      try{this.deliver(this.local.detect(v,t,locked))}
      catch(e){this.ready=false;console.error(e);this.failed()}
    }
  }
}
