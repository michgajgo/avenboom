import type {Dot} from './vision'

export type Mode='off'|'beam'|'burst'|'shield'|'blade'|'hammer'|'volley'|'array'
type Side='L'|'R'

function dist(a:Dot,b:Dot,aspect:number){
  return Math.hypot((a.x-b.x)*aspect,a.y-b.y,(a.z-b.z)*aspect*.75)
}

// Signed projected area of the wrist/index/pinky triangle. Unlike looking at
// thumb X, the sign survives rolling the hand or turning it upside down.
export function facing(hand:Dot[],aspect:number,side:Side){
  const w=hand[0],a=hand[5],b=hand[17]
  const cross=aspect*((a.x-w.x)*(b.y-w.y)-(a.y-w.y)*(b.x-w.x))
  const area=dist(w,hand[9],aspect)*dist(a,b,aspect)
  return (side==='R'?-1:1)*cross/Math.max(.000001,area)
}

export function classify(hand:Dot[],aspect:number,raised:boolean,side?:Side):Mode{
  if(!raised||hand.length!==21)return 'off'
  const span=dist(hand[0],hand[9],aspect)
  if(span<.012)return 'off'
  let opened=0,folded=0
  for(let i=0;i<4;i++){
    const base=i*4+5
    const a=hand[base],b=hand[base+1],c=hand[base+2],d=hand[base+3]
    const arc=dist(a,b,aspect)+dist(b,c,aspect)+dist(c,d,aspect)
    const reach=dist(a,d,aspect)
    const extension=(dist(hand[0],d,aspect)-dist(hand[0],b,aspect))/span
    if(reach>.84*arc&&extension>.13)opened|=1<<i
    else if(reach<.75*arc||extension<-.04)folded|=1<<i
  }
  if(opened===1&&(folded&14)===14)return 'blade'
  if(opened===3&&(folded&12)===12)return 'volley'
  if(opened===9&&(folded&6)===6)return 'hammer'
  if(opened===14&&dist(hand[4],hand[8],aspect)<.32*span)return 'array'
  if(opened===15||[7,11,13,14].includes(opened)){
    const angle=side?facing(hand,aspect,side):1
    if(Math.abs(angle)<.17)return 'off'
    return angle<0?'shield':'beam'
  }
  if(opened===0&&[15,7,11,13,14].includes(folded))return 'burst'
  return 'off'
}

// Match both wrists together. A greedy assignment can swap both hands as
// they cross over the reactor. Missing hands are preferable to far matches.
export function pairHands(costs:number[][]){
  let best=Infinity
  let match=[-1,-1]
  for(let l=-1;l<costs.length;l++)for(let r=-1;r<costs.length;r++){
    if(l>=0&&r===l)continue
    const score=(costs[l]?.[0]??1.34)+(costs[r]?.[1]??1.34)
    if(score<best){best=score;match=[l,r]}
  }
  return match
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
