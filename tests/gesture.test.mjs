import {test} from 'node:test'
import assert from 'node:assert/strict'
import {classify,Trigger} from '../src/gesture.ts'

function example(folded,aspect=1){
  const make=(x,y)=>({x:.5+x/aspect,y:.67-y,z:0})
  const hand=Array.from({length:21},()=>make(0,0))
  for(let i=0;i<4;i++){
    const x=(i-1.5)*.043
    const reach=folded?[.163,.221,.193,.138]:[.163,.221,.27,.315]
    reach.forEach((y,j)=>{hand[5+i*4+j]=make(x,y)})
  }
  return hand
}

test('palm and fist at different image aspect ratios',()=>{
  for(const aspect of [.56,1,1.78]){
    assert.equal(classify(example(false,aspect),aspect,true),'beam')
    assert.equal(classify(example(true,aspect),aspect,true),'burst')
    assert.equal(classify(example(true,aspect),aspect,false),'off')
    assert.equal(classify([],aspect,true),'off')
  }
})

test('brief hand jitter does not fire or interrupt a held beam',()=>{
  const t=new Trigger()
  assert.equal(t.update('beam',20),'off')
  assert.equal(t.update('off',105),'off')
  assert.equal(t.update('beam',121),'off')
  assert.equal(t.update('beam',249),'beam')
  assert.equal(t.update('off',288),'beam')
  assert.equal(t.update('off',400),'off')
  t.update('burst',520)
  assert.equal(t.update('burst',680),'burst')
  t.reset()
  assert.equal(t.active,'off')
})
