import type {Dot} from './vision'
import {describe,type Pixels} from './wearer.ts'
import {wave as wv,transit} from './assembly.ts'

export type Silhouette={width:number,height:number,data:Float32Array}
export type Layer={width:number,height:number,clean:Uint8Array,control:Uint8Array,occlusion:boolean}
const clamp=(x:number)=>Math.min(1,Math.max(0,x))
type Grid={w:number,h:number,rgba:Uint8Array}
const grid=(w:number,h:number):Grid=>({w,h,rgba:new Uint8Array(w*h*4)})

// Pull known background colours up a pyramid, then interpolate only the
// holes back down. Previously visible pixels take precedence over estimates.
function repair(levels:Grid[]){
  for(let level=1;level<levels.length;level++){
    const {w,h,rgba:out}=levels[level]
    const src=levels[level-1],a=src.rgba
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=4*(y*w+x)
      let r=0,g=0,b=0,n=0
      for(let j=2*y;j<Math.min(2*y+2,src.h);j++)for(let k=2*x;k<Math.min(2*x+2,src.w);k++){
        const p=4*(j*src.w+k)
        if(!a[p+3])continue
        const weight=a[p+3]/255
        r+=a[p]*weight;g+=a[p+1]*weight;b+=a[p+2]*weight;n+=weight
      }
      out[i+3]=n?Math.max(1,Math.round(255*n/4)):0
      if(n){out[i]=r/n;out[i+1]=g/n;out[i+2]=b/n}
      else if(w===1&&h===1){out[i]=61;out[i+1]=64;out[i+2]=69}
    }
  }
  for(let level=levels.length-2;level>=0;level--){
    const {w,h,rgba:out}=levels[level]
    const src=levels[level+1],a=src.rgba
    for(let y=0;y<h;y++){
      const fy=Math.max(0,y*.5-.25),y0=fy|0,dy=fy-y0
      const top=y0*src.w,bot=Math.min(y0+1,src.h-1)*src.w
      for(let x=0;x<w;x++){
        const i=4*(y*w+x)
        if(out[i+3])continue
        const fx=Math.max(0,x*.5-.25),x0=fx|0,dx=fx-x0,x1=Math.min(x0+1,src.w-1)
        for(let k=0;k<3;k++){
          const v0=a[4*(top+x0)+k]*(1-dx)+a[4*(top+x1)+k]*dx
          const v1=a[4*(bot+x0)+k]*(1-dx)+a[4*(bot+x1)+k]*dx
          out[i+k]=Math.round(v0*(1-dy)+v1*dy)
        }
      }
    }
  }
}

// Expand the silhouette slightly past hair, fabric and antialiased edges.
// Two one-dimensional passes avoid a per-pixel neighbourhood search.
function extend(a:Uint8Array,tmp:Uint8Array,w:number,h:number,r:number){
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x
    let peak=0
    for(let j=Math.max(-x,-r);j<=Math.min(w-1-x,r);j++)
      peak=Math.max(peak,Math.abs(j)===r?a[i+j]>>1:a[i+j])
    tmp[i]=peak
  }
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x
    let peak=0
    for(let j=Math.max(-y,-r);j<=Math.min(h-1-y,r);j++)
      peak=Math.max(peak,Math.abs(j)===r?tmp[i+j*w]>>1:tmp[i+j*w])
    a[i]=peak
  }
}

export class MatteBuilder {
  private levels:Grid[]=[]
  private history=new Uint8Array()
  private age=new Uint8Array()
  private covered=new Uint8Array()
  private halo=new Uint8Array()
  private temp=new Uint8Array()
  private persistence=new Uint8Array()
  private near=new Float32Array()

  private resize(w:number,h:number){
    if(this.levels[0]?.w===w&&this.levels[0].h===h)return
    const n=w*h
    this.history=new Uint8Array(4*n)
    this.age=new Uint8Array(n)
    this.covered=new Uint8Array(n)
    this.halo=new Uint8Array(n)
    this.temp=new Uint8Array(n)
    this.persistence=new Uint8Array(n)
    this.near=new Float32Array(n)
    this.levels=[grid(w,h)]
    while(w>1||h>1){
      w=Math.ceil(w/2);h=Math.ceil(h/2)
      this.levels.push(grid(w,h))
    }
  }

