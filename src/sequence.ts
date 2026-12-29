export const SEALED=4.2, RETRACT=2.4, VISOR=3.85
type Source='screen'|'L'|'R'
export type Touch={distance:number,depth?:number}
type Contact={at:number,depth?:number,peak:number,released?:number}
const ENTER=.145, LEAVE=.225

// Distances are fractions of the wearer's shoulder span. A lost hand isn't
// a lift. Each side has its own clock so two hands cannot form one pair.
export class Sequence {
  private start=-1
  private reversing=false
  private lastTap={screen:-Infinity,L:-Infinity,R:-Infinity}
  private contacts:Partial<Record<'L'|'R',Contact>>={}
  private lastPulse=-Infinity
  at(t:number){
    if(this.start<0)return -1
    const elapsed=Math.max(0,t-this.start)*.001
    if(this.reversing){
      if(elapsed>=RETRACT){this.start=-1;this.reversing=false;return -1}
      return SEALED*(1-elapsed/RETRACT)
    }
    return Math.min(SEALED,elapsed)
  }
  flash(t:number){
    return Math.min(1,Math.max(0,1-(t-this.lastPulse)/420))
  }
  clearTouches(){
    this.lastTap.screen=this.lastTap.L=this.lastTap.R=-Infinity
    this.contacts={}
  }
  cancelScreen(){this.lastTap.screen=-Infinity}
  tap(t:number,source:Source='screen'){
    if(t<this.start)return
    const age=this.at(t)
    if((age>=0&&age<SEALED)||this.reversing)return
    const gap=t-this.lastTap[source]
    if(gap<(source==='screen'?55:135))return
    this.lastPulse=t
    if(gap>900){
      this.lastTap[source]=t
      return
    }
    this.clearTouches()
    this.reversing=age===SEALED
    this.start=t
  }
  contact(side:'L'|'R',sample:Touch|undefined,t:number){
    if(!sample||!Number.isFinite(sample.distance))return
    const {distance,depth}=sample
    const c=this.contacts[side]
    const near=distance<=ENTER
    if(!c){
      if(!near)return
    }else{
      if(t<=c.at)return
      if(distance>=LEAVE)c.released??=t
      if(!near)return
      // Reject edge chatter, even if a different finger becomes closest.
      const lifted=c.released!=null&&t-c.released>=42&&t-c.at>=135
      c.released=undefined
      let returned=false
      if(depth!=null){
        c.depth??=depth
        const delta=depth-c.depth
        c.peak=Math.max(c.peak,delta)
        // Two knocks can overlap in the image. Require a pull towards
        // the camera and a return close to the original contact plane.
        returned=c.peak>=.135&&delta<=.055&&c.peak-delta>=.1&&t-c.at>=155
      }
      if(!lifted&&!returned)return
    }
    this.contacts[side]={at:t,depth,peak:0}
    this.tap(t,side)
  }
}
