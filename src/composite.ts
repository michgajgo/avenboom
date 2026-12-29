import * as T from 'three'
import type {Layer} from './matte'

// The texture and mask have the camera's original orientation. Reproduce
// object-fit: cover and the selfie mirror once for all compositing passes.
const vertexShader=`
  uniform vec2 crop;
  varying vec2 sampleUV;
  void main(){
    sampleUV=.5+(.5-uv)*crop;
    gl_Position=vec4(position.xy,0.,1.);
  }
`
const fragmentShader=`
  uniform sampler2D cameraFrame,clean,control;
  uniform float age;
  varying vec2 sampleUV;
  void main(){
    vec2 timing=texture2D(control,sampleUV).rg;
    vec3 live=texture2D(cameraFrame,sampleUV).rgb;
    #ifdef FOREGROUND
      if(timing.g<.008)discard;
      gl_FragColor=vec4(live,timing.g);
    #else
      vec4 repaired=texture2D(clean,sampleUV);
      float onset=timing.r*255./31.;
      float sealed=smoothstep(onset-.07,min(8.1,onset+.26),age);
      gl_FragColor=vec4(mix(live,repaired.rgb,repaired.a*sealed),1.);
    #endif
  }
`

function texture(){
  const map=new T.Texture()
  map.flipY=false
  map.generateMipmaps=false
  map.minFilter=map.magFilter=T.LinearFilter
  return map
}
function field(data:Uint8Array,w:number,h:number,channels:2|4){
  const t=new T.DataTexture(data,w,h,channels===2?T.RGFormat:T.RGBAFormat)
  t.minFilter=t.magFilter=T.LinearFilter
  return t
}

export class Composite {
  private uniforms={
    crop:{value:new T.Vector2(1,1)},age:{value:-1},
    cameraFrame:{value:texture()},
    control:{value:field(new Uint8Array(2),1,1,2)},
    clean:{value:field(new Uint8Array(4),1,1,4)}
  }
  private back:T.Mesh
  private front:T.Mesh
  private source?:ImageBitmap|HTMLCanvasElement
  private aspect=1
  private occlusion=false
  constructor(scene:T.Scene){
    const screen=new T.PlaneGeometry(2,2)
    const pass=(front:boolean)=>{
      const material=new T.ShaderMaterial({vertexShader,fragmentShader,uniforms:this.uniforms,
        transparent:front,depthWrite:false,depthTest:false,defines:front?{FOREGROUND:1}:{}})
      const mesh=new T.Mesh(screen,material)
      mesh.visible=false
      mesh.frustumCulled=false
      mesh.renderOrder=front?100:-100
      scene.add(mesh)
      return mesh
    }
    this.back=pass(false)
    this.front=pass(true)
  }
  accept(frame:ImageBitmap|HTMLCanvasElement,layer:Layer,aspect:number){
    const u=this.uniforms
    const {width,height}=layer
    const old=this.source
    this.source=frame
    this.aspect=aspect
    const cam=u.cameraFrame.value
    const previous=cam.image as ImageBitmap|HTMLCanvasElement|undefined
    if(previous&&(previous.width!==frame.width||previous.height!==frame.height)){
      cam.dispose()
      u.cameraFrame.value=texture()
    }
    if(old&&'close' in old)old.close()
    u.cameraFrame.value.image=frame
    u.cameraFrame.value.needsUpdate=true
    const size=u.clean.value.image
    if(size.width!==width||size.height!==height){
      u.clean.value.dispose()
      u.control.value.dispose()
      u.clean.value=field(layer.clean,width,height,4)
      u.control.value=field(layer.control,width,height,2)
    }else{
      u.clean.value.image.data=layer.clean
      u.control.value.image.data=layer.control
    }
    u.clean.value.needsUpdate=u.control.value.needsUpdate=true
    this.occlusion=layer.occlusion
  }
  show(age:number){
    this.back.visible=!!this.source&&age>=0
    this.front.visible=this.back.visible&&this.occlusion
    this.uniforms.age.value=age
    const ratio=(innerWidth/innerHeight)/this.aspect
    this.uniforms.crop.value.set(Math.min(1,ratio),Math.min(1,1/ratio))
  }
  clear(){
    if(this.source&&'close' in this.source)this.source.close()
    this.source=undefined
    const u=this.uniforms
    u.cameraFrame.value.dispose()
    u.cameraFrame.value=texture()
    u.control.value.dispose()
    u.clean.value.dispose()
    u.control.value=field(new Uint8Array(2),1,1,2)
    u.clean.value=field(new Uint8Array(4),1,1,4)
    this.show(-1)
  }
}
