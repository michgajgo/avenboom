export const presets={
  Ultra:{dpr:2,particles:2500,pixels:4400000},
  Balanced:{dpr:1.5,particles:900,pixels:1650000},
  Saver:{dpr:1,particles:300,pixels:820000}
}
export type Quality=keyof typeof presets
export function automatic(android:boolean,memory:number,texture:number,software=false):Quality{
  if(software||memory<4)return 'Saver'
  return android&&texture>=4096&&memory>=8?'Ultra':'Balanced'
}
export class Guard {
  current:Quality
  private time=0
  private count=0
  private slow=0
  constructor(q:Quality){this.current=q}
  reset(q:Quality){this.current=q;this.time=this.count=this.slow=0}
  sample(ms:number){
    if(ms>250||ms<=0)return
    this.time+=ms
    if(++this.count<20)return
    this.slow=this.time/this.count>28?this.slow+1:0
    this.time=this.count=0
    if(this.slow>=2)this.reset(this.current==='Ultra'?'Balanced':'Saver')
  }
}
