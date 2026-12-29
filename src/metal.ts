import * as T from 'three'
import type {Layer} from './matte'
import {HDRLoader} from 'three/examples/jsm/loaders/HDRLoader.js'
import {SEALED} from './sequence.ts'

// Base coat (sRGB), micro-roughness and clear-coat response.
export const finishes: Record<string,number[]> = {
  Candy:[128/255,21/255,26/255,.20,1], Crimson:[111/255,18/255,23/255,.22,1],
  Ruby:[138/255,23/255,28/255,.18,1], Wine:[91/255,15/255,18/255,.24,1],
  Champagne:[203/255,166/255,79/255,.23,.84], Bronze:[184/255,146/255,66/255,.27,.77],
  Titanium:[138/255,146/255,156/255,.29,.68], Steel:[42/255,45/255,50/255,.34,.53],
  Carbon:[.095,.10,.123,.54,.29], Gap:[.027,.029,.04,.67,.08],
  Arc:[.88,1,1,-1,0], Plasma:[.29,.85,1,-1,0],
}

const vertexShader = /*glsl*/`
  #if defined(ATLAS) || defined(SHELL)
    attribute float panel;
    uniform vec4 transform[PANEL_COUNT],orientation[PANEL_COUNT];
    uniform vec2 radial[PANEL_COUNT];
    vec3 rotatePanel(vec3 v,vec4 q){
      return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v);
    }
  #endif
  attribute vec3 pigment;
  attribute float activation;
  #ifdef SHELL
    attribute float lockTime;
  #endif
  uniform float deployment;
  attribute vec2 finish;
  varying vec3 n, base, p, local;
  varying vec2 coating, atlasUV;
  varying float onset;
  void main(){
    onset=activation;
    vec3 norm=normal;
    vec4 vertex=vec4(position,1.);
    #ifdef SHELL
      // Socket coordinates are constant over each loose bevelled plate.
      // Slide it tangentially, overshoot by 2 mm and seat it as one piece.
      vec2 socket=uv-.5;
      if(onset>=0. && deployment<${SEALED}){
        float d=deployment-lockTime;
        float slide=1.-smoothstep(-.16,.065,d)-.095*sin(3.14159*smoothstep(.01,.14,d));
        vertex.xyz+=vec3(-.028*clamp(socket.x*3.,-1.,1.),.044,.009)*slide;
      }
    #endif
    #if defined(ATLAS) || defined(SHELL)
      int id=int(panel);
      vec4 pose=transform[id],q=orientation[id];
      vertex.xz*=radial[id];
      norm.xz/=radial[id];
      vertex.y*=pose.w;
      norm.y/=pose.w;
      norm=normalize(norm);
      vertex.xyz=rotatePanel(vertex.xyz,q)+pose.xyz;
      norm=rotatePanel(norm,q);
      #ifdef SHELL
        atlasUV=(position.xy+position.z*vec2(.42,.24))*.63;
        base=pigment;coating=finish;
      #else
        atlasUV=uv;
        base=vec3(0.);coating=vec2(0.);
      #endif
    #else
      base=pigment;coating=finish;
      atlasUV=vec2(0.);
    #endif
    n=normalMatrix*norm;
    local=position;
    vec4 view = modelViewMatrix * vertex;
    p = view.xyz;
    gl_Position = projectionMatrix * view;
  }
`

