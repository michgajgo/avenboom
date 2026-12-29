"""Render LS_SuitUp to PNG frames with Movie Render Queue. Run after build_cinematic.py.

NOT YET RUN in an Unreal editor.
"""
import unreal

subsystem = unreal.get_editor_subsystem(unreal.MoviePipelineQueueSubsystem)
queue = subsystem.get_queue()
queue.delete_all_jobs()
job = queue.allocate_new_job(unreal.MoviePipelineExecutorJob)
job.sequence = unreal.SoftObjectPath('/Game/Avenboom/LS_SuitUp.LS_SuitUp')
job.map = unreal.SoftObjectPath('/Game/Avenboom/L_Workshop.L_Workshop')
config = job.get_configuration()
config.find_or_add_setting_by_class(unreal.MoviePipelineDeferredPassBase)
config.find_or_add_setting_by_class(unreal.MoviePipelineImageSequenceOutput_PNG)
smoothing = config.find_or_add_setting_by_class(unreal.MoviePipelineAntiAliasingSetting)
smoothing.spatial_sample_count = 4
smoothing.temporal_sample_count = 4
output = config.find_or_add_setting_by_class(unreal.MoviePipelineOutputSetting)
output.output_resolution = unreal.IntPoint(1920, 1080)
directory = unreal.DirectoryPath()
directory.path = unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir()) + 'Renders'
output.output_directory = directory
subsystem.render_queue_with_executor(unreal.MoviePipelinePIEExecutor)
