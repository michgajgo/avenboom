using System;
using System.Linq;
using System.IO;
using System.Reflection;
using System.Collections;
using UnityEditor;
using UnityEngine;

// Shader Graph 17 exposes authoring only inside its editor assemblies. Fail the build on API drift.
static class PaintGraph {
    const BindingFlags flags=BindingFlags.Public|BindingFlags.NonPublic|BindingFlags.Instance|BindingFlags.Static;
    static Type TypeOf(string name) => AppDomain.CurrentDomain.GetAssemblies().Select(a=>a.GetType(name)).First(t=>t!=null);
    static Type Graph(string name)=>TypeOf("UnityEditor.ShaderGraph."+name);
    static Type Urp(string name)=>TypeOf("UnityEditor.Rendering.Universal.ShaderGraph."+name);
    public static Shader Create(string file,Color color,float metallic,float smoothness){
        var target=Activator.CreateInstance(Urp("UniversalTarget"),true);
        target.GetType().GetMethod("TrySetActiveSubTarget",flags).Invoke(target,new object[]{Urp("UniversalLitSubTarget")});
        var lit=target.GetType().GetProperty("activeSubTarget",flags).GetValue(target);
        lit.GetType().GetProperty("clearCoat",flags).SetValue(lit,true);
        var graph=Activator.CreateInstance(Graph("GraphData"),true);
        graph.GetType().GetMethod("AddContexts",flags).Invoke(graph,null);
        var init=graph.GetType().GetMethod("InitializeOutputs",flags);
        var args=init.GetParameters();var targets=Array.CreateInstance(args[0].ParameterType.GetElementType(),1);targets.SetValue(target,0);
        string[] names={"Position","Normal","Tangent","BaseColor","Metallic","Smoothness","CoatMask","CoatSmoothness"};
        var descriptors=Array.CreateInstance(args[1].ParameterType.GetElementType(),names.Length);
        for(int i=0;i<names.Length;i++){
            var t=Graph("BlockFields+"+(i<3?"VertexDescription":"SurfaceDescription"));
            descriptors.SetValue(t.GetField(names[i],flags).GetValue(null),i);
        }
        init.Invoke(graph,new object[]{targets,descriptors});
        var block=Graph("BlockNode");var slotMethod=block.GetMethods(flags).First(m=>m.Name=="FindSlot"&&m.IsGenericMethod&&m.GetParameters().Length==1).MakeGenericMethod(Graph("MaterialSlot"));
        var blocks=(IEnumerable)graph.GetType().GetMethods(flags).First(m=>m.Name=="GetNodes"&&m.IsGenericMethod&&m.GetParameters().Length==0).MakeGenericMethod(block).Invoke(graph,null);
        int count=0;
        foreach(object b in blocks){
            int i=Array.IndexOf(names,DescriptorName(block.GetProperty("descriptor",flags).GetValue(b)));
            if(i<3)continue;
            object slot=slotMethod.Invoke(b,new object[]{0});
            object val=i==3?(object)new Vector3(color.r,color.g,color.b):new float[]{metallic,smoothness,1,.895f}[i-4];
            slot.GetType().GetProperty("value",flags).SetValue(slot,val);count++;
        }
        if(count!=5)throw new InvalidDataException("Unexpected URP block layout");
        var text=(string)Graph("Serialization.MultiJson").GetMethod("Serialize",flags).Invoke(null,new[]{graph});
        File.WriteAllText(file,text);AssetDatabase.ImportAsset(file,ImportAssetOptions.ForceSynchronousImport);
        var shader=AssetDatabase.LoadAssetAtPath<Shader>(file);
        if(!shader||ShaderUtil.ShaderHasError(shader))throw new InvalidDataException(file);
        return shader;
    }
    static string DescriptorName(object obj)=>(string)(obj.GetType().GetProperty("name",flags)?.GetValue(obj)??obj.GetType().GetField("name",flags).GetValue(obj));
}
