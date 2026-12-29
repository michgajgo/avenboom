"""uv run --no-project --with tree-sitter --with tree-sitter-c-sharp python tools/check_engine.py

Requires glslangValidator on PATH. Parse the actual C# and HLSL bodies without
an editor. The prelude supplies URP signatures, not a substitute for a Unity build.
"""
from pathlib import Path
import re
import subprocess
import tempfile
import tree_sitter_c_sharp
from tree_sitter import Language, Parser

assets = Path(__file__).resolve().parents[1]/'unity-avenboom-webgl/Assets'
parser = Parser(Language(tree_sitter_c_sharp.language()))
for script in assets.rglob('*.cs'):
    tree = parser.parse(script.read_bytes())
    if tree.root_node.has_error:
        raise SyntaxError(script)
    print('C# syntax:', script.name)
subprocess.run(['node', '--check'], input=(assets/'Plugins/WebGL/Avenboom.jslib').read_bytes(), check=True)

prelude = '''
#define TEXTURE2D(name) Texture2D name
#define SAMPLER(name) SamplerState name
#define SAMPLE_TEXTURE2D(t,s,uv) t.Sample(s,uv)
#define SAMPLE_TEXTURE2D_X(t,s,uv) t.Sample(s,uv)
#define CBUFFER_START(name) cbuffer name {
#define CBUFFER_END };
struct Varyings { float4 positionCS:SV_POSITION; float2 texcoord:TEXCOORD0; };
float4 _ProjectionParams;
Texture2D _BlitTexture;
SamplerState sampler_LinearClamp;
float LinearDepthToEyeDepth(float z){return z;}
float SampleSceneDepth(float2 uv){return 1;}
float3 TransformObjectToWorld(float3 p){return p;}
float4 TransformWorldToHClip(float3 p){return float4(p,1);}
float3 TransformObjectToWorldNormal(float3 p){return p;}
float3 TransformObjectToWorldDir(float3 p){return p;}
float GetOddNegativeScale(){return 1;}
float3 GetWorldSpaceNormalizeViewDir(float3 p){return p;}
float3 UnpackNormal(float4 p){return p.xyz;}
half3 SampleSH(half3 n){return n;}
float2 GetNormalizedScreenSpaceUV(float4 p){return p.xy;}
struct SurfaceData {half3 albedo,normalTS,emission;half metallic,smoothness,occlusion,alpha,clearCoatMask,clearCoatSmoothness;};
struct InputData {float3 positionWS,normalWS,viewDirectionWS,bakedGI;float2 normalizedScreenSpaceUV;half4 shadowMask;};
half4 UniversalFragmentPBR(InputData i, SurfaceData s){return half4(s.albedo+s.emission,1);}
'''
with tempfile.TemporaryDirectory() as tmp:
    for shader in (assets/'Avenboom').glob('*.shader'):
        source = shader.read_text().split('HLSLPROGRAM')[1].split('ENDHLSL')[0]
        code = Path(tmp)/(shader.stem+'.hlsl')
        code.write_text(prelude+re.sub(r'^#(?:include|pragma).*$', '', source, flags=re.M))
        for stage, entry in re.findall(r'#pragma (vertex|fragment) (\w+)', source):
            if entry == 'Vert':  # provided by Blit.hlsl
                continue
            subprocess.run(['glslangValidator', '-D', '-V', '-S', stage[:4], '-e', entry,
                            '-o', str(Path(tmp)/'check.spv'), str(code)], check=True)
            print('HLSL isolated:', shader.name, entry)
