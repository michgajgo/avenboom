"""Mesh-only OpenUSD fallback for distributions built without io_usd."""
import json,sys
from pxr import Usd, UsdGeom, Sdf, UsdShade

stage=Usd.Stage.CreateNew(sys.argv[1])
UsdGeom.SetStageUpAxis(stage,UsdGeom.Tokens.z)
UsdGeom.SetStageMetersPerUnit(stage,1)
root=UsdGeom.Xform.Define(stage,'/Workshop')
stage.SetDefaultPrim(root.GetPrim())
for record in sys.stdin:
    name,offset,points,counts,indices,uv,materials,slots=json.loads(record)
    mesh=UsdGeom.Mesh.Define(stage,'/Workshop/'+name)
    mesh.AddTranslateOp().Set(tuple(offset))
    mesh.CreateSubdivisionSchemeAttr('none')
    mesh.CreatePointsAttr(points)
    mesh.CreateFaceVertexCountsAttr(counts)
    mesh.CreateFaceVertexIndicesAttr(indices)
    UsdGeom.PrimvarsAPI(mesh).CreatePrimvar('st',Sdf.ValueTypeNames.TexCoord2fArray,'faceVarying').Set(uv)
    binding=UsdShade.MaterialBindingAPI.Apply(mesh.GetPrim())
    for i,(color,metal,rough) in enumerate(materials):
        faces=[j for j,k in enumerate(slots) if k==i]
        if not faces: continue
        mat=UsdShade.Material.Define(stage,str(mesh.GetPath())+'/M'+str(i))
        shader=UsdShade.Shader.Define(stage,str(mat.GetPath())+'/Surface')
        shader.CreateIdAttr('UsdPreviewSurface')
        for channel,value,kind in [('diffuseColor',tuple(color),Sdf.ValueTypeNames.Color3f),('metallic',metal,Sdf.ValueTypeNames.Float),('roughness',rough,Sdf.ValueTypeNames.Float)]:
            shader.CreateInput(channel,kind).Set(value)
        mat.CreateSurfaceOutput().ConnectToSource(shader.ConnectableAPI(),'surface')
        subset=binding.CreateMaterialBindSubset('Faces'+str(i),faces)
        UsdShade.MaterialBindingAPI.Apply(subset.GetPrim()).Bind(mat)
stage.GetRootLayer().Save()
