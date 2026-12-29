import type {Finding} from './vision'
type Detector=Awaited<ReturnType<typeof import('./vision')['makeDetector']>>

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

  constructor(private video: HTMLVideoElement,private found:(result:Finding)=>void,private failed:()=>void){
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
        try{this.found(data.result)}finally{data.result.snapshot?.close()}
      }
      this.worker.onerror=e=>{e.preventDefault();void this.fallback(e.message)}
      // Software GL cannot keep up with the GPU segmentation network.
      const probe=document.createElement('canvas').getContext('webgl2')
      const ext=probe?.getExtension('WEBGL_debug_renderer_info')
      const software=ext&&/swiftshader|llvmpipe|software/i.test(probe!.getParameter(ext.UNMASKED_RENDERER_WEBGL))
      probe?.getExtension('WEBGL_lose_context')?.loseContext()
      this.worker.postMessage({base:this.base,useMask:!!probe&&!software})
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
      this.local=await makeDetector(this.base,false,false)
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
  step(t:number){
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
        worker.postMessage({input,t},[input])
      }).catch(e=>void this.fallback(e))
    }else if(this.local){
      try{this.found(this.local.detect(v,t))}
      catch(e){this.ready=false;console.error(e);this.failed()}
    }
  }
}
