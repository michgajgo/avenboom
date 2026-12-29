import {makeDetector} from './vision'

let detector: Awaited<ReturnType<typeof makeDetector>>
self.onmessage=async({data})=>{
  try {
    if(data.base){
      detector=await makeDetector(data.base,true,data.useMask)
      self.postMessage({ready:true})
    }else{
      const result=detector.detect(data.input,data.t)
      const transfer:Transferable[]=[]
      if(result.matte)transfer.push(result.matte.pixels.buffer)
      // Send back the exact camera frame associated with this silhouette.
      result.snapshot=data.input
      transfer.push(data.input)
      self.postMessage({result},{transfer})
    }
  }catch(e){
    self.postMessage({fault:String(e)})
  }finally{
    data.input?.close()
  }
}
