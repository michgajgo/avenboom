export const presets={
  Ultra:{dpr:2,particles:2500,pixels:4400000},
  Balanced:{dpr:1.5,particles:900,pixels:1650000},
  Saver:{dpr:1,particles:300,pixels:820000}
}
export type Quality=keyof typeof presets
export function automatic(android:boolean,memory:number,texture:number,software=false,hardware=''):Quality{
  if(software||memory<4)return 'Saver'
  const flagship=/SM-S948|S26[ +]Ultra|Adreno(?: \(TM\))? [89]\d\d|Apple M[1-9]|RTX [2345]\d{3}|Radeon RX [67]\d{3}/i.test(hardware)
  return texture>=4096&&(flagship||android&&memory>=8)?'Ultra':'Balanced'
}
export class Guard {
  current:Quality
  private time=0
  private count=0
  private slow=0
  private fast=0
  private ceiling:Quality
  constructor(q:Quality){this.ceiling=this.current=q}
  reset(q:Quality){this.ceiling=this.current=q;this.fast=0;this.time=this.count=this.slow=0}
  sample(ms:number){
    if(ms>250||ms<=0)return
    this.time+=ms
    if(++this.count<20)return
    this.slow=this.time/this.count>28?this.slow+1:0
    this.fast=this.time/this.count<19?this.fast+1:0
    this.time=this.count=0
    if(this.slow>=2){
      this.current=this.current==='Ultra'?'Balanced':'Saver'
      this.slow=0
    }else if(this.fast>=18&&this.current!==this.ceiling){
      this.current=this.current==='Saver'?'Balanced':'Ultra'
      this.fast=0
    }
  }
}
