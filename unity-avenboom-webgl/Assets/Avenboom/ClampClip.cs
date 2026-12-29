using UnityEngine;
using UnityEngine.Playables;
public class ClampClip:PlayableAsset {
    public string cue;
    public override Playable CreatePlayable(PlayableGraph graph, GameObject owner){
        var e=ScriptPlayable<ClampEvent>.Create(graph);e.GetBehaviour().key=cue;return e;
    }
}
public class ClampEvent:PlayableBehaviour {public string key;}
