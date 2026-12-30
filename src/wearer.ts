import type {Dot} from './vision'

export type Pixels={data:Uint8ClampedArray,width:number,height:number}
type Candidate={index:number,x:number,y:number,span:number,color:number[],shape?:number}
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
    for(const along of [.18,.34,.53,.73]){
      for(const side of [.29,.50,.71]){
        const at=(axis:'x'|'y')=>mix(mix(p[11][axis],p[12][axis],side),mix(p[23][axis],p[24][axis],side),along)
        const x=Math.round(image.width*at('x')),y=Math.round(image.height*at('y'))
        if(x<1||x>=image.width-1||y<1||y>=image.height-1){color.push(-1,-1,-1);continue}
        for(let k=0;k<3;k++){
          let sum=0
          for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)sum+=image.data[4*((y+dy)*image.width+x+dx)+k]
          color.push(sum/9)
        }
      }
    }
  }
  return {index,x:chest.x*aspect,y:chest.y,span,color}
}
function difference(a:Candidate,b:Candidate){
  const values:number[]=[]
  for(let k=0;k<Math.min(a.color.length,b.color.length);k+=3){
    if(a.color[k]<0||b.color[k]<0)continue
    const dr=a.color[k]-b.color[k],dg=a.color[k+1]-b.color[k+1],db=a.color[k+2]-b.color[k+2]
    const light=(dr+dg+db)/3
    values.push(Math.hypot(dr-light,dg-light,db-light,light*.8)/128)
  }
  if(values.length<4)return undefined
  values.sort((a,b)=>a-b)
  const count=Math.ceil(values.length*.65)
  return values.slice(0,count).reduce((a,b)=>a+b,0)/count
}

export class Wearer {
  private last?:Candidate
  private reference?:Candidate
  private others:Candidate[]=[]
  private vx=0
  private vy=0
  private seen=0
  private missingSince?:number
  private pending?:{candidate:Candidate,t:number}
  private serial=0

  select(poses:Dot[][],aspect:number,t:number,locked:number,image?:Pixels,world:Dot[][]=[]){
    const lost={index:-1,id:this.serial}
    if((this.last&&t<=this.seen)||(locked&&locked!==this.serial))return lost
    const list=poses.flatMap((p,i)=>{
      if(p.length<33||Math.max(p[11].visibility??1,p[12].visibility??1)<.33)return []
      const c=describe(p,i,aspect,image),w=world[i]
      if(w?.length>=33){
        const length=(a:Dot,b:Dot)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
        const across=length(w[11],w[12]),trunk=length(mean(w[11],w[12]),mean(w[23],w[24]))
        if(trunk>.12&&across>.09)c.shape=across/trunk
      }
      return Number.isFinite(c.x+c.y+c.span)?[c]:[]
    })
    const elapsed=t-this.seen
    const last=this.last
    let best:Candidate|undefined
    // The first clear subject owns the camera session, even before wearing.
    // Elapsed time alone is not evidence that the wearer left.
    const returning=this.missingSince!=null&&elapsed>360
    if(!last){
      const clear=list.filter(({index})=>[11,12].every(i=>(poses[index][i].visibility??1)>.47))
      const score=(c:Candidate)=>distance(aspect/2,.4,c)-.49*Math.min(.58,c.span)
      clear.sort((a,b)=>score(a)-score(b))
      if(clear.length===1||clear[1]&&score(clear[1])-score(clear[0])>.032)best=clear[0]
      if(best){
        this.vx=this.vy=0
        this.reference=best
        this.serial++
      }
    }else{
      const motion=elapsed>325||returning?0:Math.min(145,elapsed)
      const x=last.x+motion*this.vx,y=last.y+motion*this.vy
      let cost=Infinity,second=Infinity
      for(const c of list){
        const change=Math.abs(Math.log(c.span/last.span))
        const move=distance(x,y,c)/Math.max(.075,last.span)
        const drift=difference(last,c)
        const ref=this.reference??last
        const appearance=difference(ref,c)
        const shape=ref.shape&&c.shape?Math.abs(Math.log(c.shape/ref.shape)):0
        if(move>(returning?1.45:.47+Math.min(.56,elapsed*.0026))||change>(returning?.82:.65))continue
        if(shape>.62||(appearance??0)>.86&&((drift??1)>.44||move>.35))continue
        if(returning&&(Math.min(appearance??Infinity,drift??Infinity)>.26||shape>.31))continue
        const score=.70*move+.56*change+.50*shape+1.05*(drift??.14)+.56*(appearance??.14)
        const neighbor=this.others.some(o=>{
          const proximity=distance(o.x,o.y,c)/Math.max(.075,o.span)
          const color=difference(o,c)
          return proximity<.47&&proximity+.14<move&&(color??.1)<=(drift??.1)+.09
        })
        if(neighbor)continue
        if(score<cost){second=cost;cost=score;best=c}
        else if(score<second)second=score
      }
      if(second-cost<.16)best=undefined
      if(best&&returning){
        const pending=this.pending
        if(!pending||t<=pending.t||t-pending.t>1650||distance(pending.candidate.x,pending.candidate.y,best)>.45*best.span||
           (difference(pending.candidate,best)??1)>.23){
          this.pending={candidate:best,t}
          return lost
        }
      }
      if(best){
        const dt=Math.max(32,elapsed)
        this.vx=returning?0:mix(this.vx,(best.x-last.x)/dt,.58)
        this.vy=returning?0:mix(this.vy,(best.y-last.y)/dt,.58)
      }
    }
    if(!best){
      if(last)this.missingSince??=t
      this.pending=undefined
      return lost
    }
    this.pending=undefined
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
