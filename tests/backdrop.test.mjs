import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Backdrop} from '../src/backdrop.ts'

globalThis.HTMLVideoElement=class {}

test('only a sustained empty view becomes the fixed backdrop',()=>{
  const frames=[]
  const canvas={getContext:()=>({drawImage:frame=>frames.push(frame)})}
  const photo=new Backdrop({}, {}, canvas)
  const person={width:640,height:480},empty={width:640,height:480}
  photo.toggle(100)
  photo.see(empty,true,5099)
  photo.see(empty,true,5300)
  photo.see(person,false,6100)
  photo.see(empty,true,6200)
  photo.see(empty,true,6600)
  assert.equal(photo.ready,false)
  assert.deepEqual(frames,[])
  photo.see(empty,true,6950)
  assert.equal(photo.ready,true)
  photo.see(person,false,8000)
  photo.see(empty,true,9000)
  assert.deepEqual(frames,[empty])
  photo.toggle(9200)
  assert.equal(photo.ready,false)
  photo.toggle(9500)
  assert.equal(photo.ready,true)
  assert.deepEqual(frames,[empty])
  photo.reset()
  assert.equal(photo.ready,false)
  assert.equal(canvas.width,1)
})