const fragmentShader = /*glsl*/`
  varying vec3 n, base, p, local;
  varying vec2 coating, atlasUV;
  varying float onset;
  uniform vec3 room;
  uniform float direction, live, power, economy, gradientY, temperature, eyePower;
  uniform vec2 beamPos[2];
  uniform sampler2D mirror, studio;
  uniform sampler2D albedo, surface, detail;
  uniform float normalMaps;
  uniform float deployment, detailed;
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
  // GGX microfacet distribution, Smith visibility and Schlick Fresnel.
  vec3 ggx(vec3 N,vec3 V,vec3 L,float r,vec3 f0){
    vec3 H=normalize(L+V);
    float nv=max(dot(N,V),.001),nl=max(dot(N,L),0.);
    float nh=clamp(dot(N,H),0.,1.);
    float a2=r*r*r*r,d=nh*nh*(a2-1.)+1.;
    float D=a2/max(3.14159*d*d,1e-8);
    float smith=.5/max(.001,nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2));
    vec3 F=f0+(1.-f0)*pow(clamp(1.-dot(V,H),0.,1.),5.);
    return D*smith*F*nl;
  }
  vec3 hexCell(vec2 point){
    vec2 tile=vec2(1.,1.73205);
    vec2 a=mod(point,tile)-tile*.5,b=mod(point+tile*.5,tile)-tile*.5;
    vec2 q=dot(a,a)<dot(b,b)?a:b;
    return vec3(q,max(abs(q.x),dot(abs(q),vec2(.5,.866025))));
  }
  void main(){
    vec3 seam=vec3(0.);
    if(onset>=0.&&deployment<${SEALED}){
      // Offset rows of overlapping cells and advancing filaments are in
      // object space, so even unfinished metal stays glued to a bent limb.
      vec2 plane=local.xy+local.z*vec2(.43,.26);
      vec2 grid=plane*47.;
      vec3 hex=hexCell(grid);
      vec2 cell=floor((grid-hex.xy)*4.+.1);
      float r=hash(cell);
      float trail=sin(plane.x*93.+local.z*18.+sin(plane.y*39.)*1.42);
      float edge=deployment-onset+.064*(r-.5)+.023*trail;
      float line=smoothstep(.395,.492,hex.z);
      vec3 energy=mix(vec3(.68,.905,1.),vec3(.97,.976,1.),smoothstep(.68,.96,r));
      // Reveal the live wearer ahead of the advancing edge. Only the
      // narrow moving band carries the dark, interlocking underlayer.
      if(edge<-.105-.034*r)discard;
      if(edge<0.){
        vec3 normalDir=normalize(n);
        float rim=pow(1.-abs(normalDir.z),2.);
        float diffuse=max(0.,dot(normalDir,vec3(-.6,.7,.36)));
        float facet=1.-line;
        vec3 graphite=vec3(.052,.062,.087)+vec3(.12,.146,.175)*diffuse+
          vec3(.14,.13,.13)*rim+vec3(.031)*r*facet;
        float wire=smoothstep(.82,1.,trail);
        float front=smoothstep(-.14,0.,edge);
        graphite+=front*energy*(.25+.55*wire+.83*line)+vec3(.63,.71,.81)*pow(diffuse,6.);
        gl_FragColor=vec4(graphite,1.);
        return;
      }
      seam=energy*(.33+1.68*line)*exp(-edge*19.);
    }
    vec3 paint=base;
    vec2 layer=coating;
    #ifdef ATLAS
      vec3 channels=texture2D(surface,atlasUV).rgb;
      paint=texture2D(albedo,atlasUV).rgb;
      #ifdef HELMET
        float lacquer=smoothstep(.19,.31,paint.r-paint.g);
        float gold=smoothstep(.10,.24,paint.g)*(1.-lacquer);
        paint=mix(paint,vec3(.82,.66,.35),.33*gold);
        paint*=mix(vec3(1.04,1.,.91),vec3(1.,.29,.32),lacquer);
      #else
        paint*=mix(vec3(1.79,1.19,1.17),vec3(1.38,1.21,1.05),smoothstep(.20,.36,paint.g));
      #endif
      layer=vec2(.14+channels.g*.47,.32+.59*channels.b);
      if(channels.r>.09) {
        paint=mix(vec3(.08,.46,.76),vec3(1.,1.26,1.34),smoothstep(.09,.75,channels.r));
        layer.x=-1.;
      }
    #endif
    if(layer.x<0.) {
      #ifdef HELMET
      paint*=eyePower;
      #endif
      gl_FragColor=vec4(mix(vec3(.025,.03,.046),paint,power)+seam,1.);
      return;
    }
    vec3 N=normalize(n);
    vec3 V=normalize(vec3(-p.xy*.115,1.));
    #ifdef FAST
    vec3 refl=reflect(-V,N);
    float light=dot(N,vec3(-.44,.6,.66));
    float strip=smoothstep(.82,.93,abs(refl.x))+.61*smoothstep(.94,.99,refl.y);
    vec3 lit=paint*(.39+.56*max(0.,light)+.18*N.y+.24*room);
    vec3 edges=layer.y*(vec3(.19,.22,.29)*strip+
      vec3(.68,.76,.83)*pow(max(0.,dot(refl,vec3(.52,.39,.76))),52.));
    gl_FragColor=vec4(lit+edges+seam,1.);
    #else
    #if defined(ATLAS) || defined(SHELL)
    if(normalMaps>.5&&economy<.5){
      // Derive the tangent frame from this panel's actual UV chart, including mirrored islands.
      vec3 ax=dFdx(p),ay=dFdy(p);
      vec2 tx=dFdx(atlasUV),ty=dFdy(atlasUV);
      vec3 dx=cross(ay,N),dy=cross(N,ax);
      vec3 tangent=dx*tx.x+dy*ty.x,bitangent=dx*tx.y+dy*ty.y;
      float inv=inversesqrt(max(1e-20,max(dot(tangent,tangent),dot(bitangent,bitangent))));
      vec2 slope=texture2D(detail,atlasUV).xy*2.-1.;
      vec3 micro=hexCell((local.xy+local.zz*.39)*128.);
      slope+=micro.xy*smoothstep(.33,.5,micro.z)*.21;
      N=normalize(N+(tangent*slope.x+bitangent*slope.y)*inv*.47);
    }
    #endif
    vec3 R=reflect(-V,N);
    float nv=clamp(dot(N,V),0.,1.);
    float f=pow(1.-nv,3.6);
    float rough=clamp(layer.x,.09,.83);
    float coat=layer.y;
    if(economy>.5){
      vec3 sky=texture2D(mirror,vec2(.5-.43*R.x,.5+.42*R.y),2.).rgb;
      vec3 l=normalize(vec3(-.54+.23*direction,.78,.68));
      float d=.32+.52*max(.0,dot(N,l))+.23*max(0.,N.x);
      vec3 paintLight=paint*(d+.33*smoothstep(.08,.62,R.y)+sky*.31*live);
      float spec=pow(max(0.,dot(R,l)),42.);
      spec+=.47*smoothstep(.77,.92,abs(R.x));
      spec+=.39*card(R,vec3(.87,.3,.47),vec2(.056,.63),.075);
      spec+=.49*card(R,vec3(-.9,.32,.39),vec2(.13,.55),.085);
      gl_FragColor=vec4(seam+paintLight+vec3(.08,.14,.21)*f+coat*spec*(.42+.49*paint),1.);
      return;
    }
    float grain=hash(floor((local.xy+local.zz*.4)*1340.))-.5;
    float brush=hash(floor(vec2(local.x*24.,local.y*1100.+local.z*690.)))-.5;
    float brushed=step(.25,paint.g);
    float m=rough*.245+.01;
    vec3 key=normalize(vec3(-.69+direction*.91,.85,.58));
    vec3 L=normalize(vec3(.78,.29,.56));
    float light=dot(key,N), fill=dot(L,N);
    float sun=clamp(.9+direction*.5,.35,1.5);
    vec3 white=normalize(room+.42)*1.732+temperature*vec3(.15,.02,-.14);
    float lum=dot(room,vec3(.28,.57,.15));
    float exposure=mix(1.,clamp(.60+lum*.85,.62,1.23),live);
    vec2 uv=vec2(.50-.45*R.x,.5+.47*R.y);
    // Use the reconstructed room, with people excluded, for reflections.
    vec3 cam=texture2D(mirror,uv,rough*4.5).rgb;
    vec3 refl=mix(vec3(.2,.24,.31),cam*white*(1.+gradientY*R.y),live);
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
    env+=vec3(.46,.58,.80)*card(R,vec3(.68,.17,-.84),vec2(.14,.99),m)*1.25;
    env+=vec3(.93,.96,1.)*card(R,vec3(-.7,.18,-.84),vec2(.13,.79),m)*.69;
    env+=white*card(R,vec3(-.86,.50,.3),vec2(.23,.6),m)*(.81-.26*direction);
    env+=white*card(R,vec3(-.5,.33,.66),vec2(.045,.45),m*.7)*(.38-.2*direction);
    env+=vec3(1.,.88,.71)*card(R,vec3(.88,.26,.41),vec2(.075,.6),m)*.45*sun;
    env+=vec3(.54,.68,.89)*card(R,vec3(.14,.6,.78),vec2(.43,.042),m*1.25)*.47;
    env+=vec3(.74,.49,.32)*card(R,vec3(.25,-1.,.25),vec2(.59,.22),m*2.)*.22;
    env+=white*1.4*pow(max(0.,dot(R,key)),mix(120.,20.,rough));
    env+=vec3(.89,.77,.63)*.67*pow(max(0.,dot(R,L)),74.);
    env+=vec3(.29,.38,.51)*f;
    if(detailed>.5){
      vec2 sphere=vec2(.5+atan(R.z,R.x)*.159155,.5+asin(clamp(R.y,-1.,1.))*.31831);
      vec3 radiance=textureLod(studio,sphere,rough*8.).rgb;
      env=.85*env+.78*radiance/(.73+radiance);
    }
    vec3 specTint=mix(vec3(.43)+paint*.42,paint*.71+.18,brushed*.86);
    float lacquerStrength=smoothstep(.12,.37,paint.r-paint.g);
    specTint*=mix(vec3(1.),vec3(1.,.68,.71),lacquerStrength);
    float metallic=mix(.95,.96,brushed);
    vec3 f0=mix(vec3(.04),pow(paint,vec3(2.2)),metallic);
    vec3 gloss=ggx(N,V,key,rough,f0)+coat*ggx(N,V,key,.065,vec3(.04));
    vec3 color=diff+specTint*env*coat*.67+.29*gloss/(.8+gloss);
    float wear=smoothstep(.09,.32,length(fwidth(N)));
    float dust=smoothstep(.38,.5,grain)*max(0.,N.y);
    color+=wear*.05+vec3(.032,.025,.019)*dust;
    color*=1.-.14*(1.-coat)*clamp(1.-nv,0.,1.);
    color+=vec3(.16,.22,.32)*f*max(0.,dot(N,normalize(vec3(.7,.6,-.5))));
    color=mix(color,white*.46,.015);
    float radial=clamp(dot(N,vec3(-.3,.4,.91)),0.,1.);
    color*=.67+.33*radial+.11*smoothstep(.18,.23,R.y);
    color=pow(max(color,vec3(0.)),vec3(1.08));
    color+=.095*vec3(.3,.45,.62)*coat*(1.-radial);
    color+=.15*paint*(1.-brushed)*clamp(N.z,0.,1.);
    color+=.09*paint*brushed;
    color=color/(1.+max(vec3(0.),color-.84)*.65);
    color*=.91+.09*nv;
    color+=vec3(.16,.25,.35)*f*coat;
    color+=coat*(grain*.024+brush*.029*brushed);
    for(int i=0;i<2;i++){
      float d=length(p.xy-beamPos[i]);
      color+=vec3(.14,.57,1.)*beamStrength[i]*coat/(1.+26.*d*d);
    }
    float lumC=dot(color,vec3(.268,.615,.117));
    color=mix(color,vec3(lumC),-.08);
    color=(color-.25)*(1.+.13*abs(gradientY))+.25;
    color*=exposure*(.946+.22*gradientY*N.y);
    color+=vec3(.49,.6,.75)*pow(max(0.,dot(R,normalize(vec3(.4,.128,.84)))),160.)*coat;
    color+=white*card(R,vec3(-.83,.21,.05),vec2(.032,.472),m*.45)*.69*coat;
    gl_FragColor=vec4(color+seam,1.);
    #endif
  }
`