  // Return a time field in the same seconds as the metal shader. Classify
  // each real pixel by its closest body segment, including a raised hand.
  private timing(p:Dot[],hands:Dot[][],size:number,w:number,h:number,control:Uint8Array){
    const near=this.near
    near.fill(99)
    const center=(i:number,j:number)=>({x:(p[i].x+p[j].x)/2,y:(p[i].y+p[j].y)/2,z:0})
    const neck=center(11,12),hip=center(23,24)
    const chest={x:.76*neck.x+.24*hip.x,y:.76*neck.y+.24*hip.y,z:0}
    const head=center(7,8)
    const line=(a:Dot,b:Dot,r:number,start:number,end:number,radial=.048)=>{
      const x0=a.x*w,y0=a.y*h,dx=b.x*w-x0,dy=b.y*h-y0
      const length=Math.max(.001,dx*dx+dy*dy),radius=Math.max(2,r*size)
      const reach=radius*2.35
      const minX=Math.max(0,Math.floor(Math.min(x0,x0+dx)-reach))
      const maxX=Math.min(w,Math.ceil(Math.max(x0,x0+dx)+reach))
      const minY=Math.max(0,Math.floor(Math.min(y0,y0+dy)-reach))
      const maxY=Math.min(h,Math.ceil(Math.max(y0,y0+dy)+reach))
      for(let y=minY;y<maxY;y++)for(let x=minX;x<maxX;x++){
        const i=y*w+x,u=x+.5-x0,v=y+.5-y0
        const t=clamp((u*dx+v*dy)/length)
        const d=((u-dx*t)**2+(v-dy*t)**2)/(radius*radius)
        if(d>=near[i])continue
        near[i]=d
        control[2*i]=Math.max(1,Math.min(249,Math.round((transit(start,end,t)+Math.sqrt(d)*radial)*60)))
      }
    }
    line(chest,hip,.57,wv.core,wv.hip,.38)
    line(neck,chest,.49,wv.chest,wv.core,.42)
    line(hip,hip,.49,wv.hip,wv.hip,.15)
    line(neck,head,.21,wv.neck,wv.cowl)
    line(head,head,.43,wv.brow,wv.brow,-.34)
    for(const s of [0,1]){
      line(p[11+s],p[13+s],.24,wv.shoulder,wv.elbow)
      line(p[13+s],p[15+s],.19,wv.elbow,wv.wrist)
      line(p[15+s],p[19+s],.18,wv.wrist,wv.hand)
      line(p[23+s],p[25+s],.27,wv.hip,wv.knee)
      line(p[25+s],p[27+s],.20,wv.knee,wv.ankle)
      line(p[27+s],p[31+s],.20,wv.ankle,wv.toe)
    }
    for(const hand of hands)for(const k of [4,8,12,16,20])line(hand[0],hand[k],.128,wv.wrist,wv.hand)
  }

  make(image:Pixels,poses:Dot[][],masks:Silhouette[],owner:number,hands:Dot[][]=[]):Layer|undefined{
    const {width:w,height:h,data:camera}=image
    this.resize(w,h)
    const {history,age,covered,halo,temp,near}=this
    const n=w*h
    const size=owner<0?0:describe(poses[owner],owner,w/h).span*h
    const control=new Uint8Array(n*2)
    if(owner>=0)this.timing(poses[owner],hands,size,w,h,control)
    else near.fill(99)
    const radius=Math.min(5,Math.max(2,Math.ceil(size*.036)))
    let occlusion=false
    let changed=0,known=0
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=y*w+x
      let me=0,other=0
      for(let j=0;j<masks.length;j++){
        const mask=masks[j]
        const value=mask.data[Math.floor((y+.5)*mask.height/h)*mask.width+Math.floor((x+.5)*mask.width/w)]
        if(j===owner)me=value
        else other=Math.max(other,value)
      }
      // Trust the detected instance, bridging tiny segmentation holes inside
      // the skeleton. Never expand over another person's confident mask.
      const guard=clamp((other-.18)*2.8)*clamp((other-me+.06)*3.1)
      if(guard>.04)occlusion=true
      control[2*i+1]=guard*255
      if(!control[2*i])control[2*i]=174
      const body=Math.max(clamp(((masks.length?.86:1.37)-near[i])*4),clamp((me-.025)*10))
      covered[i]=body*255
      halo[i]=Math.max(body,clamp((other-.025)*11))*255
      if(!halo[i]&&history[4*i+3]&&!(x%5)&&!(y%5)){
        const k=4*i
        known++
        if(Math.abs(camera[k]-history[k])+Math.abs(camera[k+1]-history[k+1])+Math.abs(camera[k+2]-history[k+2])>80)changed++
      }
    }
    if(known>35&&changed>known*.31){
      history.fill(0);age.fill(0)
    }
    if(owner>=0)extend(covered,temp,w,h,radius)
    for(let i=0;i<n;i++){
      covered[i]=this.persistence[i]=Math.max(covered[i],Math.floor(this.persistence[i]*.82))
      halo[i]=Math.max(halo[i],covered[i])
    }
    extend(halo,temp,w,h,radius+2)
    const base=this.levels[0].rgba
    for(let i=0;i<n;i++){
      const k=i*4
      if(!halo[i]){
        // Require repeated unobstructed samples before a pixel can be reused.
        age[i]=Math.min(255,age[i]+1)
        for(let j=0;j<3;j++)base[k+j]=camera[k+j]
        base[k+3]=255
        if(age[i]>=3){
          history[k]=camera[k];history[k+1]=camera[k+1];history[k+2]=camera[k+2];history[k+3]=255
        }
      }else{
        age[i]=0
        base[k]=history[k];base[k+1]=history[k+1];base[k+2]=history[k+2];base[k+3]=history[k+3]
      }
    }
    if(owner<0)return
    repair(this.levels)
    const clean=base.slice()
    for(let i=0;i<n;i++)clean[i*4+3]=covered[i]
    return {width:w,height:h,clean,control,occlusion}
  }
}
