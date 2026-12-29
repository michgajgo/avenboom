import {makeDetector} from './vision'

let detector: Awaited<ReturnType<typeof makeDetector>>
self.onmessage=async({data})=>{
  try {
    if(data.base){
      detector=await makeDetector(data.base,true)
      self.postMessage({ready:true})
    }else{
      const result=detector.detect(data.input,data.t)
      // Only the exact frame checked for people may become a background photo.
      result.snapshot=data.input
      self.postMessage({result},{transfer:[data.input]})
    }
  }catch(e){
    self.postMessage({fault:String(e)})
  }finally{
    data.input?.close()
  }
}
