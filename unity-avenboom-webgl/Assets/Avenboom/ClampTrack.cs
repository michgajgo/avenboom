using UnityEngine;
using UnityEngine.Playables;
using UnityEngine.Timeline;

[TrackClipType(typeof(ClampClip)),TrackBindingType(typeof(SuitController))]
public class ClampTrack:TrackAsset {
    public override Playable CreateTrackMixer(PlayableGraph graph,GameObject go,int count)=>ScriptPlayable<ClampMix>.Create(graph,count);
}
public class ClampMix:PlayableBehaviour {
    public override void ProcessFrame(Playable node,FrameData info,object binding){
        if(!(binding is SuitController suit)||!Application.isPlaying)return;
        for(int i=0;i<node.GetInputCount();i++) if(node.GetInputWeight(i)>0)
            suit.Cue(((ScriptPlayable<ClampEvent>)node.GetInput(i)).GetBehaviour().key);
    }
}
