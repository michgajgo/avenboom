import {test} from 'node:test'
import assert from 'node:assert/strict'
import {classify,Trigger} from '../src/gesture.ts'
import {makeMatte} from '../src/matte.ts'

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

test('matte points outward without wrapping across image rows',()=>{
  const mask=new Float32Array(32*24)
  for(let y=6;y<18;y++)mask.fill(1,y*32+6,y*32+26)
  const m=makeMatte(mask,32,24)
  const at=(x,y,i)=>m.pixels[(y*m.width+x)*4+i]
  assert.equal(at(0,0,2),0)
  assert.equal(at(9,12,2),255)
  assert.ok(at(8,12,0)<128)
  assert.ok(at(23,12,0)>128)
  assert.ok(at(15,8,1)<128)
  assert.ok(at(15,16,1)>128)
})

test('empty and full masks terminate with bounded RGBA storage',()=>{
  for(const value of [0,1]){
    const {width,height,pixels}=makeMatte(new Float32Array(1280*720).fill(value),1280,720)
    assert.equal(width,244)
    assert.equal(pixels.length,4*width*height)
    assert.equal(pixels[2],255*value)
  }
})
