using System.IO;
using UnityEditor;
using UnityEngine;

// Explicit shader contract instead of reflection into Shader Graph's private block layout.
static class PaintGraph {
    public static Material Create(Manifest.Finish finish, Texture2D detail){
        var shader=Shader.Find("Avenboom/NanoCoat");
        if(!shader||ShaderUtil.ShaderHasError(shader)||!detail)throw new InvalidDataException("NanoCoat / HexNormal");
        if(!ColorUtility.TryParseHtmlString(finish.color,out var color))throw new InvalidDataException(finish.name);
        var m=new Material(shader){name=finish.name};
        m.SetColor("_BaseColor",color);
        m.SetFloat("_Metallic",finish.metallic);m.SetFloat("_Smoothness",1-finish.roughness);
        m.SetFloat("_Coat",finish.coat);m.SetTexture("_HexNormal",detail);
        m.SetColor("_EmissionColor",color.linear*finish.glow);
        return m;
    }
}
