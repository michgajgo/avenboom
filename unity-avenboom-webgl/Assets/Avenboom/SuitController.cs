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
    public Part[] parts;public Finish[] materials;public Cue[] cues;
}
[Serializable] public struct Point {public float x,y,z,v;}
[Serializable] public class Frame {public Point[] pose,face,a,b;}
struct Euro {
    Vector3 previous,filtered,velocity;bool ready;
    static float Alpha(float dt,float frequency)=>1/(1+1/(2*Mathf.PI*frequency*dt));
    public Vector3 Sample(Vector3 v,float dt){
        if(!ready){ready=true;previous=filtered=v;}
        velocity=Vector3.Lerp(velocity,(v-previous)/dt,Alpha(dt,1));previous=v;
        return filtered=Vector3.Lerp(filtered,v,Alpha(dt,1.35f+velocity.magnitude*1.7f));
    }
}
public class SuitController:MonoBehaviour {
    public TextAsset manifest;public Material plate,emission,fx;public Camera lens;public ReflectionProbe probe;
    public Rig rig;public PlayableDirector director;
    readonly Dictionary<string,Transform> joint=new(),mesh=new();readonly Dictionary<string,Vector3> rest=new();
    readonly Dictionary<string,float> times=new(); readonly HashSet<string> fired=new();
    readonly Euro[] filters=new Euro[33];readonly Vector3[] pos=new Vector3[33];
    readonly Dictionary<string,LineRenderer> beams=new();readonly Dictionary<string,float> charge=new();
    Texture2D live,clean,mask;Manifest spec;AudioSource audioOut;AudioClip servo,hit,blast;ParticleSystem sparks;
    int status=-2;float aspect=4f/3,t=14,lastSeen=-5,lastTap=-3,lastProbe=-5,shake,shotAt,sequenceSpeed;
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
        status=int.Parse(value);t=status<0?14:0;sequenceSpeed=0;director.Stop();plate.SetFloat("_Active",status>0?1:0);
        AV_Label(status==1?"1.2초 동안 화면 밖으로 비켜 주세요":status<0?"카메라 권한과 연결 상태를 확인한 뒤 다시 시도하세요":"얼굴과 양쪽 어깨를 보여 주세요");
    }
    Vector2 ScreenPoint(Point p)=>new Vector2((.5f-p.x)/crop.x+.5f,(.5f-p.y)/crop.y+.5f);
    Vector3 World(Point p){var q=ScreenPoint(p);return lens.ViewportToWorldPoint(new Vector3(q.x,q.y,4+p.z*2*lens.orthographicSize*lens.aspect/crop.x));}
    static Vector3 Mid(Vector3 a,Vector3 b)=>(a+b)*.5f;
    public void Receive(string json){
        var f=JsonUtility.FromJson<Frame>(json);if(f.pose.Length<33||f.pose[11].v<.48f||f.pose[12].v<.48f)return;
        float dt=Mathf.Clamp(Time.time-lastSeen,.012f,.25f);frame=f;lastSeen=Time.time;
        for(int i=0;i<33;i++)pos[i]=filters[i].Sample(World(f.pose[i]),dt);
        Vector3 shoulder=Mid(pos[11],pos[12]);float scale=Mathf.Clamp(Vector3.Distance(pos[11],pos[12])/.4155f,.24f,6);
        transform.localScale=Vector3.one*scale;transform.position=shoulder;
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
    void Toggle(){if(sequenceSpeed!=0)return;fired.Clear();sequenceSpeed=t>13?-2.8f:1;if(sequenceSpeed>0){director.time=0;director.Play();}}
    public void Cue(string key){
        if(sequenceSpeed<=0||!fired.Add(key))return;
        audioOut.PlayOneShot(key=="Arms"||key=="Visor"||key=="Hatch"?servo:hit,.62f);
        if(times[key]>=2.5f&&times[key]<12){var anchor=key=="Boots"?"BootL":key=="Legs"?"ThighR":key=="Gloves"?"PalmL":key=="Body"?"Pelvis":key=="ArmsLock"?"ShoulderR":key=="Chest"?"Reactor":"Cowl";
            sparks.transform.position=joint[anchor].position;sparks.Emit(32);shake=.045f;}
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
        if(sequenceSpeed>0)t=Mathf.Min(14,(float)director.time);
        if(sequenceSpeed<0)t=Mathf.Max(0,t+Time.deltaTime*sequenceSpeed);
        if(t>=13.99f&&sequenceSpeed>0){sequenceSpeed=0;t=14;director.Stop();}else if(t<=0&&sequenceSpeed<0)sequenceSpeed=0;
        if(sequenceSpeed>0)foreach(var c in spec.cues)if(t>=c.time)Cue(c.id);
        if(Time.time-lastProbe>(Time.smoothDeltaTime>.032f?4:1.4f)){probe.RenderProbe();lastProbe=Time.time;}
        shake=Mathf.MoveTowards(shake,0,Time.deltaTime*.22f);lens.transform.position=home+UnityEngine.Random.insideUnitSphere*shake*.28f;
        float close=Ramp(t,times["Visor"],1.02f);joint["Visor"].localRotation=Quaternion.Euler(90*(1-close),0,0);joint["Jaw"].localRotation=Quaternion.Euler(-18*(1-close),0,0);
        plate.SetFloat("_Restore",Ramp(t,.25f,1));plate.SetFloat("_Open",Tracking&&frame.face.Length>=478?(1-close)*Ramp(t,10.1f,.4f):0);
        emission.SetColor("_EmissionColor",glow*(.08f+Ramp(t,13,.54f)));
        foreach(var p in spec.parts){
            var k=p.id;var obj=mesh[k];float sign=k.Contains("L")?-1:1;
            if(p.stage){
                bool hatch=k.StartsWith("Hatch");bool deck=k=="Deck";
                obj.gameObject.SetActive(status<0||t>0);
                if(hatch)obj.localPosition=rest[k]+Vector3.right*sign*(Ramp(t,0,1.2f)-1)*.55f;
                if(!deck&&!hatch){var arm=joint[k];float approach=Ramp(t,1.1f,1.5f)-Ramp(t,11.8f,1.9f);
                    if(k.StartsWith("Boom"))arm.localRotation=Quaternion.Euler(0,0,sign*75*(1-approach));
                    if(k.StartsWith("Reach"))arm.localRotation=Quaternion.Euler(0,sign*(18*(1-approach)+8*Mathf.Sin(t*3)*approach),0);
                    if(k.StartsWith("Clamp"))arm.localRotation=Quaternion.Euler(22*Mathf.Cos(4*t)*approach,0,0);
                }continue;
            }
            float lockIn=Ramp(t,times[EventFor(k)]-.68f,.68f);
            obj.gameObject.SetActive(lockIn>0||k=="Reactor"&&Tracking);
            Vector3 travel=(k=="Visor"||k=="Cowl"||k=="Jaw")?Vector3.up*.4f:new Vector3(sign*.72f,.05f,-.18f);
            obj.localPosition=rest[k]+(k=="Reactor"?Vector3.zero:joint[k].InverseTransformDirection(transform.TransformDirection(travel))*(1-lockIn));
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
        bool fire=t==14&&(open||status<0&&Input.GetMouseButton(0)&&s==right);charge[s]=fire?Mathf.Min(1,charge[s]+Time.deltaTime*2):0;
        var line=beams[s];line.enabled=charge[s]>.01f;if(!line.enabled)return;
        Vector3 at=palm.TransformPoint(0,-.05f,-.048f);line.SetPosition(0,at);line.SetPosition(1,at-palm.forward*(charge[s]>=1?4:.038f));line.startWidth=line.endWidth=.038f*charge[s]*transform.localScale.x;
        if(charge[s]>=1&&Time.time-shotAt>.6f){shotAt=Time.time;audioOut.PlayOneShot(blast);sparks.transform.position=at;sparks.Emit(18);}
    }
    void OnGUI(){
        float width=Screen.width;GUI.matrix=Matrix4x4.Scale(Vector3.one*Mathf.Clamp(width/900,1,1.5f));width/=GUI.matrix.m00;
        if(status<0&&GUI.Button(new Rect(16,16,124,40),"Camera"))CameraStart();
        if(status<0&&GUI.Button(new Rect(150,16,124,40),t==14?"Suit up demo":"Suit up")){if(t==14)t=0;Toggle();}
        if(status>0&&GUI.Button(new Rect(14,15,112,36),"Recalibrate")){AV_Reset();CameraStatus("1");}
        if(status>=0&&GUI.Button(new Rect(width-86,15,70,36),"Exit")){AV_Stop();CameraStatus("-2");transform.SetPositionAndRotation(Vector3.zero,Quaternion.identity);transform.localScale=Vector3.one;AV_Label("");}
        if(t>13){GUI.color=new Color(.36f,.94f,1,Ramp(t,13,.55f));GUI.Label(new Rect(width-185,62,175,28),$"ARC  {Mathf.RoundToInt(Ramp(t,13,1)*100)}%   /   MK IV");GUI.color=Color.white;}
    }
    void OnDestroy(){AV_Stop();if(emission)emission.SetColor("_EmissionColor",glow);if(plate)plate.SetFloat("_Active",0);}
}
