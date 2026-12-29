import type {Dot} from './vision'

export type Pixels={data:Uint8ClampedArray,width:number,height:number}
type Candidate={index:number,x:number,y:number,span:number,color:number[]}
const distance=(x:number,y:number,c:Candidate)=>Math.hypot(c.x-x,c.y-y)
const mix=(a:number,b:number,k:number)=>a+(b-a)*k
const mean=(a:Dot,b:Dot)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2})

export type Fit={width:number,spine:number,upper:number,fore:number,thigh:number,shin:number,head:number,pad:number}
export class AutoFit {
  private rows:number[][]=[]
  private estimate?:Fit
  update(p:Dot[],world:Dot[],face:Dot[],aspect:number){
    if(p.length<33||world.length<33||[11,12,23,24].some(i=>(p[i].visibility??1)<.78))return this.estimate
    const length=(a:Dot,b:Dot)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
    const across=length(world[11],world[12])
    const spine=length(mean(world[11],world[12]),mean(world[23],world[24]))
    // Dimensionless proportions, independent of camera distance or a side turn.
    const unit=.5*(across+spine/1.39)
    if(!(unit>.14&&unit<.75)||world[11].x-world[12].x<.82*across)return this.estimate
    const limb=(a:number,b:number,rest:number)=>{
      const sides=[0,1].filter(k=>Math.min(p[a+k].visibility??1,p[b+k].visibility??1)>.52)
      return sides.length?sides.reduce((n,k)=>n+length(world[a+k],world[b+k]),0)/sides.length/unit/rest:NaN
    }
    const faceWidth=face.length>454?length(face[234],face[454])*aspect:0
    const head=faceWidth?faceWidth/describe(p,0,aspect).span/.399:length(world[7],world[8])/unit/.4
    this.rows.push([across/unit,spine/unit/1.39,limb(11,13,.66),limb(13,15,.64),limb(23,25,1.16),limb(25,27,1.1),head])
    if(this.rows.length>36)this.rows.shift()
    if(this.rows.length<8)return
    const [width,torso,upper,fore,thigh,shin,skull]=this.rows[0].map((_,i)=>{
      const xs=this.rows.map(r=>r[i]).filter(Number.isFinite).sort((a,b)=>a-b)
      const trim=Math.floor(xs.length*.1)
      const inner=xs.slice(trim,xs.length-trim)
      const mid=inner.length>>1
      const median=(inner[mid]+inner[(inner.length-1)>>1])*.5
      return inner.length<5?1:Math.max(.93,Math.min(1.08,median))
    })
    const target:Fit={width,spine:torso,upper,fore,thigh,shin,head:skull,pad:1.06}
    if(this.estimate){
      for(const key of Object.keys(target) as (keyof Fit)[]){
        target[key]=mix(this.estimate[key],target[key],.09)
      }
    }
    return this.estimate=target
  }
}

// Compare geometry in video-height units, independent of selfie mirroring.
// A coarse median shirt colour helps disambiguate crossings. No face ID,
// images or appearance signatures persist across camera sessions.
export function describe(p:Dot[],index:number,aspect:number,image?:Pixels):Candidate{
  const chest=mean(p[11],p[12]),hip=mean(p[23],p[24])
  const across=Math.hypot((p[11].x-p[12].x)*aspect,p[11].y-p[12].y)
  const length=Math.hypot((hip.x-chest.x)*aspect,hip.y-chest.y)
  const span=Math.max(.055,across*.57,length*.71)
  const color:number[]=[]
  if(image){
    const samples:number[][]=[[],[],[]]
    for(const along of [.18,.33,.51]){
      for(const side of [-.23,-.12,0,.12,.23]){
        const x=Math.floor(image.width*(mix(chest.x,hip.x,along)+side*(p[11].x-p[12].x)))
        const y=Math.floor(image.height*(mix(chest.y,hip.y,along)+side*(p[11].y-p[12].y)))
        if(x<0||x>=image.width||y<0||y>=image.height)continue
        for(let k=0;k<3;k++)samples[k].push(image.data[4*(y*image.width+x)+k])
      }
    }
    for(const channel of samples)if(channel.length>=5)color.push(channel.sort((a,b)=>a-b)[channel.length>>1])
  }
  return {index,x:chest.x*aspect,y:chest.y,span,color}
}
function difference(a:Candidate,b:Candidate){
  if(a.color.length!==3||b.color.length!==3)return 0
  const dr=a.color[0]-b.color[0],dg=a.color[1]-b.color[1],db=a.color[2]-b.color[2]
  const change=(dr+dg+db)/3
  return Math.hypot(dr-change,dg-change,db-change,change*.57)/128
}

