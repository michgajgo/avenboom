// Synthesised servo and lock sounds. Browsers stay silent until the screen has been touched once.
const locks=[.06,1.9,3.4,4.68,5.58,6.65,7.75]

export class Sound{
  private context?:AudioContext
  private last=-1
  unlock(){
    if(typeof AudioContext==='undefined')return
    try{
      this.context??=new AudioContext()
      void this.context.resume().catch(()=>{})
    }catch{ /* Audio is optional. Touch input must still work. */ }
  }
  at(age:number){
    const before=this.last
    this.last=age
    if(age<0||this.context?.state!=='running')return
    for(const cue of locks){
      if(before<cue===age<cue)continue
      this.tone('sawtooth',age>before?170:420,age>before?440:150,.22,.05)
      this.tone('square',120,48,.14,.11,.2)
    }
  }
  private tone(type:OscillatorType,from:number,to:number,length:number,volume:number,delay=0){
    const c=this.context!,start=c.currentTime+delay
    const osc=c.createOscillator(),gain=c.createGain()
    osc.type=type
    osc.frequency.setValueAtTime(from,start)
    osc.frequency.exponentialRampToValueAtTime(to,start+length)
    gain.gain.setValueAtTime(volume,start)
    gain.gain.exponentialRampToValueAtTime(.001,start+length)
    osc.connect(gain).connect(c.destination)
    osc.start(start);osc.stop(start+length)
  }
}
