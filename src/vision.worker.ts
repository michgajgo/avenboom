import {makeDetector} from './vision'

let detector: Awaited<ReturnType<typeof makeDetector>>
self.onmessage=async({data})=>{
  try {
    if(data.base){
      detector=await makeDetector(data.base,true,data.useMask)
      self.postMessage({ready:true})
    }else{
      const result=detector.detect(data.input,data.t)
      const transfer=[data.input]
      if(result.matte)transfer.push(result.matte.pixels.buffer)
      self.postMessage({result,input:data.input},{transfer})
    }
  }catch(e){
    self.postMessage({fault:String(e)})
  }finally{
    data.input?.close()
  }
}
