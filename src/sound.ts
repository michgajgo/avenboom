// Synthesised servo and lock sounds. Browsers stay silent until the screen has been touched once.
const locks=[.35,1.02,1.75,2.07,2.95,3.84]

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
    if(before<0&&age<.5){
      for(const delay of [0,.095])this.tone('sine',142,37,.38,.38,delay)
      const c=this.context,buf=c.createBuffer(1,c.sampleRate*3.8,c.sampleRate),samples=buf.getChannelData(0)
      for(let i=0;i<samples.length;i++)samples[i]=(Math.random()*2-1)*Math.sin(i/samples.length*Math.PI)*.19
      const jet=c.createBufferSource(),band=c.createBiquadFilter()
      jet.buffer=buf;band.type='bandpass';band.Q.value=2.9
      band.frequency.setValueAtTime(260,c.currentTime)
      band.frequency.exponentialRampToValueAtTime(4700,c.currentTime+3.7)
      jet.connect(band).connect(c.destination);jet.start()
    }
    for(const cue of locks){
      if(before<cue===age<cue)continue
      this.tone('sawtooth',age>before?170:420,age>before?440:150,.22,.05)
      this.tone('square',120,48,.14,.11,.2)
    }
  }
  lock(){
    if(navigator.userActivation?.hasBeenActive)navigator.vibrate?.([18,25,45])
    if(this.context?.state!=='running')return
    for(const delay of [0,.078]){
      this.tone('square',760,89,.09,.13,delay)
      this.tone('triangle',2900,640,.14,.12,delay)
    }
    for(const hz of [220,330,440,880])this.tone('sine',hz*.71,hz,.82,.073,.1)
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
