Shader "Avenboom/CleanPlate" {
SubShader { Tags { "RenderPipeline"="UniversalPipeline" } Pass {
ZTest Always ZWrite Off Cull Off
HLSLPROGRAM
#pragma vertex Vert
#pragma fragment Frag
#pragma target 3.5
#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
#include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"
#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"
TEXTURE2D(_Live); TEXTURE2D(_Plate); TEXTURE2D(_Person);
float4 _VideoRect,_Crop,_Face,_Opening;
float _Active,_Age,_Open,_FaceDepth;
float4 _LightMatch,_Core,_Feet;
// _Person already contains the union of pose capsules and segmentation,
// with immediate attack and a .82 release in the WebGL capture bridge.
float Ring(float2 src,float radius){
    float peak=0;
    [unroll]for(int y=-1;y<=1;y++) [unroll]for(int x=-1;x<=1;x++){
        peak=max(peak,SAMPLE_TEXTURE2D(_Person,sampler_LinearClamp,src+float2(x,y)*radius).r);
    }
    return peak;
}
float Foot(float2 delta){
    float2 q=delta/max(_Core.zw*float2(.31,.062),.001);
    return exp(-dot(q,q)*2);
}
half4 Frag(Varyings input):SV_Target {
    float2 uv=input.texcoord;
    half4 art=SAMPLE_TEXTURE2D_X(_BlitTexture,sampler_LinearClamp,uv);
    if(_Active<.5)return art;
    float2 view=uv;
    #if UNITY_UV_STARTS_AT_TOP
    view.y=1-view.y;
    #endif
    float2 src=(1-view-.5)*_Crop.xy+.5;
    float2 video=src*_VideoRect.xy;
    half3 empty=SAMPLE_TEXTURE2D(_Plate,sampler_LinearClamp,video).rgb;
    empty*=1-.36*smoothstep(2.54,2.97,_Age)*max(Foot(view-_Feet.xy),Foot(view-_Feet.zw));
    float3 tint=1+float3(.18,.02,-.16)*_LightMatch.z;
    art.rgb*=tint*clamp(.8+.4*_LightMatch.x+_LightMatch.y*(view.y-.5),.68,1.31);
    float depth=LinearDepthToEyeDepth(SampleSceneDepth(uv));
    bool occupied=depth<_ProjectionParams.z*.995;
    if(_Age>=4.2&&_Open<=0)return half4(occupied?art.rgb:empty,1);
    float mask=max(Ring(src,.008),Ring(src,.018)*.86);
    float2 q=(view-_Core.xy)/max(_Core.zw,.001);
    float onset=q.y>.48?lerp(2.80,3.85,saturate(q.y-.48)):
        q.y< -1.2?lerp(1.45,2.95,saturate((-q.y-1.2)/2.4)):min(1.75,.05+length(q)*1.08);
    float edge=_Age-onset;
    float coverage=smoothstep(.024,.65,mask)*smoothstep(-.045,.08,edge)*smoothstep(0,.14,_Age);
    half3 raw=SAMPLE_TEXTURE2D(_Live,sampler_LinearClamp,video).rgb;
    half3 bg=lerp(raw,empty,max(coverage,smoothstep(3.85,4.2,_Age)));
    bg+=half3(.24,.71,1)*exp(-abs(edge)*42)*mask*.55*saturate(_Age*8);
    float showFace=(1-smoothstep(.87,1,length((view-_Face.xy)/max(_Face.zw,.0001))))*
        (1-smoothstep(.92,1,length((view-_Opening.xy)/max(_Opening.zw,.0001))))*_Open;
    half3 result=occupied ? art.rgb:bg;
    if(depth>_FaceDepth)result=lerp(result,raw,showFace);
    return half4(result,1);
}
ENDHLSL
} } }
