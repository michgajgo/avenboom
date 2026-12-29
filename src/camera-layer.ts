import * as T from 'three'
import type { Matte } from './matte'

const shader=/*glsl*/`
  varying vec2 uvp;
  uniform sampler2D image, field, plate;
  uniform vec2 grid,crop;
  uniform float coverage, head, neck, reach;
  void main(){
    vec2 uv=vec2(.5)-crop*(uvp-.5);
    vec3 camera=texture2D(image,uv).rgb;
    if(coverage>0.||head>0.){
      vec3 m=texture2D(field,uv).rgb;
      float person=m.b;
      for(int i=0;i<16;i++){
        float a=float(i)*.392699;
        person=max(person,texture2D(field,uv+vec2(cos(a),sin(a))*(i%2==0?7.:3.5)*reach/grid).b);
      }
      float zone=mix(head,coverage,smoothstep(neck-.032,neck+.044,1.-uvp.y));
      float weight=smoothstep(.02,.22,person)*zone;
      if(weight>0.){
        // Show the room, never the wearer. Unknown pixels are zero in the
        // memory, so its coarser levels average only the room around them.
        vec3 room=camera;
        for(int level=9;level>=0;level--){
          vec4 seen=textureLod(plate,uv,float(level));
          room=mix(room,seen.rgb/max(seen.a,.004),smoothstep(.02,.3,seen.a));
        }
        camera=mix(camera,room,weight);
      }
    }
    gl_FragColor=vec4(camera,1.);
  }`

// Remembers every pixel of the room that the wearer is not standing in front of.
const memory=/*glsl*/`
  varying vec2 uvp;
  uniform sampler2D image, field, previous;
  uniform vec2 grid;
  uniform float rate;
  void main(){
    float person=texture2D(field,uvp).b;
    for(int i=0;i<16;i++){
      float a=float(i)*.392699;
      person=max(person,texture2D(field,uvp+vec2(cos(a),sin(a))*(i%2==0?15.:7.)/grid).b);
    }
    float free=1.-smoothstep(.02,.12,person);
    vec4 old=texture2D(previous,uvp);
    vec3 now=texture2D(image,uvp).rgb;
    gl_FragColor=free>.5?vec4(old.a>.5?mix(old.rgb,now,rate):now,1.):old;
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
    plate:{value:null as T.Texture|null},crop:{value:new T.Vector2(1,1)},grid:{value:new T.Vector2(1,1)},coverage:{value:0},head:{value:0},neck:{value:0},reach:{value:1}
  }
  private masked=false
  private fresh=false
  private plates?:T.WebGLRenderTarget[]
  private pass=new T.Scene()
  private flat=new T.OrthographicCamera(-1,1,1,-1,0,1)
  private remember=new T.ShaderMaterial({
    uniforms:{image:{value:this.paired},field:{value:this.field},previous:{value:null as T.Texture|null},grid:this.uniforms.grid,rate:{value:.25}},
    vertexShader:`varying vec2 uvp; void main(){uvp=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:memory,blending:T.NoBlending,depthTest:false,depthWrite:false
  })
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
    this.fresh=!!mask
    if(mask){
      const {width,height,pixels}=mask
      if(width!==this.field.image.width||height!==this.field.image.height)this.field.dispose()
      this.field.image={width,height,data:pixels as Uint8Array<ArrayBuffer>}
      this.field.needsUpdate=true
      this.uniforms.grid.value.set(width,height)
    }
  }
  accumulate(renderer:T.WebGLRenderer){
    if(!this.fresh)return
    this.fresh=false
    const scale=Math.min(1,1280/this.capture.width)
    const w=Math.round(this.capture.width*scale),h=Math.round(this.capture.height*scale)
    if(this.plates&&(this.plates[0].width!==w||this.plates[0].height!==h))this.forget()
    if(!this.plates){
      this.plates=[0,1].map(()=>new T.WebGLRenderTarget(w,h,{depthBuffer:false,generateMipmaps:true,
        minFilter:T.LinearMipmapLinearFilter}))
      for(const target of this.plates){renderer.setRenderTarget(target);renderer.clear()}
    }
    if(!this.pass.children.length)this.pass.add(new T.Mesh(this.mesh.geometry,this.remember))
    const [from,to]=this.plates
    this.remember.uniforms.previous.value=from.texture
    renderer.setRenderTarget(to)
    renderer.render(this.pass,this.flat)
    renderer.setRenderTarget(null)
    this.plates=[to,from]
    this.uniforms.plate.value=to.texture
  }
  // A deliberately captured room is trusted: cover the wearer generously and barely let it drift.
  trust(on:boolean){
    this.uniforms.reach.value=on?2.3:1
    this.remember.uniforms.rate.value=on?.02:.25
  }
  forget(){
    this.plates?.forEach(t=>t.dispose())
    this.plates=undefined
    this.uniforms.plate.value=null
    this.trust(false)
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
    this.forget()
    this.fresh=false
    this.capture.width=1
    this.stream=undefined
    this.mesh.visible=false
  }
}
