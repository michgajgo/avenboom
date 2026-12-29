import type {Dot} from './vision'

export type Mode='off'|'beam'|'burst'

function dist(a:Dot,b:Dot,aspect:number){
  return Math.hypot((a.x-b.x)*aspect,a.y-b.y,(a.z-b.z)*aspect*.75)
}

// Skeleton distances, not pixel thresholds, so the same gesture works near
// and far from the camera. Relaxed hands hanging by the hips are disarmed.
export function classify(hand:Dot[],aspect:number,raised:boolean):Mode{
  if(!raised || hand.length<21)return 'off'
  const scale=dist(hand[0],hand[9],aspect)
  if(scale<.012)return 'off'
  let open=0,closed=0
  for(const base of [5,9,13,17]){
    const length=dist(hand[base],hand[base+1],aspect)+dist(hand[base+1],hand[base+2],aspect)+dist(hand[base+2],hand[base+3],aspect)
    const reach=dist(hand[base],hand[base+3],aspect)
    const delta=dist(hand[0],hand[base+3],aspect)-dist(hand[0],hand[base+1],aspect)
    if(reach>.84*length && delta>.13*scale)open++
    if(reach<.72*length || delta<-.05*scale)closed++
  }
  if(open>=3)return 'beam'
  if(closed>=3 && open===0)return 'burst'
  return 'off'
}

export class Trigger {
  active:Mode='off'
  private last:Mode='off'
  private since=0
  update(next:Mode,t:number){
    if(this.last!==next){
      this.last=next
      this.since=t
    }else if(t-this.since>=(next==='off'?95:120)){
      this.active=next
    }
    return this.active
  }
  reset(){this.active=this.last='off';this.since=0}
}
