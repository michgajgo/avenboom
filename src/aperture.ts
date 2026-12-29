import * as T from 'three'
import {smooth,vec,type Part} from './suit'

// Overlapping spiral leaves seated on the outer rim. Each segment turns at
// its own pivot and folds into its recess as the arc chamber powers up.
export class Aperture{
  private vanes=new T.Group()
  constructor(reactor:Part){
    const shape=new T.Shape()
    shape.moveTo(-.107,.014)
    shape.quadraticCurveTo(-.075,.018,-.011,-.03)
    shape.lineTo(.007,.016)
    shape.lineTo(-.005,.047)
    shape.quadraticCurveTo(-.078,.054,-.112,.033)
    shape.closePath()
    const leaf=new T.ExtrudeGeometry(shape,{depth:.003,bevelEnabled:true,bevelThickness:.001,bevelSize:.002,bevelSegments:2})
    const source=reactor.material
    const rgb=[],layer=[]
    for(let i=0;i<leaf.attributes.position.count;i++){
      rgb.push(.38,.055,.072);layer.push(.26,.76)
    }
    leaf.setAttribute('activation',new T.BufferAttribute(new Float32Array(leaf.attributes.position.count).fill(-2),1))
    leaf.setAttribute('pigment',new T.Float32BufferAttribute(rgb,3))
    leaf.setAttribute('finish',new T.Float32BufferAttribute(layer,2))
    for(let i=0;i<14;i++){
      const seg=new T.Mesh(leaf,source)
      this.vanes.add(seg)
    }
    reactor.add(this.vanes)
  }
  spin(t:number){
    this.vanes.visible=t>=0&&t<.97
    if(!this.vanes.visible)return
    const k=.76+.24*smooth(t,.055,.96)
    this.vanes.children.forEach((seg,i)=>{
      const a=i/14*Math.PI*2+.52*k
      seg.position.copy(vec(.131*Math.cos(a),.131*Math.sin(a),.083+.001*i/14))
      seg.rotation.set(.108,.99*k,a+1.17*k,'ZYX')
      seg.scale.set(1-k*.57,1-.7*k,1)
    })
  }
}
