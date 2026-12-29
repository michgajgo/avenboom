import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

for(const file of ['mark-iv','mark-iv-hd'])test(file+' web model has a separate pivot for each independently tracked piece',()=>{
  const buf=readFileSync('public/'+file+'.glb')
  assert.equal(buf.toString('ascii',0,4),'glTF')
  assert.equal(buf.readUInt32LE(8),buf.length)
  const model=JSON.parse(buf.toString('utf8',20,20+buf.readUInt32LE(12)))
  const names=model.nodes.filter(n=>n.children).map(n=>n.name)
  const required=['Chest','Reactor','Neck','Cowl','Visor','Spine','Pelvis','Abs0','Abs1','Abs2','Abs3','Digit']
  for(const arm of ['L','R']){
    for(const part of ['Shoulder','Pectoral','Upper','Elbow','Fore','Palm','Thigh','Knee','Shin','Boot'])required.push(part+arm)
  }
  assert.deepEqual(names.sort(),required.sort())
  assert.equal(model.buffers.length,1)
  assert.equal(model.buffers[0].uri,undefined)
})