export class Wearer {
  private last?:Candidate
  private reference?:Candidate
  private others:Candidate[]=[]
  private vx=0
  private vy=0
  private seen=0
  private missingSince?:number
  private serial=0

  select(poses:Dot[][],aspect:number,t:number,locked:number,image?:Pixels){
    const list=poses.map((p,i)=>describe(p,i,aspect,image)).filter(c=>{
      const p=poses[c.index]
      return Number.isFinite(c.span)&&Math.max(p[11].visibility??1,p[12].visibility??1)>.28
    })
    const elapsed=t-this.seen
    const last=this.last
    let best:Candidate|undefined
    // Do not hand an active suit to a newcomer when the owner walks away.
    // A long GPU frame is not evidence of absence. Only start the
    // absence clock when inference actually misses the current wearer.
    const missing=this.missingSince==null?0:t-this.missingSince
    if(locked&&(locked!==this.serial||!last||missing>1850))return {index:-1,id:this.serial}
    if(!last||(!locked&&missing>700)){
      const score=(c:Candidate)=>distance(aspect/2,.4,c)-.49*Math.min(.58,c.span)
      best=list.sort((a,b)=>score(a)-score(b))[0]
      if(best){
        this.vx=this.vy=0
        this.reference=best
        this.serial++
      }
    }else{
      const motion=Math.min(200,elapsed)
      const x=last.x+motion*this.vx,y=last.y+motion*this.vy
      let cost=Infinity,second=Infinity
      for(const c of list){
        const change=Math.abs(Math.log(c.span/last.span))
        const move=distance(x,y,c)/Math.max(.094,last.span)
        const drift=difference(last,c)
        const appearance=difference(this.reference??last,c)
        if(move>.57+Math.min(.69,elapsed*.0026)||change>.68)continue
        if(locked&&(drift>.76||appearance>.95||elapsed>530&&appearance>.43))continue
        if(locked&&elapsed>1850&&(move>.34||change>.23||appearance>.23||!c.color.length))continue
        const score=move+.58*change+.75*drift+.48*appearance
        const neighbor=this.others.some(o=>{
          const proximity=distance(o.x,o.y,c)/o.span
          return proximity<.55 && proximity+.64*difference(o,c)+.19<score
        })
        if(neighbor)continue
        if(score<cost){second=cost;cost=score;best=c}
        else if(score<second)second=score
      }
      if(locked&&second-cost<.11)best=undefined
      if(best){
        const dt=Math.max(32,elapsed)
        this.vx=mix(this.vx,(best.x-last.x)/dt,.58)
        this.vy=mix(this.vy,(best.y-last.y)/dt,.58)
        if(!locked)this.reference=best
      }
    }
    if(!best){
      this.missingSince??=t
      return {index:-1,id:this.serial}
    }
    this.missingSince=undefined
    this.others=list.filter(c=>c!==best)
    this.seen=t
    this.last=best
    return {index:best.index,id:this.serial}
  }
}

// Attribute hands to the nearest observed wrist *before* interpreting a
// gesture. A passer-by must not be able to fire or retract the owner's suit.
export function belongs(point:Dot,poses:Dot[][],owner:number,aspect:number,face=false){
  if(owner<0)return false
  const d=(v:Dot)=>Math.hypot((v.x-point.x)*aspect,v.y-point.y)
  const costs=poses.map((p,i)=>{
    const span=describe(p,i,aspect).span
    if(face)return d(p[0])/span
    const wrist=(k:number)=>d(p[k])+((p[k].visibility??1)<.18?.19*span:0)
    return Math.min(wrist(15),wrist(16))/span
  })
  const limit=face?.53:poses.length===1?1.18:.63
  return costs[owner]<limit&&costs.every((c,i)=>i===owner||c>costs[owner]+.065)
}
