import {makeDetector} from './vision'

let detector:Awaited<ReturnType<typeof makeDetector>>
self.onmessage=async({data})=>{
  try{
    if(data.base){
      detector=await makeDetector(data.base,true,data.full)
      self.postMessage({ready:true})
    }else{
      const result=detector.detect(data.input,data.t,data.locked)
      const transfer:Transferable[]=[]
      if(result.snapshot)transfer.push(data.input)
      if(result.layer)transfer.push(result.layer.clean.buffer,result.layer.control.buffer)
      self.postMessage({result},{transfer})
    }
  }catch(e){
    self.postMessage({fault:String(e)})
  }finally{
    data.input?.close()
  }
}
