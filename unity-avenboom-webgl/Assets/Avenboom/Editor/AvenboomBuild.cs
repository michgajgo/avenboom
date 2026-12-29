using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEditor.Build.Reporting;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using UnityEngine.Timeline;
using UnityEngine.Playables;
using UnityEngine.Animations.Rigging;

public static class AvenboomBuild {
    const string path="Assets/Avenboom/Generated/";
    static T Asset<T>(T item,string name) where T:UnityEngine.Object {
        AssetDatabase.CreateAsset(item,path+name);return item;
    }
    static Transform Empty(string name,Transform parent){var t=new GameObject(name).transform;t.SetParent(parent,false);return t;}
    static void Constraint(Transform rig,Transform bones,Dictionary<string,Transform> joints,string root,string mid,string tip){
        var c=Empty(tip+"IK",rig).gameObject.AddComponent<TwoBoneIKConstraint>();
        var d=c.data;d.root=joints[root];d.mid=joints[mid];d.tip=joints[tip];
        d.target=Empty(tip+"Target",bones);d.hint=Empty(mid+"Hint",bones);d.target.position=d.tip.position;d.hint.position=d.mid.position+Vector3.back*.15f;
        d.targetPositionWeight=1;d.hintWeight=1;d.targetRotationWeight=0;c.data=d;
    }
    [MenuItem("Avenboom/Rebuild scene")]
    public static void Setup(){
        AssetDatabase.Refresh();var scene=EditorSceneManager.NewScene(NewSceneSetup.EmptyScene,NewSceneMode.Single);
        var json=AssetDatabase.LoadAssetAtPath<TextAsset>(path+"assembly.json");
        if(!json)throw new FileNotFoundException("Run node unity-avenboom-webgl/prepare.mjs first");
        var spec=JsonUtility.FromJson<Manifest>(json.text);
        var old=AssetDatabase.LoadAssetAtPath<UniversalRenderPipelineAsset>(path+"URP.asset");
        var renderer=AssetDatabase.LoadAssetAtPath<UniversalRendererData>(path+"Renderer.asset");
        if(!renderer)renderer=Asset(ScriptableObject.CreateInstance<UniversalRendererData>(),"Renderer.asset");
        var pipeline=old?old:Asset(UniversalRenderPipelineAsset.Create(renderer),"URP.asset");
        pipeline.supportsHDR=true;pipeline.supportsCameraDepthTexture=true;pipeline.msaaSampleCount=1;
        GraphicsSettings.defaultRenderPipeline=pipeline;QualitySettings.renderPipeline=pipeline;
        var plate=Asset(new Material(Shader.Find("Avenboom/CleanPlate")),"Plate.mat");
        var pass=renderer.rendererFeatures.OfType<FullScreenPassRendererFeature>().FirstOrDefault();
        if(pass==null){pass=ScriptableObject.CreateInstance<FullScreenPassRendererFeature>();pass.name="Restore person";
            AssetDatabase.AddObjectToAsset(pass,renderer);renderer.rendererFeatures.Add(pass);}
        pass.injectionPoint=FullScreenPassRendererFeature.InjectionPoint.BeforeRenderingTransparents;
        pass.requirements=ScriptableRenderPassInput.Depth;pass.fetchColorBuffer=true;pass.passMaterial=plate;pass.Create();
        EditorUtility.SetDirty(pass);EditorUtility.SetDirty(renderer);EditorUtility.SetDirty(pipeline);
        var root=Empty("Avenboom",null);var core=root.gameObject.AddComponent<SuitController>();core.manifest=json;core.plate=plate;
        var cam=Empty("Main Camera",null).gameObject.AddComponent<Camera>();cam.tag="MainCamera";
        cam.orthographic=true;cam.orthographicSize=1.14f;cam.transform.position=new Vector3(0,-.58f,-4);cam.farClipPlane=15;cam.clearFlags=CameraClearFlags.SolidColor;cam.backgroundColor=new Color(.045f,.06f,.085f);
        cam.allowHDR=true;cam.GetUniversalAdditionalCameraData().renderPostProcessing=true;cam.gameObject.AddComponent<AudioListener>();core.lens=cam;
        var volume=Empty("Grade",null).gameObject.AddComponent<Volume>();volume.isGlobal=true;
        var profile=Asset(ScriptableObject.CreateInstance<VolumeProfile>(),"Grade.asset");volume.sharedProfile=profile;
        var bloom=profile.Add<Bloom>(true);bloom.threshold.value=1.1f;bloom.intensity.value=.38f;
        var tone=profile.Add<Tonemapping>(true);tone.mode.value=TonemappingMode.ACES;
        AssetDatabase.AddObjectToAsset(bloom,profile);AssetDatabase.AddObjectToAsset(tone,profile);EditorUtility.SetDirty(profile);
        RenderSettings.ambientMode=AmbientMode.Trilight;RenderSettings.ambientSkyColor=new Color(.68f,.73f,.88f);RenderSettings.ambientEquatorColor=Color.gray;RenderSettings.ambientGroundColor=new Color(.17f,.14f,.13f);
        foreach(var a in new[]{-38f,58f,160f}){
            var light=Empty("Studio",null).gameObject.AddComponent<Light>();light.type=LightType.Directional;light.transform.rotation=Quaternion.Euler(a==58?-18:32,a,0);light.intensity=a<0?2.6f:1.6f;light.color=a<0?new Color(1,.91f,.79f):new Color(.68f,.83f,1);
        }
        core.probe=Empty("Workshop reflection",root).gameObject.AddComponent<ReflectionProbe>();core.probe.mode=ReflectionProbeMode.Realtime;core.probe.refreshMode=ReflectionProbeRefreshMode.ViaScripting;core.probe.resolution=128;core.probe.cullingMask=1<<9;core.probe.size=Vector3.one*7;core.probe.clearFlags=ReflectionProbeClearFlags.SolidColor;core.probe.backgroundColor=new Color(.45f,.5f,.6f);
        var normalImporter=(TextureImporter)AssetImporter.GetAtPath(path+"BrushedNormal.png");normalImporter.textureType=TextureImporterType.NormalMap;normalImporter.SaveAndReimport();
        var mats=new Dictionary<string,Material>();
        foreach(var p in spec.materials){
            ColorUtility.TryParseHtmlString(p.color,out var col);
            var shader=p.coat==1?PaintGraph.Create(path+p.name+"Paint.shadergraph",col,p.metallic,1-p.roughness):Shader.Find("Universal Render Pipeline/Complex Lit");
            var m=Asset(new Material(shader),p.name+".mat");m.name=p.name;
            if(p.coat!=1){m.SetColor("_BaseColor",col);m.SetFloat("_Metallic",p.metallic);m.SetFloat("_Smoothness",1-p.roughness);
                m.SetFloat("_ClearCoat",1);m.EnableKeyword("_CLEARCOAT");m.SetFloat("_ClearCoatMask",p.coat);m.SetFloat("_ClearCoatSmoothness",.89f);
                m.SetTexture("_BumpMap",AssetDatabase.LoadAssetAtPath<Texture2D>(path+"BrushedNormal.png"));m.EnableKeyword("_NORMALMAP");
                if(p.glow>0){m.EnableKeyword("_EMISSION");m.SetColor("_EmissionColor",col.linear*p.glow);}}
            mats[p.name]=m;
        }
        core.emission=mats["Arc"];core.fx=Asset(new Material(Shader.Find("Universal Render Pipeline/Particles/Unlit")),"FX.mat");
        var imp=(ModelImporter)AssetImporter.GetAtPath(path+"Web.fbx");imp.bakeAxisConversion=true;imp.preserveHierarchy=true;imp.importAnimation=false;imp.materialImportMode=ModelImporterMaterialImportMode.ImportStandard;imp.SaveAndReimport();
        var asset=AssetDatabase.LoadAssetAtPath<GameObject>(path+"Web.fbx");var source=UnityEngine.Object.Instantiate(asset);
        var meshes=source.GetComponentsInChildren<MeshRenderer>().ToDictionary(x=>x.name);
        var facing=Quaternion.FromToRotation(Vector3.ProjectOnPlane(meshes["P_Reactor"].transform.position,Vector3.up).normalized,Vector3.back);
        source.transform.rotation=facing*source.transform.rotation;
        var joints=new Dictionary<string,Transform>();
        foreach(var p in spec.parts){var mr=meshes[p.mesh];var pivot=Empty(p.id,root);joints[p.id]=pivot;pivot.position=mr.transform.position;
            mr.transform.SetParent(pivot,true);mr.gameObject.layer=p.stage?9:8;
            mr.sharedMaterials=mr.sharedMaterials.Select(m=>mats[m.name.Split(' ')[0]]).ToArray();}
        foreach(var p in spec.parts)if(p.parent.Length!=0)joints[p.id].SetParent(joints[p.parent],true);
        UnityEngine.Object.DestroyImmediate(source);
        root.gameObject.AddComponent<Animator>();var builder=root.gameObject.AddComponent<RigBuilder>();core.rig=Empty("IK",root).gameObject.AddComponent<Rig>();core.rig.weight=0;
        foreach(var s in new[]{"L","R"}){Constraint(core.rig.transform,root,joints,"Upper"+s,"Fore"+s,"Palm"+s);Constraint(core.rig.transform,root,joints,"Thigh"+s,"Shin"+s,"Boot"+s);}
        builder.layers.Add(new RigLayer(core.rig));
        var timeline=Asset(ScriptableObject.CreateInstance<TimelineAsset>(),"SuitUp.playable");timeline.durationMode=TimelineAsset.DurationMode.FixedLength;timeline.fixedDuration=14;
        var track=timeline.CreateTrack<ClampTrack>(null,"Gantry / clamps / ignition");
        foreach(var cue in spec.cues){var clip=track.CreateClip<ClampClip>();clip.start=cue.time;clip.duration=.08;clip.displayName=cue.id;((ClampClip)clip.asset).cue=cue.id;}
        core.director=root.gameObject.AddComponent<PlayableDirector>();core.director.playOnAwake=false;core.director.playableAsset=timeline;core.director.extrapolationMode=DirectorWrapMode.Hold;core.director.SetGenericBinding(track,core);
        EditorSceneManager.SaveScene(scene,path+"Workshop.unity");EditorBuildSettings.scenes=new[]{new EditorBuildSettingsScene(path+"Workshop.unity",true)};
        PlayerSettings.productName="Avenboom";PlayerSettings.colorSpace=ColorSpace.Linear;PlayerSettings.WebGL.compressionFormat=WebGLCompressionFormat.Brotli;PlayerSettings.WebGL.decompressionFallback=true;
        PlayerSettings.WebGL.initialMemorySize=128;PlayerSettings.WebGL.memoryGrowthMode=WebGLMemoryGrowthMode.Geometric;PlayerSettings.WebGL.maximumMemorySize=768;
        if(Environment.GetEnvironmentVariable("AVENBOOM_ASTC")=="1")EditorUserBuildSettings.webGLBuildSubtarget=WebGLTextureSubtarget.ASTC;
        AssetDatabase.SaveAssets();
    }
    public static void Build(){
        Setup();var result=BuildPipeline.BuildPlayer(new[]{path+"Workshop.unity"},"Builds/WebGL",BuildTarget.WebGL,BuildOptions.None);
        if(result.summary.result!=BuildResult.Succeeded)throw new Exception("WebGL failed: "+result.summary.result);
    }
}
