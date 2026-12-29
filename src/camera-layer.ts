import * as T from 'three'
import type { Matte } from './matte'

const shader=/*glsl*/`
  varying vec2 uvp;
  uniform sampler2D image;
  uniform sampler2D field;
  uniform vec2 grid,crop;
  uniform float coverage;
  void main(){
    vec2 uv=vec2(.5)-crop*(uvp-.5);
    vec3 camera=texture2D(image,uv).rgb;
    if(coverage>0.){
      vec3 m=texture2D(field,uv).rgb;
      float weight=smoothstep(.012,.42,m.b)*coverage;
      if(weight>0.){
        vec2 offset=(m.rg*255.-128.)/grid;
        vec2 outside=uv+offset+normalize(offset+vec2(.00001))*2.45/grid;
        weight*=1.-smoothstep(.12,.26,length(offset*grid)/max(grid.x,grid.y));
        vec3 ambient=texture2D(image,outside).rgb*.4;
        vec2 blur=vec2(.87,1.03)/grid;
        ambient+=texture2D(image,outside+blur).rgb*.15;
        ambient+=texture2D(image,outside-blur).rgb*.15;
        ambient+=texture2D(image,outside+vec2(-blur.x,blur.y)).rgb*.15;
        ambient+=texture2D(image,outside+vec2(blur.x,-blur.y)).rgb*.15;
        camera=mix(camera,ambient,weight);
      }
    }
    gl_FragColor=vec4(camera,1.);
  }`

export class CameraLayer {
  private field=new T.DataTexture(new Uint8Array(4),1,1)
  private texture=new T.Texture()
  private frame?:ImageBitmap
  private uniforms={
    image:{value:this.texture},field:{value:this.field},
    crop:{value:new T.Vector2(1,1)},grid:{value:new T.Vector2(1,1)},coverage:{value:0}
  }
  private masked=false
  private canvas=document.createElement('canvas')
  mesh=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:this.uniforms,vertexShader:`varying vec2 uvp;
      void main(){uvp=uv;gl_Position=vec4(position.xy,.999,1.);}`,fragmentShader:shader,
    depthTest:false,depthWrite:false
  }))
  constructor(){
    this.mesh.frustumCulled=false
    this.mesh.renderOrder=-100
    this.mesh.visible=false
    this.field.minFilter=this.field.magFilter=T.LinearFilter
    this.field.needsUpdate=true
    this.texture.generateMipmaps=false
    this.texture.flipY=false
    this.texture.minFilter=T.LinearFilter
  }
  update(video:HTMLVideoElement,mask?:Matte,input?:ImageBitmap){
    const previous=this.frame
    this.frame=input
    if(!input){
      if(this.canvas.width!==video.videoWidth||this.canvas.height!==video.videoHeight){
        this.canvas.width=video.videoWidth;this.canvas.height=video.videoHeight
      }
      this.canvas.getContext('2d')!.drawImage(video,0,0)
    }
    const source=input??this.canvas
    if(this.texture.image&&(this.texture.image as ImageBitmap).width!==source.width)this.texture.dispose()
    previous?.close()
    this.texture.image=source
    this.texture.needsUpdate=true
    this.masked=!!mask
    if(mask){
      const {width,height,pixels}=mask
      if(width!==this.field.image.width||height!==this.field.image.height)this.field.dispose()
      this.field.image={width,height,data:pixels as Uint8Array<ArrayBuffer>}
      this.field.needsUpdate=true
      this.uniforms.grid.value.set(width,height)
    }
  }
  set(live:boolean,ratio:number,coverage:number){
    this.mesh.visible=live&&!!this.texture.image
    this.uniforms.crop.value.set(Math.min(1,ratio),Math.min(1,1/ratio))
    this.uniforms.coverage.value=this.masked?coverage:0
  }
  release(){
    this.frame?.close()
    this.frame=undefined
    this.texture.image=null
    this.mesh.visible=false
  }
}
