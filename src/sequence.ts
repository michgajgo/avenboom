export const SEALED=13.9
type Source='screen'|'hand'

// Two distinct presses on the core. Staying in contact or dragging across
// the display is one press, even if the camera delivers hundreds of frames.
export class Sequence {
  private start=-1
  private reversing=false
  private lastTap=-Infinity
  private lastSource:Source='screen'
  private inContact=false
  private departed=-1
  private previousDepth:number|undefined
  private restingDepth:number|undefined
  private peak=0
  private lastPulse=-Infinity
  at(t:number){
    if(this.start<0)return -1
    const elapsed=Math.max(0,t-this.start)*.001
    if(this.reversing){
      if(elapsed>=4.9){this.start=-1;this.reversing=false;return -1}
      return SEALED*(1-elapsed/4.9)
    }
    return Math.min(SEALED,elapsed)
  }
  flash(t:number){
    return Math.max(0,1-(t-this.lastPulse)/330)
  }
  tap(t:number,source:Source='screen'){
    const age=this.at(t)
    if((age>=0&&age<SEALED)||this.reversing)return
    const gap=t-this.lastTap
    if(gap<90)return
    this.lastPulse=t
    if(source!==this.lastSource||gap>(source==='screen'?680:1020)){
      this.lastTap=t
      this.lastSource=source
      return
    }
    this.lastTap=-Infinity
    this.reversing=age===SEALED
    this.start=t
  }
  contact(near:boolean,t:number,depth?:number){
    if(!near){
      if(this.departed<0)this.departed=t
      if(t-this.departed>=52)this.inContact=false
      return
    }
    if(this.departed>=0 && t-this.departed>90)this.inContact=false
    this.departed=-1
    if(!this.inContact){
      this.inContact=true
      this.previousDepth=this.restingDepth=depth
      this.peak=0
      this.tap(t,'hand')
      return
    }
    // A hand may stay directly in front of the disc between taps. Look for
    // a short pull away from the chest and a return along the depth axis.
    if(depth==null||this.previousDepth==null||this.restingDepth==null)return
    const d=.62*depth+.38*this.previousDepth
    this.previousDepth=d
    const away=d-this.restingDepth
    this.peak=Math.max(this.peak,away)
    if(this.peak>.112&&away<this.peak-.091&&t-this.lastPulse>180){
      this.tap(t,'hand')
      this.peak=0
      this.restingDepth=d
    }
  }
}
