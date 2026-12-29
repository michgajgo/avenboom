import {test} from 'node:test'
import assert from 'node:assert/strict'
import {maskCommand} from '../src/voice.ts'
import {Sequence,SEALED} from '../src/sequence.ts'

test('only a paired input starts assembly, then a new pair retracts it',()=>{
  const seq=new Sequence()
  seq.tap(120)
  assert.equal(seq.at(1050),-1)
  seq.tap(1100)
  assert.equal(seq.at(1120),-1)
  seq.tap(1400)
  assert.equal(seq.at(1400),0)
  seq.tap(1600)
  seq.tap(1800)
  assert.equal(seq.at(3400),2)
  assert.equal(seq.at(16000),SEALED)
  seq.tap(16100)
  seq.tap(16300)
  assert.ok(seq.at(18000)<SEALED)
  assert.equal(seq.at(22000),-1)
})

test('holding a hand still is one touch, moving away and back is two',()=>{
  const seq=new Sequence()
  for(let i=0;i<420;i+=30)seq.contact('L',{distance:.04,depth:.42},i)
  assert.equal(seq.at(420),-1)
  seq.contact('L',{distance:.34},450)
  seq.contact('L',{distance:.04},620)
  assert.equal(seq.at(620),0)
})

test('a second tap can travel in depth while fingertips overlap the core',()=>{
  const seq=new Sequence()
  for(const [i,d] of [.35,.36,.62,.63,.36,.35].entries())seq.contact('L',{distance:.04,depth:d},100*i)
  assert.ok(seq.at(510)>=0)
})

test('a hand approaching between screen taps does not swallow the second tap',()=>{
  const seq=new Sequence()
  seq.tap(100)
  seq.contact('L',{distance:.04},210)
  seq.tap(900)
  assert.equal(seq.at(900),0)
})

test('two quick chest taps with one frame of separation',()=>{
  const seq=new Sequence()
  seq.contact('L',{distance:.04},100)
  seq.contact('L',{distance:.34},230)
  seq.contact('L',{distance:.04},300)
  assert.equal(seq.at(300),0)
})

test('near misses, tracking gaps, small depth noise and opposite hands are not knocks',()=>{
  const seq=new Sequence()
  const press=(side,distance,t,depth=.39)=>seq.contact(side,{distance,depth},t)
  press('R',.16,100)
  press('R',.01,250)
  seq.contact('R',undefined,300)
  press('R',.02,410,.49)
  press('R',.17,455)
  press('R',.06,530)
  press('L',.01,620)
  seq.tap(720)
  assert.equal(seq.at(880),-1)
  seq.clearTouches()
  press('R',.01,900)
  assert.equal(seq.at(920),-1)
})

test('each wear and removal requires its own double knock',()=>{
  const s=new Sequence()
  const hit=(t,distance=.05)=>s.contact('L',{distance,depth:.51},t)
  hit(100);hit(200,.4);hit(365)
  assert.equal(s.at(365),0)
  hit(510,.32);hit(660);hit(820,.3);hit(950)
  assert.equal(s.at(4600),SEALED)
  hit(4800,.31);hit(4960)
  assert.equal(s.at(5000),SEALED)
  hit(5140,.26);hit(5310)
  assert.equal(s.at(7800),-1)
})

test('voice commands explicitly set the mask and never toggle the suit',()=>{
  assert.equal(maskCommand(' Open  mask '),true)
  assert.equal(maskCommand('close mask'),false)
  assert.equal(maskCommand('close the mask'),false)
  for(const s of ['open','mask','[unk] open mask','do not close mask','open mask close mask','suit up'])
    assert.equal(maskCommand(s),undefined)
})
