"""Build the suit-up level and sequence in the UE 5.5 editor (Tools > Execute Python Script).

Input: Workshop.fbx and assembly.json in <project>/SourceArt. Running again rebuilds everything.
NOT YET RUN in an Unreal editor.
"""
import json
from pathlib import Path
import unreal

project = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()))
source = project.parent / 'blender' / 'exports'
if not (source/'assembly.json').exists():
    source = project / 'SourceArt'
spec = json.loads((source / 'assembly.json').read_text(encoding='utf-8'))
ROOT = '/Game/Avenboom'
FPS, SECONDS = 60, float(spec['duration'])
END = round(FPS * SECONDS)
if END != 252 or len(spec['reference']) != 15:
    raise RuntimeError('Use the 4.2 second Blender master')
tools = unreal.AssetToolsHelpers.get_asset_tools()
library = unreal.EditorAssetLibrary
edit = unreal.MaterialEditingLibrary
actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
levels = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)


def fresh(name, cls, factory):
    path = f'{ROOT}/{name}'
    if library.does_asset_exist(path):
        library.delete_asset(path)
    return tools.create_asset(name, ROOT, cls, factory)


def clock(sequence):
    mpc = fresh('MPC_Nano', unreal.MaterialParameterCollection, unreal.MaterialParameterCollectionFactoryNew())
    curves = {'Age': [(0, 0), (.35, .35), (1.75, 1.75), (2.95, 2.95), (3.85, 3.85), (4.2, 4.2)],
              'Power': [(0, 0), (.12, 5), (.35, 1), (4.04, 1), (4.13, 4), (4.2, 1)],
              'Eyes': [(0, 0), (4.04, 0), (4.15, 1.6), (4.2, 1)]}
    values = []
    for name, keys in curves.items():
        scalar = unreal.CollectionScalarParameter()
        scalar.set_editor_property('parameter_name', name)
        scalar.set_editor_property('default_value', keys[-1][1])
        values.append(scalar)
    mpc.set_editor_property('scalar_parameters', values)
    track = sequence.add_track(unreal.MovieSceneMaterialParameterCollectionTrack)
    track.set_editor_property('mpc', mpc)
    section = track.add_section()
    section.set_range(0, END)
    rate = sequence.get_tick_resolution()
    for name, keys in curves.items():
        for sec, value in keys:
            tick = round(sec * rate.numerator / rate.denominator)
            section.add_scalar_parameter_key(name, unreal.FrameNumber(tick), float(value))
    return mpc


HEX = '''
float2 grid=UV*16.0, period=float2(1,1.73205);
float2 a=(frac(grid/period)-.5)*period,b=(frac(grid/period+.5)-.5)*period;
float2 cell=dot(a,a)<dot(b,b)?a:b;
float border=smoothstep(.398,.49,max(abs(cell.x),dot(abs(cell),float2(.5,.866025))));
float d=Age-Arrival+.13-.095*sin(UV.y*9)-.028*border;
float front=Arrival>0&&Age<4.2?exp(-abs(d)*20):0;
'''


