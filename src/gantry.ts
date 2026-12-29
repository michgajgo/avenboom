import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js'
import {smooth} from './suit'
import type {Frame} from './rig'

// The Blender master is modelled at 0.405 of the web suit's units, around the same chest origin.
const SCALE=1/.405

export class Gantry{
  private root=new T.Group()
  private parts:{name:string,node:T.Object3D,rest:T.Vector3}[]=[]
  constructor(scene:T.Scene,renderer:T.WebGLRenderer){
    this.root.visible=false
    scene.add(this.root)
    scene.environment=new T.PMREMGenerator(renderer).fromScene(new RoomEnvironment(),.04).texture
    new GLTFLoader().load('./gantry.glb',({scene:model})=>{
      const nodes=new Map(model.children.map(n=>[n.name.replace('G_',''),n]))
      // The side hatches and floor deck would wall off the room, so only the arms appear.
      for(const [name,node] of nodes)if(name.startsWith('Hatch')||name==='Deck'){node.removeFromParent();nodes.delete(name)}
      this.root.add(model)
      model.updateMatrixWorld(true)
      for(const [name,node] of nodes){
        const parent=name.startsWith('Reach')?nodes.get('Boom'+name.slice(5)):
          name.startsWith('Clamp')?nodes.get('Reach'+name.slice(5)):undefined
        parent?.attach(node)
      }
      for(const [name,node] of nodes)this.parts.push({name,node,rest:node.position.clone()})
    },undefined,()=>console.warn('Gantry unavailable'))
  }
  draw(chest:Frame['bones'][string],age:number,t:number){
    this.root.visible=age>0&&age<13.85
    if(!this.root.visible)return
    this.root.position.copy(chest.pos)
    this.root.scale.setScalar(SCALE*chest.scale.x/1.12)
    const approach=smooth(age,.1,1.5)-smooth(age,12.1,13.8)
    const out=1-approach
    for(const {name,node,rest} of this.parts){
      const sign=name.includes('L')?-1:1
      node.position.copy(rest)
      if(name.startsWith('Boom')){node.position.x+=sign*out*.7;node.rotation.z=sign*1.2*out}
      if(name.startsWith('Reach'))node.rotation.y=sign*(.3*out+.14*Math.sin(t*.003)*approach)
      if(name.startsWith('Clamp'))node.rotation.x=.38*Math.cos(t*.004)*approach
    }
  }
}
