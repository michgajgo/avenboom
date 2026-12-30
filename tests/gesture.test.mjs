import {test} from 'node:test'
import assert from 'node:assert/strict'
import {assignHands,classify,Trigger} from '../src/gesture.ts'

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

test('mirrored left and right palms fire and the back of each hand deploys the shield',()=>{
  const left=example(false)
  const right=left.map(p=>({...p,x:1-p.x}))
  assert.equal(classify(left,1,true,'L'),'beam')
  assert.equal(classify(right,1,true,'R'),'beam')
  assert.equal(classify(left,1,true,'R'),'shield')
  assert.equal(classify(right,1,true,'L'),'shield')
})

test('extended fingers select separate attachments',()=>{
  const hand=example(true)
  const open=example(false)
  for(const [mask,mode] of [[1,'blade'],[3,'volley'],[9,'hammer'],[14,'array']]){
    const h=hand.slice()
    for(let i=0;i<4;i++)if((1<<i)&mask){
      for(let j=5+i*4;j<9+i*4;j++)h[j]=open[j]
    }
    h[4]=h[8]
    assert.equal(classify(h,1,true),mode)
  }
})

test('two distinct hand exposures are required; switching effects never emits the old one',()=>{
  const gate=new Trigger()
  assert.equal(gate.update('beam',100),'off')
  for(let i=0;i<10;i++)assert.equal(gate.update('beam',100),'off')
  assert.equal(gate.update('beam',250),'beam')
  assert.equal(gate.update('shield',280),'off')
  assert.equal(gate.update('shield',425),'shield')
  assert.equal(gate.update('shield',1400),'off')
  gate.reset()
  assert.equal(gate.update('burst',1450),'off')
})

test('crossing wrists use handedness; a genuine tie leaves both unassigned',()=>{
  const p=Array.from({length:33},()=>({x:.5,y:.45,z:0,visibility:1}))
  p[11]={...p[11],x:.6};p[12]={...p[12],x:.4}
  const hand=example(false).map(k=>({...k,x:.5+(k.x-.5)*.4,y:.45+(k.y-.67)*.4}))
  assert.deepEqual(assignHands(p,[hand,hand],['R','L'],1),[1,0])
  assert.deepEqual(assignHands(p,[hand,hand],[null,null],1),[-1,-1])
  assert.deepEqual(assignHands(p,[hand.map(k=>({...k,x:k.x+.48}))],['L'],1),[-1,-1])
})

test('a half-open hand and a thumbs-up are neither palm nor fist',()=>{
  const open=example(false)
  const partial=example(true)
  for(let j=5;j<17;j++)partial[j]=open[j]
  assert.equal(classify(partial,1,true,'L'),'off')
  const thumb=example(true)
  thumb[4]={x:.35,y:.41,z:0}
  assert.equal(classify(thumb,1,true,'L'),'off')
})
