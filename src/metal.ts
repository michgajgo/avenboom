import * as T from 'three'

// Base coat (sRGB), micro-roughness and clear-coat response.
export const finishes: Record<string,number[]> = {
  Candy:[.59,.027,.046,.18,.93], Crimson:[.52,.026,.049,.23,.82],
  Ruby:[.68,.044,.051,.18,.97], Wine:[.32,.026,.048,.29,.7],
  Champagne:[.89,.64,.35,.31,.78], Bronze:[.65,.36,.13,.34,.59],
  Titanium:[.65,.67,.71,.25,.68], Steel:[.29,.32,.36,.33,.53],
  Carbon:[.095,.10,.123,.54,.29], Gap:[.027,.029,.04,.67,.08],
  Arc:[.88,1,1,-1,0], Plasma:[.29,.85,1,-1,0],
}

const vertexShader = /*glsl*/`
  attribute vec3 pigment;
  attribute vec2 finish;
  varying vec3 n, paint, p, local;
  varying vec2 layer;
  void main(){
    n = normalMatrix * normal;
    paint = pigment; layer = finish; local = position;
    vec4 view = modelViewMatrix * vec4(position,1.);
    p = view.xyz;
    gl_Position = projectionMatrix * view;
  }
`

const fragmentShader = /*glsl*/`
  varying vec3 n, paint, p, local;
  varying vec2 layer;
  uniform vec3 room;
  uniform float direction, live, power, open;
  uniform vec2 beamPos[2];
  uniform sampler2D mirror;
  uniform float beamStrength[2];
  float hash(vec2 p){
    vec3 p3=fract(p.xyx*vec3(.11369,.13787,.16274));
    p3+=dot(p3,p3.yzx+19.19);
    return fract((p3.x+p3.y)*p3.z);
  }
  // Directional lobes stand in for parts of the room behind the phone.
  float card(vec3 r,vec3 axis,vec2 halfSize,float blur) {
    vec3 w=normalize(axis);
    vec3 u=normalize(vec3(w.z,0.,-w.x));
    vec3 v=cross(w,u);
    vec2 q=abs(vec2(dot(r,u),dot(r,v)))-halfSize;
    float d=length(max(q,0.))+min(max(q.x,q.y),0.);
    return (1.-smoothstep(-blur,blur,d))*smoothstep(0.,.27,dot(w,r));
  }
  void main(){
    #ifdef OPEN_COWL
    if(open>.5 && length(vec2(local.x/.208,(local.y-.014)/.262))<1.) discard;
    #endif
    if(layer.x<0.) {
      gl_FragColor=vec4(mix(vec3(.025,.03,.046),paint,power),1.);
      return;
    }
    vec3 N=normalize(n);
    vec3 V=normalize(vec3(-p.xy*.115,1.));
    vec3 R=reflect(-V,N);
    float nv=clamp(dot(N,V),0.,1.);
    float f=pow(1.-nv,3.6);
    float rough=layer.x;
    float coat=layer.y;
    float grain=hash(floor((local.xy+local.zz*.4)*1340.))-.5;
    float brush=hash(floor(vec2(local.x*24.,local.y*1100.+local.z*690.)))-.5;
    float brushed=step(.25,paint.g);
    float m=rough*.245+.01;
    vec3 key=normalize(vec3(-.69+direction*.91,.85,.58));
    vec3 L=normalize(vec3(.78,.29,.56));
    float light=dot(key,N), fill=dot(L,N);
    float sun=clamp(.9+direction*.5,.35,1.5);
    vec3 white=normalize(room+.42)*1.732;
    float lum=dot(room,vec3(.28,.57,.15));
    float exposure=mix(1.,clamp(.60+lum*.85,.62,1.23),live);
    vec2 uv=vec2(.50-.45*R.x,.5+.47*R.y);
    // Video is sampled as an approximate reflection probe. Bias the mip level
    // with surface roughness so no high-frequency camera grain is reflected.
    vec3 cam=texture2D(mirror,uv,rough*4.5).rgb;
    // Avoid repeating a reflection of the subject on every individual plate.
    cam=mix(cam,room*.73,1.-smoothstep(.11,.37,abs(uv.x-.5)));
    vec3 refl=mix(vec3(.2,.24,.31),cam,live);
    vec3 diff=paint*(.21+.44*max(0.,light)+.19*max(0.,fill)+.08*N.y);
    diff+=paint*.38*(smoothstep(-.1,.6,R.y)-.27);
    diff+=paint*refl*.32;
    diff*=.81+.19*white;
    vec3 env=vec3(.04,.045,.06)*smoothstep(-.7,.64,R.y);
    env+=refl*refl*mix(.32,.52,brushed);
    env+=vec3(.09,.106,.144)*pow(max(0.,dot(R,normalize(vec3(.68,.72,.3)))),4.);
    // Broad skylight, left window with mullions, warm reflected floor,
    // cool vertical rim light and smaller hot reflected highlights.
    env+=vec3(.96,.982,1.)*card(R,vec3(.04,1.,-.2),vec2(.69,.18),m*1.55)*.58;
    #ifdef FAST
    env+=vec3(.54,.67,.9)*smoothstep(.80,.93,abs(R.x))*(.55+R.y*.2);
    env+=white*card(R,vec3(-.86,.5,.3),vec2(.21,.6),m)*.75;
    #else
    env+=vec3(.46,.58,.80)*card(R,vec3(.68,.17,-.84),vec2(.14,.99),m)*1.25;
    env+=vec3(.93,.96,1.)*card(R,vec3(-.7,.18,-.84),vec2(.13,.79),m)*.69;
    env+=white*card(R,vec3(-.86,.50,.3),vec2(.23,.6),m)*(.81-.26*direction);
    env+=white*card(R,vec3(-.5,.33,.66),vec2(.045,.45),m*.7)*(.38-.2*direction);
    env+=vec3(1.,.88,.71)*card(R,vec3(.88,.26,.41),vec2(.075,.6),m)*.45*sun;
    env+=vec3(.54,.68,.89)*card(R,vec3(.14,.6,.78),vec2(.43,.042),m*1.25)*.47;
    env+=vec3(.74,.49,.32)*card(R,vec3(.25,-1.,.25),vec2(.59,.22),m*2.)*.22;
    #endif
    env+=white*1.4*pow(max(0.,dot(R,key)),mix(120.,20.,rough));
    env+=vec3(.89,.77,.63)*.67*pow(max(0.,dot(R,L)),74.);
    env+=vec3(.29,.38,.51)*f;
    vec3 specTint=mix(vec3(.56)+paint*.28,paint*.71+.18,brushed*.86);
    vec3 color=diff+specTint*env*coat*.76;
    float radial=clamp(dot(N,vec3(-.3,.4,.91)),0.,1.);
    color*=.67+.33*radial+.11*smoothstep(.18,.23,R.y);
    color=pow(max(color,vec3(0.)),vec3(1.08));
    color+=.095*vec3(.3,.45,.62)*coat*(1.-radial);
    color+=.17*paint*(1.-brushed)*clamp(N.z,0.,1.);
    color+=.09*paint*brushed;
    color=color/(1.+max(vec3(0.),color-.84)*.65);
    color*=.91+.09*nv;
    color+=vec3(.16,.25,.35)*f*coat;
    color+=coat*(grain*.024+brush*.029*brushed);
    for(int i=0;i<2;i++){
      float d=length(p.xy-beamPos[i]);
      color+=vec3(.14,.57,1.)*beamStrength[i]*coat/(1.+26.*d*d);
    }
    color*=exposure*.957;
    gl_FragColor=vec4(color,1.);
  }
`

