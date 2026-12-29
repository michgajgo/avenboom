// Emit mono PCM in batches. Outputs remain silent to prevent mic feedback.
class MaskAudio extends AudioWorkletProcessor {
  constructor(){
    super()
    this.block=new Float32Array(Math.round(sampleRate*.08))
    this.used=0
  }
  process(inputs){
    const samples=inputs[0]?.[0]
    if(samples)for(const value of samples){
      this.block[this.used++]=value
      if(this.used===this.block.length){
        this.port.postMessage(this.block,[this.block.buffer])
        this.block=new Float32Array(Math.round(sampleRate*.08))
        this.used=0
      }
    }
    return true
  }
}
registerProcessor('mask-audio',MaskAudio)
