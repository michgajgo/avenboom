"""Render LS_SuitUp to 4K EXR and display-referred PNG with Movie Render Queue.

NOT YET RUN in an Unreal editor.
"""
import unreal

subsystem = unreal.get_editor_subsystem(unreal.MoviePipelineQueueSubsystem)
queue = subsystem.get_queue()
if queue.get_jobs():
    raise RuntimeError('Save and clear the existing Movie Render Queue before rendering Avenboom.')
job = queue.allocate_new_job(unreal.MoviePipelineExecutorJob)
job.sequence = unreal.SoftObjectPath('/Game/Avenboom/LS_SuitUp.LS_SuitUp')
job.map = unreal.SoftObjectPath('/Game/Avenboom/L_Workshop.L_Workshop')
config = job.get_configuration()
config.find_or_add_setting_by_class(unreal.MoviePipelineDeferredPassBase)
config.find_or_add_setting_by_class(unreal.MoviePipelineImageSequenceOutput_PNG)
config.find_or_add_setting_by_class(unreal.MoviePipelineImageSequenceOutput_EXR)
smoothing = config.find_or_add_setting_by_class(unreal.MoviePipelineAntiAliasingSetting)
smoothing.spatial_sample_count = 2
smoothing.temporal_sample_count = 4
smoothing.engine_warm_up_count = 32
smoothing.render_warm_up_count = 8
output = config.find_or_add_setting_by_class(unreal.MoviePipelineOutputSetting)
output.output_resolution = unreal.IntPoint(3840, 2160)
output.file_name_format = 'Nano_{frame_number_rel}'
output.zero_pad_frame_numbers = 4
output.use_custom_frame_rate = True
output.output_frame_rate = unreal.FrameRate(60,1)
directory = unreal.DirectoryPath()
directory.path = unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir()) + 'Renders'
output.output_directory = directory
subsystem.render_queue_with_executor(unreal.MoviePipelinePIEExecutor)