def master(mpc, inner=False):
    mat = fresh('M_Carbon' if inner else 'M_ClearCoat', unreal.Material, unreal.MaterialFactoryNew())
    # UE clear coat and subsurface are distinct shading models. Only the liner scatters.
    mat.set_editor_property('shading_model', unreal.MaterialShadingModel.MSM_SUBSURFACE if inner else unreal.MaterialShadingModel.MSM_CLEAR_COAT)
    mat.set_editor_property('blend_mode', unreal.BlendMode.BLEND_MASKED)
    prop = unreal.MaterialProperty
    def node(cls, x, y, **props):
        item = edit.create_material_expression(mat, cls, x, y)
        for key, val in props.items():
            item.set_editor_property(key, val)
        return item
    def connect(item, target):
        if not edit.connect_material_property(item, '', target):
            raise RuntimeError(str(target))
    def scalar(name, default, y):
        return node(unreal.MaterialExpressionScalarParameter, -1000, y, parameter_name=name, default_value=default)
    def custom(y, code, sources, output=unreal.CustomMaterialOutputType.CMOT_FLOAT3):
        inputs = []
        for key in sources:
            pin = unreal.CustomInput()
            pin.set_editor_property('input_name', key)
            inputs.append(pin)
        expr = node(unreal.MaterialExpressionCustom, -440, y, inputs=inputs, code=HEX+code, output_type=output)
        for key, upstream in sources.items():
            if not edit.connect_material_expressions(upstream, '', expr, key):
                raise RuntimeError('Cannot connect '+key)
        return expr
    color = node(unreal.MaterialExpressionVectorParameter, -950, -730, parameter_name='Paint',
                 default_value=unreal.LinearColor(.25,.01,.015,1))
    connect(color, prop.MP_BASE_COLOR)
    connect(scalar('Metal',.95,-570),prop.MP_METALLIC)
    connect(scalar('Rough',.20,-400),prop.MP_ROUGHNESS)
    if inner:
        connect(node(unreal.MaterialExpressionConstant3Vector,-540,-230,constant=unreal.LinearColor(.008,.013,.021,1)),prop.MP_SUBSURFACE_COLOR)
    else:
        connect(scalar('Coat',1.,-230),prop.MP_CUSTOM_DATA0)
        connect(scalar('CoatRough',.065,-85),prop.MP_CUSTOM_DATA1)
        connect(scalar('Brush',.32,-910),prop.MP_ANISOTROPY)
    channels = {k:node(unreal.MaterialExpressionCollectionParameter,-1200,500+i*160,
                       collection=mpc,parameter_name=k) for i,k in enumerate(('Age','Power','Eyes'))}
    common = dict(Age=channels['Age'], UV=node(unreal.MaterialExpressionTextureCoordinate,-1160,65),
                  Arrival=scalar('Arrival',-1.,255))
    connect(custom(80,'return Arrival<=0||Age>=4.2?1.0:step(-.025,d);',common,
                   unreal.CustomMaterialOutputType.CMOT_FLOAT1),prop.MP_OPACITY_MASK)
    # All vertices in a panel share one translation in centimetres.
    latch = '''
float phase=Age-Arrival;
float slide=1-smoothstep(-.16,.065,phase)-.095*sin(3.14159*smoothstep(.01,.14,phase));
return (Arrival<=0||Age>=4.2)?float3(0,0,0):float3(0,.36,1.78)*slide;
'''
    connect(custom(390,latch,common),prop.MP_WORLD_POSITION_OFFSET)
    connect(custom(580,'return normalize(float3(cell*.14*border,1.));',common),prop.MP_NORMAL)
    emissive = '''
float3 energy=lerp(float3(.68,.905,1),float3(.97,.976,1),step(.7,frac(grid.y-cell.y)));
return front*energy*(.45+5*border)+Fresnel*float3(.045,.09,.13)+Paint.rgb*Glow*lerp(Power,Eyes,IsEye);
'''
    connect(custom(820,emissive,dict(**common,Paint=color,Glow=scalar('Glow',0.,1270),IsEye=scalar('IsEye',0.,1450),
            Power=channels['Power'],Eyes=channels['Eyes'],Fresnel=node(unreal.MaterialExpressionFresnel,-890,1670))),prop.MP_EMISSIVE_COLOR)
    edit.recompile_material(mat)
    return mat


