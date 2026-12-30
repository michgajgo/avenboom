import * as T from 'three'
import type {Layer} from './matte'
import type {Frame} from './rig'
import type {Dot} from './vision'
import {SEALED} from './sequence'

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
  uniform sampler2D cameraFrame,clean,control,plate;
  uniform float age,opening,tilt,hasPlate,hold;
  uniform vec4 face,feet,aperture;
  uniform float aspect,roll;
  uniform vec2 shadow;
  varying vec2 sampleUV;
  float ring(float r){
    float m=0.;
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
      if(i!=0||j!=0)m=max(m,texture2D(clean,sampleUV+vec2(float(i),float(j))*r).a);
    }
    return m;
  }
  float contact(vec2 at){
    vec2 q=(sampleUV-at)/max(shadow,vec2(.0001));
    return exp(-dot(q,q)*1.9);
  }
  void main(){
    float closed=smoothstep(3.85,${SEALED},age);
    #ifdef FOREGROUND
      vec2 metric=vec2(aspect,1.);
      vec2 d=(sampleUV-aperture.xy)*metric;
      float c=cos(roll),s=sin(roll);
      vec2 f=mat2(c,-s,s,c)*d/max(vec2(.0001),aperture.zw);
      float a=(1.-smoothstep(.84,1.,length(f)))*opening;
      float other=texture2D(control,sampleUV).g;
      if(max(a,other)<.008)discard;
      c=cos(tilt);s=sin(tilt);
      vec2 src=face.xy+mat2(c,s,-s,c)*(f*face.zw)/metric;
      vec3 skin=texture2D(cameraFrame,src).rgb;
      skin*=1.-.31*smoothstep(.64,1.,length(f));
      gl_FragColor=vec4(mix(skin,texture2D(cameraFrame,sampleUV).rgb,other),max(a,other));
    #else
      vec4 fill=texture2D(clean,sampleUV);
      vec3 room=hasPlate>.5?texture2D(plate,sampleUV).rgb:fill.rgb;
      room*=1.-.39*smoothstep(2.58,2.96,age)*max(contact(feet.xy),contact(feet.zw));
      float nearEdge=max(fill.a,ring(.006));
      float feather=max(ring(.014)*.38,ring(.023)*.14);
      float mask=max(nearEdge,feather);
      float onset=texture2D(control,sampleUV).r*255./60.;
      float edge=age-onset;
      float wipe=smoothstep(-.087,.054,edge)*smoothstep(.035,.70,mask);
      vec3 live=texture2D(cameraFrame,sampleUV).rgb;
      vec3 glow=vec3(.34,.84,1.)*mask*exp(-abs(edge)*43.)*.42*(1.-closed);
      float replace=max(closed*smoothstep(.04,.78,mask),wipe);
      if(hold>.5)replace=hasPlate>.5?1.:smoothstep(.035,.70,mask);
      gl_FragColor=vec4(mix(live,room,replace)+glow*(1.-hold),1.);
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
    hasPlate:{value:0},plate:{value:texture()},opening:{value:0},tilt:{value:0},hold:{value:0},
    aspect:{value:1},roll:{value:0},aperture:{value:new T.Vector4()},
    face:{value:new T.Vector4()},feet:{value:new T.Vector4()},shadow:{value:new T.Vector2()},
    control:{value:field(new Uint8Array(2),1,1,2)},
    clean:{value:field(new Uint8Array(4),1,1,4)}
  }
  private back:T.Mesh
  private front:T.Mesh
  private source?:ImageBitmap|HTMLCanvasElement
  private aspect=1
  private occlusion=false
  private captured=false
  get calibrated(){return !!this.source}
  capture(frame:ImageBitmap|HTMLCanvasElement,aspect:number){
    const canvas=document.createElement('canvas')
    canvas.width=frame.width;canvas.height=frame.height
    canvas.getContext('2d')!.drawImage(frame,0,0)
    if('close' in frame)frame.close()
    this.aspect=aspect
    this.uniforms.plate.value.dispose()
    const map=texture();map.image=canvas;map.needsUpdate=true
    this.uniforms.plate.value=map
    this.captured=true
  }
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
  accept(frame:ImageBitmap|HTMLCanvasElement,layer:Layer,aspect:number,face:Dot[],p:Dot[]){
    const u=this.uniforms
    if(Math.abs(this.aspect-aspect)>.02)this.captured=false
    if(face.length>=468){
      const [a,b,c,d]=[face[234],face[454],face[10],face[152]]
      u.tilt.value=Math.atan2(b.y-a.y,(b.x-a.x)*aspect)
      u.face.value.set((a.x+b.x)*.5,(c.y+d.y)*.5,Math.hypot((b.x-a.x)*aspect,b.y-a.y)*.48,Math.hypot((c.x-d.x)*aspect,c.y-d.y)*.50)
    }else if(p.length>=33&&[0,2,5,7,8].every(i=>(p[i].visibility??1)>.4)){
      // The pose pass still sees eyes and ears between face-mesh samples.
      const a=p[5],b=p[2],nose=p[0]
      const ears=Math.hypot((p[7].x-p[8].x)*aspect,p[7].y-p[8].y)
      const eyes=Math.hypot((a.x-b.x)*aspect,a.y-b.y)
      const radius=Math.max(.48*ears,.97*eyes)
      u.tilt.value=Math.atan2(b.y-a.y,(b.x-a.x)*aspect)
      u.face.value.set((a.x+b.x+nose.x)/3,nose.y-.08*radius,radius,1.27*radius)
    }else u.face.value.set(0,0,0,0)
    if(p.length>=33){
      const size=Math.max(.045,Math.abs(p[23].y-p[11].y)*.29)
      u.feet.value.set(p[29].x,Math.max(p[29].y,p[31].y),p[30].x,Math.max(p[30].y,p[32].y))
      u.shadow.value.set(size/aspect,size*.21)
    }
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
  show(age:number,opening=0,frame?:Frame,hold=false){
    this.back.visible=!!this.source&&age>=0
    const u=this.uniforms
    u.hasPlate.value=Number(this.captured)
    u.hold.value=Number(hold)
    u.opening.value=frame&&u.face.value.z>0?opening:0
    u.aspect.value=this.aspect
    if(frame&&u.opening.value>0){
      const head=frame.bones.Cowl
      const at=new T.Vector3(0,-.032,.176).multiplyScalar(head.scale.x)
        .applyQuaternion(head.q).add(head.pos).multiplyScalar(frame.unit).add(frame.center)
      const x=new T.Vector3(1,0,0).applyQuaternion(head.q)
      const size=frame.unit*head.scale.x
      u.roll.value=Math.atan2(x.y,x.x)
      u.aperture.value.set(.5-at.x/this.aspect,.5-at.y,.18*size*Math.hypot(x.x,x.y),.225*size)
    }
    this.front.visible=this.back.visible&&!hold&&(this.occlusion||u.opening.value>0)
    this.uniforms.age.value=age
    const ratio=(innerWidth/innerHeight)/this.aspect
    this.uniforms.crop.value.set(Math.min(1,ratio),Math.min(1,1/ratio))
  }
  clear(){
    if(this.source&&'close' in this.source)this.source.close()
    this.source=undefined
    this.captured=false
    const u=this.uniforms
    u.plate.value.dispose();u.plate.value=texture()
    u.cameraFrame.value.dispose()
    u.cameraFrame.value=texture()
    u.control.value.dispose()
    u.clean.value.dispose()
    u.control.value=field(new Uint8Array(2),1,1,2)
    u.clean.value=field(new Uint8Array(4),1,1,4)
    this.show(-1)
  }
}
