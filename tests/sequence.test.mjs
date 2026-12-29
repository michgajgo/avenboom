import {test} from 'node:test'
import assert from 'node:assert/strict'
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
  for(let i=0;i<420;i+=30)seq.contact(true,i,.42)
  assert.equal(seq.at(420),-1)
  seq.contact(false,450)
  seq.contact(true,620)
  assert.equal(seq.at(620),0)
})

test('a second tap can travel in depth while fingertips overlap the core',()=>{
  const seq=new Sequence()
  for(const [i,d] of [.35,.36,.62,.63,.36,.35].entries())seq.contact(true,100*i,d)
  assert.ok(seq.at(510)>=0)
})

test('a hand approaching between screen taps does not swallow the second tap',()=>{
  const seq=new Sequence()
  seq.tap(100)
  seq.contact(true,210)
  seq.tap(900)
  assert.equal(seq.at(900),0)
})

test('two quick chest taps with one frame of separation',()=>{
  const seq=new Sequence()
  seq.contact(true,100)
  seq.contact(false,230)
  seq.contact(true,300)
  assert.equal(seq.at(300),0)
})