export function makePaint(){
  const surface = document.createElement('canvas')
  surface.width=128
  surface.height=96
  const ctx=surface.getContext('2d',{willReadFrequently:true})!
  const texture=new T.CanvasTexture(surface)
  const uniforms={
    room:{value:new T.Vector3(.5,.48,.45)},
    live:{value:0}, direction:{value:0}, mirror:{value:texture},
    power:{value:1},open:{value:0},
    beamPos:{value:[new T.Vector2(),new T.Vector2()]},
    beamStrength:{value:[0,0]},
  }
  const material=new T.ShaderMaterial({uniforms,vertexShader,fragmentShader})
  let last=0
  function probe(input:HTMLVideoElement|null, t:number) {
    if(!input) { uniforms.live.value=0;return }
    if(t-last<110||input.readyState<2) return
    last=t
    const {width:w,height:h}=surface
    ctx.drawImage(input,0,0,w,h)
    const rgb=ctx.getImageData(0,0,w,h).data
    let r=0,g=0,b=0,weight=0,dir=0
    for(let j=0;j<h;j+=3) for(let i=0;i<w;i+=3) {
      const x=i/w-.5,y=j/h-.5
      if(x*x+y*y*.67<.11)continue
      const k=(j*w+i)*4
      r+=rgb[k];g+=rgb[k+1];b+=rgb[k+2]
      dir-=x*(rgb[k]+rgb[k+1]+rgb[k+2])
      weight+=255
    }
    const u=uniforms
    u.room.value.lerp(new T.Vector3(r/weight,g/weight,b/weight),.21)
    u.direction.value=T.MathUtils.lerp(u.direction.value,T.MathUtils.clamp(dir*3/weight,-1,1),.2)
    u.live.value=1
    texture.needsUpdate=true
  }
  return {material,uniforms,probe}
}
