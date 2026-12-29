import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Sequence,SEALED} from '../src/sequence.ts'
import {arrival} from '../src/assembly.ts'
import {automatic,Guard} from '../src/quality.ts'
import {Euro,Motion} from '../src/track.ts'
import {MatteBuilder} from '../src/matte.ts'
import {solve} from '../src/rig.ts'

test('seal at 4200 ms, retract in 2400 ms, visor is last',()=>{
  const seq=new Sequence()
  seq.tap(100);seq.tap(250)
  assert.ok(seq.at(4449)<SEALED)
  assert.equal(seq.at(4450),4.2)
  seq.tap(4500);seq.tap(4700)
  assert.ok(seq.at(7099)>0);assert.equal(seq.at(7100),-1)
  assert.ok(arrival('BootL',-.2,-.3,.3)<arrival('Visor',0,.1,0))
  assert.ok(arrival('FingerL14',0,-.09,0)<=1.75)
})
test('Android eligibility and sustained, not sporadic, frame pressure',()=>{
  assert.equal(automatic(true,8,4096),'Ultra')
  assert.equal(automatic(false,8,4096),'Balanced')
  assert.equal(automatic(true,6,8192,false,'SM-S948N'),'Ultra')
  assert.equal(automatic(true,6,8192,false,'Adreno (TM) 840'),'Ultra')
  assert.equal(automatic(true,8,8192,true,'SM-S948N'),'Saver')
  const g=new Guard('Ultra')
  for(let j=0;j<20;j++)g.sample(32)
  assert.equal(g.current,'Ultra')
  for(let j=0;j<20;j++)g.sample(32)
  assert.equal(g.current,'Balanced')
  for(let j=0;j<40;j++)g.sample(32)
  assert.equal(g.current,'Saver')
  for(let j=0;j<720;j++)g.sample(16)
  assert.equal(g.current,'Ultra')
})
function pose(){
  const p=Array.from({length:33},()=>({x:.5,y:.15,z:0,visibility:1}))
  for(const i of [0,1]){
    const x=.4+i*.2
    for(const [n,y] of [[11,.25],[13,.39],[15,.5],[23,.53],[25,.74],[27,.92],[31,.94]])p[n+i]={x,y,z:0,visibility:1}
  }
  return p
}
test('one-euro rejects untrusted spikes; rolling fit rejects single outliers and sockets stay joined',()=>{
  const filter=new Euro()
  filter.sample(.3,5);assert.equal(filter.sample(2,38,0),.3)
  const motion=new Motion(),p=pose(),world=p.map(v=>({...v,x:(1-v.x)*1.7,y:v.y*1.7}))
  const sample=(id,t)=>motion.filter({pose:p,world,face:[],hands:[],rotation:[],id,t},1)
  for(let i=0;i<7;i++)assert.equal(sample(1,i*33).fit,undefined)
  for(let i=7;i<23;i++)sample(1,i*33)
  const last=sample(1,759),f=solve(last,1)
  assert.equal(f.bones.ForeL.scale.x,1.06)
  world[13].x=5
  assert.deepEqual(sample(1,800).fit,last.fit)
  world[13].x=(1-p[13].x)*1.7
  world[13].y=world[14].y=.6
  let newer
  for(let i=1;i<=80;i++)newer=sample(1,800+33*i)
  assert.ok(newer.fit.upper<last.fit.upper-.08)
  assert.equal(sample(2,3600).fit,undefined)
  const copy=f.copy();copy.follow(f,16)
  assert.ok(Math.abs(copy.bones.PalmL.pos.distanceTo(copy.bones.ForeL.pos)-Math.hypot(107,53,290)/492*last.fit.fore)<1e-5)
})
test('capsule covers missed elbow; temporal mask holds two frames then decays',()=>{
  const m=new MatteBuilder(),w=128,n=w*w,p=pose()
  const img={width:w,height:w,data:new Uint8ClampedArray(n*4).fill(190)}
  const mask={width:w,height:w,data:new Float32Array(n)}
  const next=()=>m.make(img,[p],[mask],0).clean
  const k=w*60+10
  mask.data[k]=1
  const first=next()
  assert.equal(first[4*(50*w+51)+3],255)
  mask.data[k]=0
  next();assert.ok(next()[4*k+3]>155)
  for(let i=0;i<30;i++)next()
  assert.equal(next()[4*k+3],0)
})

test('a long inference does not transfer the suit, actual absence keeps it locked',async()=>{
  const {Wearer}=await import('../src/wearer.ts')
  const person=pose(),owner=new Wearer()
  const frame={width:80,height:80,data:new Uint8ClampedArray(80*80*4).fill(120)}
  const first=owner.select([person],1,10,0,frame)
  const bystander=person.map(p=>({...p,x:p.x+.36}))
  assert.equal(owner.select([bystander,person],1,2350,first.id,frame).index,1)
  assert.equal(owner.select([bystander],1,2390,first.id,frame).index,-1)
  assert.equal(owner.select([],1,2490,first.id,frame).index,-1)
  assert.equal(owner.select([person],1,4900,first.id,frame).index,-1)
})
