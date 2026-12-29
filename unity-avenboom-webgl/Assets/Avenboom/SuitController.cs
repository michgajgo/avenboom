using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Playables;
using UnityEngine.Animations.Rigging;

[Serializable] public class Manifest {
    [Serializable] public class Part {public string id,mesh,parent;public bool stage;public float[] pivot;}
    [Serializable] public class Finish {public string name,color;public float metallic,roughness,coat,glow;}
    [Serializable] public class Cue {public string id;public float time;}
    public Part[] parts;public Finish[] materials;public Cue[] cues;public float duration,retract;
}
[Serializable] public struct Point {public float x,y,z,v;}
[Serializable] public class Frame {public Point[] pose,face,a,b;}
struct Euro {
    Vector3 previous,filtered,velocity;bool ready;
    static float Alpha(float dt,float frequency)=>1/(1+1/(2*Mathf.PI*frequency*dt));
    public Vector3 Sample(Vector3 v,float dt,float confidence){
        if(!ready){ready=true;previous=filtered=v;}
        float trust=Mathf.InverseLerp(.14f,.76f,confidence);
        velocity=Vector3.Lerp(velocity,Vector3.ClampMagnitude((v-previous)/dt,4)*trust,Alpha(dt,3));previous=v;
        float gain=Alpha(dt,1.25f+velocity.magnitude*13)*trust;
        return filtered=Vector3.Lerp(filtered,v,gain)+velocity*Mathf.Min(dt,.032f)*(1-gain)*.57f;
    }
}
public class SuitController:MonoBehaviour {
    public TextAsset manifest;public Material plate,emission,fx;public Camera lens;public ReflectionProbe probe;
    public Rig rig;public PlayableDirector director;
    readonly Dictionary<string,Transform> joint=new(),mesh=new();readonly Dictionary<string,Vector3> rest=new();
    readonly Dictionary<string,float> times=new(); readonly HashSet<string> fired=new();
    readonly Euro[] filters=new Euro[33+478+42];readonly Vector3[] pos=new Vector3[33];
    readonly Dictionary<string,Vector3> anchors=new(),meshScale=new();
    readonly List<float[]> measurements=new();
    readonly Dictionary<string,float> arrival=new();
    const float Sealed=4.2f;
    bool visorOpen;float lid;
    Vector3 illumination=new(.5f,0,0);
    readonly Dictionary<string,LineRenderer> beams=new();readonly Dictionary<string,float> charge=new();
    Texture2D live,clean,mask;Manifest spec;AudioSource audioOut;AudioClip servo,hit,blast;ParticleSystem sparks;
    int status=-2;float aspect=4f/3,t=Sealed,lastSeen=-5,lastTap=-3,lastProbe=-5,shake,shotAt,sequenceSpeed;
    bool touching;Frame frame;Vector2 crop=Vector2.one;Vector3 home;Color glow;string left="L",right="R";
    bool Tracking=>status==2&&Time.time-lastSeen<.36f;
    #if UNITY_WEBGL && !UNITY_EDITOR
    [DllImport("__Internal")] static extern void AV_Start(string root,IntPtr a,IntPtr b,IntPtr c);
    [DllImport("__Internal")] static extern void AV_Frame();
    [DllImport("__Internal")] static extern void AV_Reset();
    [DllImport("__Internal")] static extern void AV_Stop();
    [DllImport("__Internal")] static extern void AV_Label(string text);
    #else
    static void AV_Frame(){}static void AV_Reset(){}static void AV_Stop(){}static void AV_Label(string text){}
    #endif
    static AudioClip Sound(string name,float hz,float duration,float noise){
        var snd=AudioClip.Create(name,(int)(24000*duration),1,24000,false);var data=new float[snd.samples];
        var random=new System.Random(3);float phase=0,air=0;
        for(int i=0;i<data.Length;i++){
            float x=(float)i/data.Length;phase+=hz*(1.45f-x)*Mathf.PI/12000;air=Mathf.Lerp(air,(float)random.NextDouble()*2-1,.32f);
            data[i]=Mathf.Min(1,x*120)*Mathf.Exp(-4*x)*(.34f*Mathf.Sin(phase)+.16f*Mathf.Sin(phase*2.13f)+noise*air);
        }snd.SetData(data,0);return snd;
    }
    void Start(){
        Application.targetFrameRate=60;spec=JsonUtility.FromJson<Manifest>(manifest.text);home=lens.transform.position;
        foreach(var node in GetComponentsInChildren<Transform>(true))joint[node.name]=node;
        foreach(var p in spec.parts){mesh[p.id]=joint[p.mesh];rest[p.id]=mesh[p.id].localPosition;}
        foreach(var c in spec.cues)times[c.id]=c.time;
        var block=new MaterialPropertyBlock();
        foreach(var p in spec.parts){
            var k=p.id;anchors[k]=joint[k].localPosition;meshScale[k]=mesh[k].localScale;
            if(p.stage)continue;
            string part=k.StartsWith("Inner")?k.Substring(5):k;
            float at=k=="Reactor"?-1:k=="Visor"?4.18f:part.StartsWith("Upper")||part.StartsWith("Shoulder")?.65f:
                part.StartsWith("Thigh")?1.84f:part=="Neck"?3.13f:times[EventFor(part)];
            arrival[k]=at;block.SetFloat("_Arrival",at);mesh[k].GetComponent<Renderer>().SetPropertyBlock(block);
        }
        plate.SetVector("_LightMatch",illumination);
        if(joint["UpperL"].position.x>joint["UpperR"].position.x){left="R";right="L";}
        glow=emission.GetColor("_EmissionColor");audioOut=gameObject.AddComponent<AudioSource>();
        servo=Sound("Hydraulics",390,.75f,.42f);hit=Sound("Lock",92,.38f,.85f);blast=Sound("Repulsor",780,.55f,.56f);
        sparks=new GameObject("Hot chips").AddComponent<ParticleSystem>();sparks.Stop();var main=sparks.main;main.loop=false;main.startLifetime=.31f;main.startSize=.008f;main.startSpeed=1.4f;main.gravityModifier=.32f;main.simulationSpace=ParticleSystemSimulationSpace.World;
        var em=sparks.emission;em.enabled=false;var sh=sparks.shape;sh.shapeType=ParticleSystemShapeType.Sphere;sh.radius=.018f;
        sparks.GetComponent<ParticleSystemRenderer>().material=fx;sparks.GetComponent<ParticleSystemRenderer>().material.color=new Color(6,2,.3f);
        foreach(var s in new[]{"L","R"}){var beam=new GameObject("Repulsor"+s).AddComponent<LineRenderer>();beam.material=fx;beam.material.color=new Color(1,5,9);beam.positionCount=2;beam.enabled=false;beams[s]=beam;charge[s]=0;}
        live=new Texture2D(2048,2048,TextureFormat.RGBA32,false);clean=new Texture2D(2048,2048,TextureFormat.RGBA32,false);mask=new Texture2D(256,256,TextureFormat.R8,false,true);
        foreach(var tex in new[]{live,clean,mask}){tex.wrapMode=TextureWrapMode.Clamp;tex.Apply(false,true);}
        plate.SetTexture("_Live",live);plate.SetTexture("_Plate",clean);plate.SetTexture("_Person",mask);plate.SetFloat("_Active",0);
        AV_Label("카메라로 착용하거나 모형 시연을 선택하세요");Debug.Log("AVENBOOM_READY");
    }
    void CameraStart(){
        #if UNITY_WEBGL && !UNITY_EDITOR
        AV_Stop();status=0;AV_Label("카메라와 인식 모델을 준비하고 있어요");
        AV_Start(Application.streamingAssetsPath,live.GetNativeTexturePtr(),clean.GetNativeTexturePtr(),mask.GetNativeTexturePtr());
        #else
        CameraStatus("-1");
        #endif
    }
    public void VideoSize(string dimensions){var d=dimensions.Split(',');float w=int.Parse(d[0]),h=int.Parse(d[1]);aspect=w/h;plate.SetVector("_VideoRect",new Vector4(w/2048,h/2048,0,0));}
    public void CameraStatus(string value){
        status=int.Parse(value);t=status<0?Sealed:0;sequenceSpeed=0;director.Stop();plate.SetFloat("_Active",status>0?1:0);
        visorOpen=false;lastSeen=-5;lastTap=-3;touching=false;
        if(status!=2){
            measurements.Clear();Array.Clear(filters,0,filters.Length);
            foreach(var p in spec.parts){joint[p.id].localPosition=anchors[p.id];mesh[p.id].localScale=meshScale[p.id];}
        }
        AV_Label(status==1?"1.2초 동안 화면 밖으로 비켜 주세요":status<0?"카메라 권한과 연결 상태를 확인한 뒤 다시 시도하세요":"얼굴과 양쪽 어깨를 보여 주세요");
    }
    Vector2 ScreenPoint(Point p)=>new Vector2((.5f-p.x)/crop.x+.5f,(.5f-p.y)/crop.y+.5f);
    Vector3 World(Point p){var q=ScreenPoint(p);return lens.ViewportToWorldPoint(new Vector3(q.x,q.y,4+p.z*2*lens.orthographicSize*lens.aspect/crop.x));}
    static Vector3 Mid(Vector3 a,Vector3 b)=>(a+b)*.5f;
    public void LightSample(string json){
        var p=JsonUtility.FromJson<Point>(json);
        illumination=Vector3.Lerp(illumination,new Vector3(p.x,p.y,p.z),.4f);
        plate.SetVector("_LightMatch",illumination);
    }
    void Smooth(Point[] points,int offset,int limit,float dt){
        for(int i=0;i<Mathf.Min(limit,points.Length);i++){
            var p=points[i];var v=filters[offset+i].Sample(new Vector3(p.x,p.y,p.z),dt,p.v);
            p.x=v.x;p.y=v.y;p.z=v.z;points[i]=p;
        }
    }
    void Calibrate(float scale,float torso){
        if(Mathf.Min(frame.pose[23].v,frame.pose[24].v)<.78f||
           Mathf.Min(frame.pose[11].v,frame.pose[12].v)<.78f||
           Mathf.Abs(pos[11].x-pos[12].x)<.82f*Vector3.Distance(pos[11],pos[12]))return;
        float Segment(int a,int b,float length){
            float sum=0;int count=0;
            for(int s=0;s<2;s++)if(Mathf.Min(frame.pose[a+s].v,frame.pose[b+s].v)>.5f){sum+=Vector3.Distance(pos[a+s],pos[b+s]);count++;}
            return count>0?sum/(count*length*scale):1;
        }
        float head=frame.face.Length>=478?Vector3.Distance(World(frame.face[234]),World(frame.face[454]))/(.165f*scale):1;
        measurements.Add(new[]{Vector3.Distance(pos[11],pos[12])/(.4155f*scale),torso/(.567f*scale),
            Segment(11,13,.30f),Segment(13,15,.271f),Segment(23,25,.433f),Segment(25,27,.425f),head});
        if(measurements.Count>36)measurements.RemoveAt(0);
        if(measurements.Count<8)return;
        float Median(int col){var values=measurements.ConvertAll(row=>row[col]);values.Sort();int i=values.Count/2;return Mathf.Clamp((values[i]+values[(values.Count-1)/2])*.5f,.93f,1.08f);}
        float width=Median(0),body=Median(1),upper=Median(2),fore=Median(3),thigh=Median(4),shin=Median(5),skull=Median(6);
        foreach(var p in spec.parts){
            if(p.stage)continue;
            string k=p.id;var a=anchors[k];
            if(k.StartsWith("Upper")||k.StartsWith("Thigh"))a.x*=width;
            float length=k.StartsWith("Fore")?upper:k.StartsWith("Palm")?fore:k.StartsWith("Shin")?thigh:k.StartsWith("Boot")?shin:k=="Spine"||k=="Chest"?body:1;
            a.y*=length;joint[k].localPosition=Vector3.Lerp(joint[k].localPosition,a,.09f);
            float pad=k=="Visor"||k=="Jaw"||k=="Cowl"?1.06f*skull:1.06f;
            mesh[k].localScale=Vector3.Lerp(mesh[k].localScale,meshScale[k]*pad,.09f);
        }
    }
    public void Receive(string json){
        var f=JsonUtility.FromJson<Frame>(json);if(f.pose.Length<33||Mathf.Max(f.pose[11].v,f.pose[12].v)<.48f)return;
        float dt=Mathf.Clamp(Time.time-lastSeen,.012f,.25f);frame=f;lastSeen=Time.time;
        Smooth(f.pose,0,33,dt);Smooth(f.face,33,478,dt);
        if(f.a.Length==21&&Vector2.Distance(ScreenPoint(f.a[0]),ScreenPoint(f.pose[16]))<Vector2.Distance(ScreenPoint(f.a[0]),ScreenPoint(f.pose[15])))
            (f.a,f.b)=(f.b,f.a);
        Smooth(f.a,511,21,dt);Smooth(f.b,532,21,dt);
        for(int i=0;i<33;i++)pos[i]=World(f.pose[i]);
        Vector3 shoulder=Mid(pos[11],pos[12]);float torso=Vector3.Distance(shoulder,Mid(pos[23],pos[24]));
        float scale=Mathf.Clamp(Mathf.Lerp(Vector3.Distance(pos[11],pos[12])/.4155f,torso/.567f,f.pose[23].v>.55f?.47f:0),.24f,6);
        Calibrate(scale,torso);
        transform.localScale=Vector3.one*scale;transform.position=shoulder;
        var core=lens.WorldToViewportPoint(joint["Reactor"].position);float span=.4155f*scale/(2*lens.orthographicSize);
        plate.SetVector("_Core",new Vector4(core.x,core.y,span/lens.aspect,span));
        var fl=ScreenPoint(f.pose[29]);var fr=ScreenPoint(f.pose[30]);
        plate.SetVector("_Feet",new Vector4(fl.x,fl.y,fr.x,fr.y));
        Vector3 across=pos[11]-pos[12]; // mirrored webcam: anatomical left appears on viewer's left
        Vector3 up=f.pose[23].v>.4f?shoulder-Mid(pos[23],pos[24]):Vector3.up;
        Vector3 forward=Vector3.Cross(-across,up);
        if(forward.sqrMagnitude>.00001f)transform.rotation=Quaternion.Slerp(transform.rotation,Quaternion.LookRotation(forward,up),1-Mathf.Exp(-dt*13));
        if(f.face.Length>=478){
            var a=ScreenPoint(f.face[234]);var b=ScreenPoint(f.face[454]);var c=ScreenPoint(f.face[10]);var d=ScreenPoint(f.face[152]);
            plate.SetVector("_Face",new Vector4((a.x+b.x)/2,(c.y+d.y)/2,Mathf.Abs(a.x-b.x)*.48f,Mathf.Abs(c.y-d.y)*.48f));
            Vector3 side=World(f.face[454])-World(f.face[234]); if(side.x<0)side=-side;
            var normal=Vector3.Cross(side,World(f.face[10])-World(f.face[152]));
            if(normal.sqrMagnitude>.00001f)joint["Cowl"].rotation=Quaternion.Slerp(joint["Cowl"].rotation,Quaternion.LookRotation(normal,up),.55f);
        }
        Drive(left,11);Drive(right,12);
        var chest=joint["Reactor"].position;bool touch=Vector2.Distance(chest,pos[15])<.11f*scale||Vector2.Distance(chest,pos[16])<.11f*scale;
        if(touch&&!touching)Tap();touching=touch;
    }
    void Drive(string s,int n){
        joint["Palm"+s+"Target"].position=pos[n+4];joint["Fore"+s+"Hint"].position=pos[n+2];
        bool legs=frame.pose[n+16].v>.5f;
        joint["Boot"+s+"Target"].position=legs?pos[n+16]:transform.TransformPoint(new Vector3(s==left?-.096f:.096f,-1.4256f,0));
        joint["Shin"+s+"Hint"].position=legs?pos[n+14]:joint["Boot"+s+"Target"].position+Vector3.back*.2f;
    }
    void Tap(){if(Time.time-lastTap<.55f){Toggle();lastTap=-3;}else lastTap=Time.time;}
    void Toggle(){if(sequenceSpeed!=0)return;visorOpen=false;fired.Clear();sequenceSpeed=t>=Sealed?-Sealed/spec.retract:1;if(sequenceSpeed>0){director.time=0;director.Play();}}
    public void Cue(string key){
        if(sequenceSpeed<=0||!fired.Add(key))return;
        audioOut.PlayOneShot(key=="Arms"||key=="Visor"||key=="Hatch"?servo:hit,.62f);
        if(key=="Ready"){shake=.18f;audioOut.PlayOneShot(blast,.7f);sparks.transform.position=joint["Reactor"].position;sparks.Emit(128);}
        else if(times[key]>=.35f){var anchor=key=="Boots"?"BootL":key=="Legs"?"ThighR":key=="Gloves"?"PalmL":key=="Body"?"Pelvis":key=="ArmsLock"?"ShoulderR":key=="Chest"?"Reactor":"Cowl";
            sparks.transform.position=joint[anchor].position;sparks.Emit(32);}
    }
    static float Ramp(float t,float at,float length)=>Mathf.SmoothStep(0,1,Mathf.Clamp01((t-at)/length));
    string EventFor(string k){
        if(k.StartsWith("Boot"))return "Boots";if(k.StartsWith("Knee")||k.StartsWith("Shin")||k.StartsWith("Thigh"))return "Legs";
        if(k.StartsWith("Palm")||k.StartsWith("Digit"))return "Gloves";
        if(k.StartsWith("Shoulder")||k.StartsWith("Upper")||k.StartsWith("Fore")||k.StartsWith("Elbow"))return "ArmsLock";
        if(k=="Reactor"||k=="Chest"||k.StartsWith("Pectoral"))return "Chest";
        if(k=="Cowl"||k=="Neck"||k=="Jaw"||k=="Visor")return "Helmet";return "Body";
    }
    void Update(){
        crop=new Vector2(Mathf.Min(1,lens.aspect/aspect),Mathf.Min(1,aspect/lens.aspect));plate.SetVector("_Crop",new Vector4(crop.x,crop.y,0,0));
        AV_Frame();rig.weight=Mathf.MoveTowards(rig.weight,Tracking?1:0,Time.deltaTime*6);
        if(status==2)AV_Label(!Tracking?"얼굴과 양쪽 어깨를 보여 주세요":t==0?"가슴의 리액터를 두 번 누르세요":"");
        if((Tracking||status<0)&&Input.GetMouseButtonDown(0)&&Vector2.Distance(Input.mousePosition,lens.WorldToScreenPoint(joint["Reactor"].position))<Screen.height*.11f)Tap();
        if(sequenceSpeed>0)t=Mathf.Min(Sealed,(float)director.time);
        if(sequenceSpeed<0)t=Mathf.Max(0,t+Time.deltaTime*sequenceSpeed);
        if(t>=Sealed-.001f&&sequenceSpeed>0){Cue("Ready");sequenceSpeed=0;t=Sealed;director.Stop();}else if(t<=0&&sequenceSpeed<0)sequenceSpeed=0;
        if(sequenceSpeed>0)foreach(var c in spec.cues)if(t>=c.time)Cue(c.id);
        if(Time.time-lastProbe>(Time.smoothDeltaTime>.032f?4:1.4f)){probe.RenderProbe();lastProbe=Time.time;}
        shake=Mathf.MoveTowards(shake,0,Time.deltaTime);lens.transform.position=home+UnityEngine.Random.insideUnitSphere*shake*.034f;
        lid=t<Sealed?1-Ramp(t,times["Visor"],.35f):Mathf.MoveTowards(lid,visorOpen?1:0,Time.deltaTime/.35f);
        joint["Visor"].localRotation=Quaternion.Euler(90*lid,0,0);joint["Jaw"].localRotation=Quaternion.Euler(-18*lid,0,0);
        Shader.SetGlobalFloat("_NanoAge",t);plate.SetFloat("_Age",t);plate.SetFloat("_Open",Tracking&&frame.face.Length>=478?lid*Ramp(t,2.8f,.4f):0);
        emission.SetColor("_EmissionColor",glow*(.38f+Ramp(t,.02f,.33f)*.62f+shake*6));
        foreach(var p in spec.parts){
            var k=p.id;var obj=mesh[k];float sign=k.Contains("L")?-1:1;
            if(p.stage){
                bool hatch=k.StartsWith("Hatch");bool deck=k=="Deck";
                obj.gameObject.SetActive(status<0);
                if(hatch)obj.localPosition=rest[k]+Vector3.right*sign*(Ramp(t,0,.35f)-1)*.55f;
                if(!deck&&!hatch){var arm=joint[k];float approach=Ramp(t,.15f,.55f)-Ramp(t,3.37f,.8f);
                    if(k.StartsWith("Boom"))arm.localRotation=Quaternion.Euler(0,0,sign*75*(1-approach));
                    if(k.StartsWith("Reach"))arm.localRotation=Quaternion.Euler(0,sign*(18*(1-approach)+8*Mathf.Sin(t*3)*approach),0);
                    if(k.StartsWith("Clamp"))arm.localRotation=Quaternion.Euler(22*Mathf.Cos(4*t)*approach,0,0);
                }continue;
            }
            // Translate the panel once in its own socket, including all submeshes.
            float phase=t-arrival[k];
            float slide=1-Ramp(phase,-.16f,.225f)-.095f*Mathf.Sin(Mathf.PI*Ramp(phase,.01f,.13f));
            obj.localPosition=rest[k]+new Vector3(-.011f*sign,.018f,.004f)*(t>=Sealed?0:slide);
            obj.gameObject.SetActive(k=="Reactor"?Tracking||status<0||t>0:t>arrival[k]-.31f);
        }
    }
    void LateUpdate(){
        var head=lens.WorldToViewportPoint(joint["Cowl"].position);float r=.102f*transform.localScale.x/(lens.orthographicSize*2);
        plate.SetVector("_Opening",new Vector4(head.x,head.y,r/lens.aspect*.82f,r));plate.SetFloat("_FaceDepth",head.z-.068f*transform.localScale.x);
        Hand(left,15);Hand(right,16);
    }
    void Hand(string s,int wrist){
        Point[] hand=null;float best=.16f;bool open=false;
        if(Tracking)foreach(var pts in new[]{frame.a,frame.b})if(pts.Length==21){float dist=Vector2.Distance(ScreenPoint(pts[0]),ScreenPoint(frame.pose[wrist]));if(dist<best){hand=pts;best=dist;}}
        var palm=joint["Palm"+s];if(hand!=null){
            Vector3 finger=World(hand[9])-World(hand[0]);Vector3 normal=Vector3.Cross(World(hand[5])-World(hand[0]),World(hand[17])-World(hand[0]));
            if(normal.z<0)normal=-normal;
            if(finger.magnitude>.001f&&normal.magnitude>.00001f)palm.rotation=Quaternion.Slerp(palm.rotation,Quaternion.LookRotation(normal,-finger),.7f);
            int count=0;for(int j=0;j<5;j++){
                int idx=j==4?4:8+j*4;float bend=Mathf.Clamp01(2.2f-Vector3.Distance(World(hand[idx]),World(hand[0]))/Mathf.Max(.001f,Vector3.Distance(World(hand[idx-3]),World(hand[0]))));
                if(bend<.55f)count++;for(int a=0;a<3;a++)joint[$"Digit{j}{a}{s}"].localRotation=Quaternion.Euler(bend*60,0,0);
            }
            open=count>=4&&frame.pose[wrist].y<frame.pose[wrist-4].y+.12f;
        }
        bool fire=t==Sealed&&(open||status<0&&Input.GetMouseButton(0)&&s==right);charge[s]=fire?Mathf.Min(1,charge[s]+Time.deltaTime*2):0;
        var line=beams[s];line.enabled=charge[s]>.01f;if(!line.enabled)return;
        Vector3 at=palm.TransformPoint(0,-.05f,-.048f);line.SetPosition(0,at);line.SetPosition(1,at-palm.forward*(charge[s]>=1?4:.038f));line.startWidth=line.endWidth=.038f*charge[s]*transform.localScale.x;
        if(charge[s]>=1&&Time.time-shotAt>.6f){shotAt=Time.time;audioOut.PlayOneShot(blast);sparks.transform.position=at;sparks.Emit(18);}
    }
    void OnGUI(){
        float width=Screen.width;GUI.matrix=Matrix4x4.Scale(Vector3.one*Mathf.Clamp(width/900,1,1.5f));width/=GUI.matrix.m00;
        if(status<0&&GUI.Button(new Rect(16,16,124,40),"Camera"))CameraStart();
        if(status<0&&GUI.Button(new Rect(150,16,124,40),t==Sealed?"Suit up demo":"Suit up")){if(t==Sealed)t=0;Toggle();}
        if(status>0&&GUI.Button(new Rect(14,15,112,36),"Recalibrate")){AV_Reset();CameraStatus("1");}
        if(status>=0&&GUI.Button(new Rect(width-86,15,70,36),"Exit")){AV_Stop();CameraStatus("-2");transform.SetPositionAndRotation(Vector3.zero,Quaternion.identity);transform.localScale=Vector3.one;AV_Label("");}
        if(t==Sealed&&GUI.Button(new Rect(14,62,124,40),visorOpen?"Close visor":"Open visor"))visorOpen=!visorOpen;
    }
    void OnDestroy(){AV_Stop();if(emission)emission.SetColor("_EmissionColor",glow);if(plate)plate.SetFloat("_Active",0);}
}
