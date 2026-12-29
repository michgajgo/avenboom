import * as T from 'three'
import type { Matte } from './matte'

const shader=/*glsl*/`
  varying vec2 uvp;
  uniform sampler2D image;
  uniform sampler2D field;
  uniform vec2 grid,crop;
  uniform float coverage, head, neck;
  void main(){
    vec2 uv=vec2(.5)-crop*(uvp-.5);
    vec3 camera=texture2D(image,uv).rgb;
    if(coverage>0.||head>0.){
      vec3 m=texture2D(field,uv).rgb;
      float zone=mix(head,coverage,smoothstep(neck-.032,neck+.044,1.-uvp.y));
      float weight=smoothstep(.001,.04,m.b)*zone;
      if(weight>0.){
        vec2 offset=(m.rg*255.-128.)/grid;
        vec2 outside=uv+offset+normalize(offset+vec2(.00001))*2.45/grid;

        vec3 ambient=texture2D(image,outside).rgb*.4;
        vec2 blur=vec2(.87,1.03)/grid;
        ambient+=texture2D(image,outside+blur).rgb*.15;
        ambient+=texture2D(image,outside-blur).rgb*.15;
        ambient+=texture2D(image,outside+vec2(-blur.x,blur.y)).rgb*.15;
        ambient+=texture2D(image,outside+vec2(blur.x,-blur.y)).rgb*.15;
        // A displacement may land back on the subject near a corner or
        // when the entire frame is foreground. Never restore those pixels.
        if(texture2D(field,outside).b>.001)ambient=vec3(.095,.096,.108);
        camera=mix(camera,ambient,weight);
      }
    }
    gl_FragColor=vec4(camera,1.);
  }`

export class CameraLayer {
  private field=new T.DataTexture(new Uint8Array(4),1,1)
  private texture=new T.Texture()
  private capture=document.createElement('canvas')
  private context=this.capture.getContext('2d',{alpha:false})!
  private paired=new T.CanvasTexture(this.capture)
  private stream?:HTMLVideoElement
  private uniforms={
    image:{value:this.texture},field:{value:this.field},
    crop:{value:new T.Vector2(1,1)},grid:{value:new T.Vector2(1,1)},coverage:{value:0},head:{value:0},neck:{value:0}
  }
  private masked=false
  mesh=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:this.uniforms,vertexShader:`varying vec2 uvp;
      void main(){uvp=uv;gl_Position=vec4(position.xy,.999,1.);}`,fragmentShader:shader,
    depthTest:false,depthWrite:false
  }))
  constructor(){
    this.paired.flipY=false
    this.paired.generateMipmaps=false
    this.paired.minFilter=T.LinearFilter
    this.mesh.frustumCulled=false
    this.mesh.renderOrder=-100
    this.mesh.visible=false
    this.field.minFilter=this.field.magFilter=T.LinearFilter
    this.field.needsUpdate=true
    this.texture.generateMipmaps=false
    this.texture.flipY=false
    this.texture.minFilter=T.LinearFilter
  }
  update(video:HTMLVideoElement,mask?:Matte,snapshot?:ImageBitmap){
    // The video texture advances at camera rate independently of the detector.
    if(this.stream!==video){
      this.stream=video
      this.texture.dispose()
      this.texture=video instanceof HTMLVideoElement?new T.VideoTexture(video):new T.Texture(video)
      this.texture.flipY=false
      this.texture.generateMipmaps=false
      this.texture.minFilter=T.LinearFilter
      this.uniforms.image.value=this.texture
    }
    this.texture.needsUpdate=true
    if(mask){
      const w=snapshot?.width??video.videoWidth,h=snapshot?.height??video.videoHeight
      if(this.capture.width!==w||this.capture.height!==h){
        this.paired.dispose()
        this.capture.width=w
        this.capture.height=h
      }
      this.context.drawImage(snapshot??video,0,0,w,h)
      this.paired.needsUpdate=true
    }
    this.masked=!!mask
    if(mask){
      const {width,height,pixels}=mask
      if(width!==this.field.image.width||height!==this.field.image.height)this.field.dispose()
      this.field.image={width,height,data:pixels as Uint8Array<ArrayBuffer>}
      this.field.needsUpdate=true
      this.uniforms.grid.value.set(width,height)
    }
  }
  set(live:boolean,ratio:number,coverage:number,head:number,neck:number){
    this.mesh.visible=live&&!!this.texture.image
    this.uniforms.crop.value.set(Math.min(1,ratio),Math.min(1,1/ratio))
    this.uniforms.image.value=this.masked&&coverage>0?this.paired:this.texture
    this.uniforms.head.value=this.masked?head:0
    this.uniforms.neck.value=neck
    this.uniforms.coverage.value=this.masked?coverage:0
  }
  release(){
    this.texture.dispose()
    this.paired.dispose()
    this.capture.width=1
    this.stream=undefined
    this.mesh.visible=false
  }
}