export function makePaint(){
  const surface = document.createElement('canvas')
  surface.width=128
  surface.height=96
  const ctx=surface.getContext('2d',{willReadFrequently:true})!
  const texture=new T.CanvasTexture(surface)
  const uniforms={
    deployment:{value:-1},detailed:{value:0},
    gradientY:{value:0},temperature:{value:0},eyePower:{value:1},
    studio:{value:null as T.Texture|null},normalMaps:{value:0},
    room:{value:new T.Vector3(.5,.48,.45)},
    live:{value:0}, direction:{value:0}, mirror:{value:texture},
    economy:{value:0},power:{value:1},
    beamPos:{value:[new T.Vector2(),new T.Vector2()]},
    beamStrength:{value:[0,0]},
  }
  const material=new T.ShaderMaterial({uniforms,vertexShader,fragmentShader})
  function loadFinish(){
    void new HDRLoader().loadAsync('./surface/studio.hdr')
      .then(hdr=>{
        hdr.wrapS=T.RepeatWrapping
        hdr.generateMipmaps=true
        hdr.minFilter=T.LinearMipmapLinearFilter
        hdr.needsUpdate=true
        uniforms.studio.value=hdr
        uniforms.detailed.value=1
      }).catch(()=>console.warn('Using camera probe only'))
  }
  const probePixels=ctx.createImageData(surface.width,surface.height)
  function probe(input:Layer|null) {
    if(!input) { uniforms.live.value=0;return }
    const {width:w,height:h}=surface
    const rgb=probePixels.data
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=4*(y*w+x)
      const j=4*(Math.floor(y*input.height/h)*input.width+Math.floor(x*input.width/w))
      rgb[i]=input.clean[j];rgb[i+1]=input.clean[j+1];rgb[i+2]=input.clean[j+2];rgb[i+3]=255
    }
    ctx.putImageData(probePixels,0,0)
    let r=0,g=0,b=0,weight=0,dir=0,vertical=0
    for(let j=0;j<h;j+=3) for(let i=0;i<w;i+=3) {
      const x=i/w-.5,y=j/h-.5
      if(x*x+y*y*.67<.11)continue
      const k=(j*w+i)*4
      r+=rgb[k];g+=rgb[k+1];b+=rgb[k+2]
      dir-=x*(rgb[k]+rgb[k+1]+rgb[k+2])
      vertical-=y*(rgb[k]+rgb[k+1]+rgb[k+2])
      weight+=255
    }
    const u=uniforms
    u.room.value.lerp(new T.Vector3(r/weight,g/weight,b/weight),u.live.value?.29:1)
    u.temperature.value=u.room.value.x-u.room.value.z
    u.gradientY.value=T.MathUtils.clamp(vertical*1.65/weight,-.52,.52)
    u.direction.value=T.MathUtils.clamp(dir*3/weight,-1,1)
    u.live.value=1
    texture.needsUpdate=true
  }
  return {material,uniforms,probe,loadFinish}
}