def instance(parent, finish, arrival, eyes):
    name = 'MI_{}_{}_{}'.format(finish['name'],round((arrival+1)*100),int(eyes))
    mat = fresh(name, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    edit.set_material_instance_parent(mat,parent)
    rgb = [c/255 for c in bytes.fromhex(finish['color'][1:])]
    linear = [c/12.92 if c<=.04045 else ((c+.055)/1.055)**2.4 for c in rgb]
    edit.set_material_instance_vector_parameter_value(mat,'Paint',unreal.LinearColor(*linear,1))
    values = {'Metal':finish['metallic'],'Rough':finish['roughness'],'Glow':finish['glow']*3,
              'Arrival':arrival,'IsEye':float(eyes)}
    if finish['name']!='Carbon': values['Coat']=finish['coat']
    for key,value in values.items():
        edit.set_material_instance_scalar_parameter_value(mat,key,float(value))
    edit.update_material_instance(mat)
    return mat


def import_meshes():
    options = unreal.FbxImportUI()
    options.set_editor_property('import_mesh', True)
    options.set_editor_property('import_as_skeletal', False)
    options.set_editor_property('import_materials', True)
    options.set_editor_property('import_textures', False)
    options.set_editor_property('mesh_type_to_import', unreal.FBXImportType.FBXIT_STATIC_MESH)
    data = options.get_editor_property('static_mesh_import_data')
    data.set_editor_property('combine_meshes', False)
    # Parts keep their assembled position, so an actor at the origin is "locked on".
    data.set_editor_property('transform_vertex_to_absolute', True)
    task = unreal.AssetImportTask()
    task.set_editor_property('filename', str(source / 'Workshop.fbx'))
    task.set_editor_property('destination_path', ROOT + '/Meshes')
    task.set_editor_property('automated', True)
    task.set_editor_property('replace_existing', True)
    task.set_editor_property('save', True)
    task.set_editor_property('options', options)
    tools.import_asset_tasks([task])
    loaded = [library.load_asset(p) for p in library.list_assets(ROOT + '/Meshes')]
    meshes = [a for a in loaded if isinstance(a, unreal.StaticMesh)]
    found = {}
    for part in spec['parts']:
        match = [m for m in meshes if m.get_name() == part['mesh'] or m.get_name().endswith('_' + part['mesh'])]
        if len(match) != 1:
            raise RuntimeError(f"{part['mesh']}: expected one imported mesh, got {len(match)}")
        found[part['id']] = match[0]
    return found


def event_for(name):
    name = name.removeprefix('Inner')
    if name == 'Visor': return 'Ready'
    if name.startswith(('Upper','Shoulder')): return 'Arms'
    if name.startswith('Boot'):
        return 'Boots'
    if name.startswith(('Knee', 'Shin', 'Thigh')):
        return 'Legs'
    if name.startswith(('Palm', 'Digit')):
        return 'Gloves'
    if name.startswith(('Shoulder', 'Upper', 'Fore', 'Elbow')):
        return 'ArmsLock'
    if name.startswith('Pectoral') or name in ('Reactor', 'Chest'):
        return 'Chest'
    if name in ('Cowl', 'Neck', 'Jaw', 'Visor'):
        return 'Helmet'
    return 'Body'


def transform_keys(sequence, actor, keys):
    """keys: [(seconds, (x, y, z))]"""
    binding = sequence.add_possessable(actor)
    section = binding.add_track(unreal.MovieScene3DTransformTrack).add_section()
    section.set_range(0, END)
    channels = section.get_all_channels()
    for seconds, location in keys:
        for axis in range(3):
            channels[axis].add_key(unreal.FrameNumber(round(seconds * FPS)), float(location[axis]))
    return binding


def build():
    if library.does_asset_exist(ROOT + '/L_Workshop'):
        levels.load_level(ROOT + '/L_Workshop')
        actors.destroy_actors([a for a in actors.get_all_level_actors() if 'AvenboomGenerated' in map(str,a.tags)])
    else:
        levels.new_level(ROOT + '/L_Workshop')
    existing = set(actors.get_all_level_actors())
    meshes = import_meshes()
    palette = {f['name']: f for f in spec['materials']}
    materials = {}
    sequence = fresh('LS_SuitUp', unreal.LevelSequence, unreal.LevelSequenceFactoryNew())
    sequence.set_display_rate(unreal.FrameRate(FPS, 1))
    sequence.set_playback_start(0)
    sequence.set_playback_end(END)
    collection = clock(sequence)
    coat, liner = master(collection), master(collection,True)
    cues = {c['id']: c['time'] for c in spec['cues']}

    for part in spec['parts']:
        name, mesh = part['id'], meshes[part['id']]
        lock = -1 if part['stage'] or name=='Reactor' else cues[event_for(name)]
        eyes = name in ('Cowl','Visor')
        actor = actors.spawn_actor_from_object(mesh, unreal.Vector(0, 0, 0))
        for index, slot in enumerate(mesh.static_materials):
            key = str(slot.material_slot_name).split('.')[0].split('_')[0]
            if key not in palette: raise RuntimeError('Unknown material '+str(slot.material_slot_name))
            group = (key,lock,eyes)
            if group not in materials:
                materials[group]=instance(liner if key=='Carbon' else coat,palette[key],lock,eyes)
            actor.static_mesh_component.set_material(index,materials[group])
        actor.set_actor_label(name)
        actor.static_mesh_component.set_mobility(unreal.ComponentMobility.MOVABLE)
        if part['stage'] or lock<0: continue
        side = -1 if name.endswith('L') else 1
        away = (0, 12, 9) if name=='Visor' else (side*3,1,1)
        transform_keys(sequence, actor, [(0, away), (max(.01, lock-.35), away),
                                       (lock-.05,(0,-.24,0)), (lock,(0,0,0))])

    # Blender metres, front -Y  ->  Unreal centimetres, front +Y.
    target = unreal.Vector(0, 0, -55)
    camera = actors.spawn_actor_from_class(unreal.CineCameraActor, unreal.Vector(90, 420, -20))
    lens = camera.get_cine_camera_component()
    lens.set_editor_property('current_focal_length', 50)
    focus = lens.get_editor_property('focus_settings')
    focus.set_editor_property('focus_method', unreal.CameraFocusMethod.DISABLE)
    lens.set_editor_property('focus_settings', focus)
    camera.set_actor_rotation(unreal.MathLibrary.find_look_at_rotation(camera.get_actor_location(), target), False)
    shots=[(0,(37,185,-10)),(.35,(58,240,-14)),(1.75,(94,482,-32)),(2.95,(47,537,-47)),
           (3.85,(17,245,-4)),(4.1,(12,195,2)),(4.14,(12.7,193,2.4)),(4.2,(12,191,2))]
    moving = transform_keys(sequence,camera,shots)
    for seconds, location in shots:
        target = unreal.Vector(0,0,-55 if 1.7<=seconds<=3 else 9 if seconds>3 else -12)
        rotation = unreal.MathLibrary.find_look_at_rotation(unreal.Vector(*location), target)
        channels = moving.get_tracks()[0].get_sections()[0].get_all_channels()
        for axis, value in enumerate((rotation.roll, rotation.pitch, rotation.yaw)):
            channels[3 + axis].add_key(unreal.FrameNumber(round(seconds * FPS)), value)
    cut = sequence.add_track(unreal.MovieSceneCameraCutTrack).add_section()
    cut.set_range(0, END)
    cut.set_camera_binding_id(sequence.get_binding_id(moving))

    for location, color, intensity in [((-180, 180, 120), (1, .83, .68), 60), ((180, 80, 60), (.72, .83, 1), 45),
                                       ((0, -170, 90), (.3, .62, 1), 70)]:
        light = actors.spawn_actor_from_class(unreal.RectLight, unreal.Vector(*location))
        light.set_actor_rotation(unreal.MathLibrary.find_look_at_rotation(light.get_actor_location(), target), False)
        component = light.rect_light_component
        component.set_light_color(unreal.LinearColor(*color, 1))
        component.set_intensity(intensity)

    volume = actors.spawn_actor_from_class(unreal.PostProcessVolume,unreal.Vector(0,0,0))
    volume.set_editor_property('unbound', True)
    settings = volume.get_editor_property('settings')
    for key,value in {'bloom_intensity':.62,'bloom_threshold':1.12,'auto_exposure_bias':-.4,
                      'color_saturation':unreal.Vector4(1.04,1.0,.98,1.02),
                      'color_contrast':unreal.Vector4(1.,1.,1.02,1.08),
                      'dynamic_global_illumination_method':unreal.DynamicGlobalIlluminationMethod.LUMEN,
                      'reflection_method':unreal.ReflectionMethod.LUMEN}.items():
        settings.set_editor_property('override_'+key,True)
        settings.set_editor_property(key,value)
    volume.set_editor_property('settings',settings)
    system=ROOT+'/NS_Nano'
    if library.does_asset_exist(system):
        effect=actors.spawn_actor_from_object(library.load_asset(system),unreal.Vector(0,19,-13))
        effect.set_actor_label('Nano | MPC_Nano.Age')
    else:
        unreal.log_warning('Niagara stub: add /Game/Avenboom/NS_Nano, then rebuild')
    for actor in set(actors.get_all_level_actors())-existing:
        actor.set_editor_property('tags',list(actor.tags)+[unreal.Name('AvenboomGenerated')])
    library.save_directory(ROOT)
    levels.save_current_level()
    unreal.log(f"Avenboom: {len(spec['parts'])} parts, sequence {ROOT}/LS_SuitUp")


build()
