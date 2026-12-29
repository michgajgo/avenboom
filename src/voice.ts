import type {Model,KaldiRecognizer} from 'vosk-browser'

const grammar=['open mask','close mask','open the mask','close the mask','[unk]']
export function maskCommand(text:string){
  const command=text.trim().toLowerCase().replace(/\s+/g,' ')
  if(command==='open mask'||command==='open the mask')return true
  if(command==='close mask'||command==='close the mask')return false
  return undefined
}

type State='off'|'loading'|'ready'
export class MaskVoice {
  private stream?:MediaStream
  private context?:AudioContext
  private model?:Model
  private node?:AudioWorkletNode
  private source?:MediaStreamAudioSourceNode
  private recognizer?:KaldiRecognizer
  private timeout=0
  private state:State='off'
  private change:(state:State,message:string)=>void
  private apply:(open:boolean)=>void
  constructor(change:MaskVoice['change'],apply:MaskVoice['apply']){
    this.change=change
    this.apply=apply
  }
  stop(message=''){
    clearTimeout(this.timeout)
    this.state='off'
    this.disconnect()
    this.node?.disconnect()
    if(this.node)this.node.port.close()
    this.stream?.getTracks().forEach(t=>t.stop())
    this.model?.terminate()
    void this.context?.close().catch(()=>{})
    this.stream=this.context=this.model=this.node=this.source=undefined
    this.change('off',message)
  }
  private disconnect(){
    if(this.stream)for(const track of this.stream.getAudioTracks())track.enabled=false
    this.source?.disconnect()
    this.recognizer?.remove()
    this.recognizer=undefined
  }
  async toggle(){
    if(this.state!=='off'){this.stop();return}
    if(!navigator.mediaDevices?.getUserMedia||!window.AudioContext||!window.AudioWorkletNode){
      this.stop('이 브라우저에서는 바이저 버튼을 사용해 주세요')
      return
    }
    this.state='loading'
    this.change('loading','음성 명령을 사용하려면 마이크를 허용하세요')
    let ctx:AudioContext|undefined
    try{
      ctx=this.context=new AudioContext({sampleRate:16000})
      void ctx.resume().catch(()=>{if(this.context===ctx)this.stop('마이크를 다시 켜 주세요')})
      const stream=await navigator.mediaDevices.getUserMedia({
        audio:{channelCount:1,echoCancellation:true,noiseSuppression:true},video:false
      })
      if(ctx!==this.context){stream.getTracks().forEach(t=>t.stop());return}
      this.stream=stream
      const mic=stream.getAudioTracks()[0]
      mic.enabled=false
      mic.onended=()=>{if(this.stream===stream)this.stop('마이크 연결이 끊겼어요')}
      this.change('loading','기기에서 음성 인식 준비 중 · 첫 사용 시 약 40 MB')
      this.timeout=window.setTimeout(()=>this.stop('음성 모델을 불러오지 못했어요. 다시 켜 주세요'),120000)
      const [{Model}]=await Promise.all([
        import('vosk-browser'),ctx.audioWorklet.addModule(new URL('./voice-processor.js',document.baseURI))
      ])
      if(this.context!==ctx)return
      const model=this.model=new Model(new URL('./models/voice-en.tar.gz',document.baseURI).href,-1)
      const fail=()=>{if(this.model===model)this.stop('음성 인식을 시작하지 못했어요. 다시 켜 주세요')}
      model.on('error',fail)
      model.on('load',msg=>{
        if(this.model!==model)return
        if(msg.event!=='load'||!msg.result){fail();return}
        clearTimeout(this.timeout)
        this.state='ready'
        this.change('ready','착용 후 “open mask” 또는 “close mask”라고 말하세요')
      })
      this.source=ctx.createMediaStreamSource(stream)
      this.node=new AudioWorkletNode(ctx,'mask-audio',{channelCount:1,channelCountMode:'explicit'})
      this.node.connect(ctx.destination)
    }catch(error){
      if(this.context!==ctx)return
      this.stop(error instanceof DOMException&&error.name==='NotAllowedError'
        ?'마이크 권한을 허용한 후 다시 켜 주세요':'마이크를 시작하지 못했어요. 바이저 버튼을 사용해 주세요')
    }
  }
  // Reset the decoder between wear cycles. Never replay a delayed voice
  // command from an earlier visor or process the camera's pre-suit audio.
  listen(sealed:boolean){
    if(this.state!=='ready'||sealed===!!this.recognizer)return
    if(!sealed){this.disconnect();return}
    try{
      const rate=this.context!.sampleRate
      const recognizer=this.recognizer=new this.model!.KaldiRecognizer(rate,JSON.stringify(grammar))
      recognizer.setWords(true)
      recognizer.on('error',()=>{if(this.recognizer===recognizer)this.stop('음성 인식이 중단됐어요')})
      recognizer.on('result',msg=>{
        if(this.recognizer!==recognizer||msg.event!=='result')return
        const open=maskCommand(msg.result.text)
        const words=msg.result.result
        if(open!==undefined&&words?.length>=2&&words.every(word=>word.conf>=.62))this.apply(open)
      })
      this.node!.port.onmessage=({data})=>{
        if(this.recognizer===recognizer)recognizer.acceptWaveformFloat(data,rate)
      }
      this.stream!.getAudioTracks()[0].enabled=true
      this.source!.connect(this.node!)
    }catch{this.stop('음성 인식을 시작할 수 없어요')}
  }
}
