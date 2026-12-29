Shader "Avenboom/CleanPlate" {
SubShader { Tags { "RenderPipeline"="UniversalPipeline" } Pass {
ZTest Always ZWrite Off Cull Off
HLSLPROGRAM
#pragma vertex Vert
#pragma fragment Frag
#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
#include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"
#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"
TEXTURE2D(_Live); TEXTURE2D(_Plate); TEXTURE2D(_Person);
float4 _VideoRect,_Crop,_Face,_Opening;
float _Active,_Restore,_Open,_FaceDepth;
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
    half3 raw=SAMPLE_TEXTURE2D(_Live,sampler_LinearClamp,video).rgb;
    half3 empty=SAMPLE_TEXTURE2D(_Plate,sampler_LinearClamp,video).rgb;
    float mask=0;
    [unroll]for(int y=-1;y<=1;y++) [unroll]for(int x=-1;x<=1;x++)
        mask=max(mask,SAMPLE_TEXTURE2D(_Person,sampler_LinearClamp,src+float2(x,y)*.005).r);
    half3 bg=lerp(raw,empty,smoothstep(.08,.60,mask)*_Restore);
    float depth=LinearDepthToEyeDepth(SampleSceneDepth(uv));
    float showFace=(1-smoothstep(.87,1,length((view-_Face.xy)/max(_Face.zw,.0001))))*
        (1-smoothstep(.92,1,length((view-_Opening.xy)/max(_Opening.zw,.0001))))*_Open;
    half3 result=depth<_ProjectionParams.z*.995 ? art.rgb:bg;
    if(depth>_FaceDepth)result=lerp(result,raw,showFace);
    return half4(result,1);
}
ENDHLSL
} } }
