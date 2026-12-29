"""Build the suit-up level and sequence in the UE 5.5 editor (Tools > Execute Python Script).

Input: Workshop.fbx and assembly.json in <project>/SourceArt. Running again rebuilds everything.
NOT YET RUN in an Unreal editor.
"""
import json
from pathlib import Path
import unreal

project = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()))
source = project / 'SourceArt'
spec = json.loads((source / 'assembly.json').read_text(encoding='utf-8'))
ROOT = '/Game/Avenboom'
FPS, SECONDS = 30, 14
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


def material(finish):
    mat = fresh('M_' + finish['name'], unreal.Material, unreal.MaterialFactoryNew())
    mat.set_editor_property('shading_model', unreal.MaterialShadingModel.MSM_CLEAR_COAT)
    hex_color = finish['color'].lstrip('#')
    srgb = [int(hex_color[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    rgb = [c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in srgb]
    color = edit.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -400, 0)
    color.set_editor_property('constant', unreal.LinearColor(*rgb, 1))
    edit.connect_material_property(color, '', unreal.MaterialProperty.MP_BASE_COLOR)
    values = [(finish['metallic'], unreal.MaterialProperty.MP_METALLIC),
              (finish['roughness'], unreal.MaterialProperty.MP_ROUGHNESS),
              (finish['coat'], unreal.MaterialProperty.MP_CUSTOM_DATA0),
              (.1, unreal.MaterialProperty.MP_CUSTOM_DATA1)]
    for row, (value, target) in enumerate(values):
        node = edit.create_material_expression(mat, unreal.MaterialExpressionConstant, -400, 120 * (row + 1))
        node.set_editor_property('r', float(value))
        edit.connect_material_property(node, '', target)
    if finish['glow']:
        glow = edit.create_material_expression(mat, unreal.MaterialExpressionConstant3Vector, -400, 700)
        glow.set_editor_property('constant', unreal.LinearColor(*[c * finish['glow'] * 4 for c in rgb], 1))
        edit.connect_material_property(glow, '', unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    edit.recompile_material(mat)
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
    section.set_range(0, FPS * SECONDS)
    channels = section.get_all_channels()
    for seconds, location in keys:
        for axis in range(3):
            channels[axis].add_key(unreal.FrameNumber(round(seconds * FPS)), float(location[axis]))
    return binding


def build():
    if library.does_asset_exist(ROOT + '/L_Workshop'):
        levels.load_level(ROOT + '/L_Workshop')
        actors.destroy_actors(actors.get_all_level_actors())
    else:
        levels.new_level(ROOT + '/L_Workshop')
    meshes = import_meshes()
    materials = {f['name']: material(f) for f in spec['materials']}
    sequence = fresh('LS_SuitUp', unreal.LevelSequence, unreal.LevelSequenceFactoryNew())
    sequence.set_display_rate(unreal.FrameRate(FPS, 1))
    sequence.set_playback_start(0)
    sequence.set_playback_end(FPS * SECONDS)
    cues = {c['id']: c['time'] for c in spec['cues']}

    for part in spec['parts']:
        name, mesh = part['id'], meshes[part['id']]
        for index, slot in enumerate(mesh.static_materials):
            key = str(slot.material_slot_name).split('.')[0].split('_')[0]
            if key in materials:
                mesh.set_material(index, materials[key])
        actor = actors.spawn_actor_from_object(mesh, unreal.Vector(0, 0, 0))
        actor.set_actor_label(name)
        actor.static_mesh_component.set_mobility(unreal.ComponentMobility.MOVABLE)
        if part['stage']:
            continue
        side = -1 if 'L' in name else 1
        away = (0, 0, 220) if name in ('Cowl', 'Jaw', 'Visor', 'Neck') else (side * 260, 40, 10)
        lock = cues[event_for(name)]
        transform_keys(sequence, actor, [(0, away), (max(0, lock - .68), away), (lock, (0, 0, 0))])

    # Blender metres, front -Y  ->  Unreal centimetres, front +Y.
    target = unreal.Vector(0, 0, -55)
    camera = actors.spawn_actor_from_class(unreal.CineCameraActor, unreal.Vector(90, 420, -20))
    lens = camera.get_cine_camera_component()
    lens.set_editor_property('current_focal_length', 50)
    focus = lens.get_editor_property('focus_settings')
    focus.set_editor_property('focus_method', unreal.CameraFocusMethod.DISABLE)
    lens.set_editor_property('focus_settings', focus)
    camera.set_actor_rotation(unreal.MathLibrary.find_look_at_rotation(camera.get_actor_location(), target), False)
    moving = transform_keys(sequence, camera, [(0, (130, 470, -10)), (10.6, (60, 390, -25)), (14, (30, 300, -5))])
    for seconds, location in [(0, (130, 470, -10)), (10.6, (60, 390, -25)), (14, (30, 300, -5))]:
        rotation = unreal.MathLibrary.find_look_at_rotation(unreal.Vector(*location), target)
        channels = moving.get_tracks()[0].get_sections()[0].get_all_channels()
        for axis, value in enumerate((rotation.roll, rotation.pitch, rotation.yaw)):
            channels[3 + axis].add_key(unreal.FrameNumber(round(seconds * FPS)), value)
    cut = sequence.add_track(unreal.MovieSceneCameraCutTrack).add_section()
    cut.set_range(0, FPS * SECONDS)
    cut.set_camera_binding_id(sequence.get_binding_id(moving))

    for location, color, intensity in [((-180, 180, 120), (1, .83, .68), 60), ((180, 80, 60), (.72, .83, 1), 45),
                                       ((0, -170, 90), (.3, .62, 1), 70)]:
        light = actors.spawn_actor_from_class(unreal.RectLight, unreal.Vector(*location))
        light.set_actor_rotation(unreal.MathLibrary.find_look_at_rotation(light.get_actor_location(), target), False)
        component = light.rect_light_component
        component.set_light_color(unreal.LinearColor(*color, 1))
        component.set_intensity(intensity)

    library.save_directory(ROOT)
    levels.save_current_level()
    unreal.log(f"Avenboom: {len(spec['parts'])} parts, sequence {ROOT}/LS_SuitUp")


build()
