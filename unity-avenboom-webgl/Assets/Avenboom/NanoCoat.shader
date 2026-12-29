Shader "Avenboom/NanoCoat" {
Properties {
    _BaseColor("Base",Color)=(1,1,1,1)
    _Metallic("Metallic",Range(0,1))=1
    _Smoothness("Smoothness",Range(0,1))=.8
    _Coat("Clear coat",Range(0,1))=1
    _HexNormal("Detail",2D)="bump" {}
    [HDR] _EmissionColor("Emission",Color)=(0,0,0,0)
    _Arrival("Arrival",Float)=-1
}
SubShader {
Tags { "RenderPipeline"="UniversalPipeline" "RenderType"="Opaque" "Queue"="Geometry" }
Pass {
Tags { "LightMode"="UniversalForwardOnly" }
HLSLPROGRAM
#pragma target 3.5
#pragma vertex CoatVert
#pragma fragment CoatFrag
#define _CLEARCOAT 1
#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
TEXTURE2D(_HexNormal); SAMPLER(sampler_HexNormal);
CBUFFER_START(UnityPerMaterial)
half4 _BaseColor,_EmissionColor;
float _Metallic,_Smoothness,_Coat,_Arrival;
CBUFFER_END
float _NanoAge;
struct CoatIn {float4 pos:POSITION;float3 normal:NORMAL;float4 tangent:TANGENT;float2 uv:TEXCOORD0;};
struct CoatOut {float4 pos:SV_POSITION;float3 world:TEXCOORD0;float3 normal:TEXCOORD1;float4 tangent:TEXCOORD2;float2 uv:TEXCOORD3;};
CoatOut CoatVert(CoatIn input){
    CoatOut o;
    o.world=TransformObjectToWorld(input.pos.xyz);
    o.pos=TransformWorldToHClip(o.world);
    o.normal=normalize(TransformObjectToWorldNormal(input.normal));
    o.tangent=float4(TransformObjectToWorldDir(input.tangent.xyz),input.tangent.w*GetOddNegativeScale());
    o.uv=input.uv;
    return o;
}
half4 CoatFrag(CoatOut i):SV_Target {
    float3 n=normalize(i.normal),v=GetWorldSpaceNormalizeViewDir(i.world);
    float2 normalXY=UnpackNormal(SAMPLE_TEXTURE2D(_HexNormal,sampler_HexNormal,i.uv)).xy;
    n=normalize(n+.43*(normalXY.x*i.tangent.xyz+normalXY.y*cross(n,i.tangent.xyz)*i.tangent.w));
    float rim=pow(1-saturate(dot(n,v)),4);
    half3 seam=0;
    if(_NanoAge<4.2&&_Arrival>0){
        float2 grid=i.uv*13,period=float2(1,1.73205);
        float2 a=(frac(grid/period)-.5)*period,b=(frac(grid/period+.5)-.5)*period;
        float2 cell=dot(a,a)<dot(b,b)?a:b;
        float edge=max(abs(cell.x),dot(abs(cell),float2(.5,.866025)));
        float phase=_NanoAge-_Arrival+.16-.11*sin(i.uv.y*8)-.04*edge;
        clip(phase+.015);
        seam=lerp(half3(.68,.905,1),half3(.97,.976,1),step(.72,frac(grid.y-cell.y)))*
             (1+4*smoothstep(.4,.495,edge))*exp(-abs(phase)*22);
    }
    SurfaceData surface=(SurfaceData)0;
    surface.albedo=_BaseColor.rgb;surface.metallic=_Metallic;surface.smoothness=_Smoothness;
    surface.occlusion=1;surface.alpha=1;surface.normalTS=half3(0,0,1);
    surface.clearCoatMask=_Coat;surface.clearCoatSmoothness=.935;
    surface.emission=_EmissionColor.rgb+seam+rim*half3(.08,.17,.24)*_Coat;
    InputData data=(InputData)0;
    data.positionWS=i.world;data.normalWS=n;data.viewDirectionWS=v;data.bakedGI=SampleSH(n);
    data.normalizedScreenSpaceUV=GetNormalizedScreenSpaceUV(i.pos);data.shadowMask=half4(1,1,1,1);
    return UniversalFragmentPBR(data,surface);
}
ENDHLSL
} } }
