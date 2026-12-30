import {FilesetResolver,PoseLandmarker,HandLandmarker,FaceLandmarker} from '@mediapipe/tasks-vision'
import {Wearer,belongs,type Fit} from './wearer.ts'
import {MatteBuilder,type Layer} from './matte.ts'
import {assignHands} from './gesture.ts'

export type Dot={x:number,y:number,z:number,visibility?:number}
export interface Finding {
  pose:Dot[]
  world:Dot[]
  face:Dot[]
  rotation:number[]
  hands:Dot[][]
  anatomical:('L'|'R'|null)[]
  snapshot?:ImageBitmap|HTMLCanvasElement
  handsFresh?:boolean
  handSlots?:boolean
  layer?:Layer
  empty?:boolean
  fit?:Fit
  id:number
  t:number
}

export async function makeDetector(base:string,worker:boolean,full=false){
  const wasm=await FilesetResolver.forVisionTasks(base+'wasm',worker)
  const files=(id:string)=>worker?{...wasm,wasmLoaderPath:wasm.wasmLoaderPath+'#'+id}:wasm
  const opts=(name:string)=>({
    baseOptions:{modelAssetPath:base+'models/'+name+'.task',delegate:'CPU' as const},
    runningMode:'VIDEO' as const,minTrackingConfidence:.48
  })
  const loadPose=(name:string)=>PoseLandmarker.createFromOptions(wasm,{
    ...opts('pose_landmarker_'+name),numPoses:3,outputSegmentationMasks:true,
    minPoseDetectionConfidence:.41,minPosePresenceConfidence:.42
  })
  const pose=await (full?loadPose('full').catch(()=>loadPose('lite')):loadPose('lite'))
  let face:FaceLandmarker|undefined
  let hands:HandLandmarker|undefined
  const extras=(async()=>{
    try{
      face=await FaceLandmarker.createFromOptions(files('face'),{
        ...opts('face_landmarker'),minFaceDetectionConfidence:.42,outputFacialTransformationMatrixes:true
      })
    }catch(e){console.error('Face model unavailable',e)}
    try{
      hands=await HandLandmarker.createFromOptions(files('hands'),{
        ...opts('hand_landmarker'),numHands:2,minHandDetectionConfidence:.42,minHandPresenceConfidence:.42
      })
    }catch(e){console.error('Hand model unavailable',e)}
  })()
  const canvas=()=>worker?new OffscreenCanvas(1,1):document.createElement('canvas')
  const small=canvas(),matte=canvas()
  const frames=worker?[]:[canvas(),canvas()]
  let nextFrame=0
  const snapshot=(image:HTMLVideoElement|ImageBitmap|HTMLCanvasElement,w:number,h:number)=>{
    if(worker)return image as ImageBitmap
    const output=frames[nextFrame++%2]
    if(output.width!==w||output.height!==h){output.width=w;output.height=h}
    ;(output.getContext('2d',{alpha:false}) as CanvasRenderingContext2D).drawImage(image,0,0,w,h)
    return output as HTMLCanvasElement
  }
  const ctx=small.getContext('2d',{alpha:false}) as CanvasRenderingContext2D
  const pixels=matte.getContext('2d',{alpha:false,willReadFrequently:true}) as CanvasRenderingContext2D
  const owner=new Wearer()
  const builder=new MatteBuilder()
  let lastFace=-Infinity,lastHands=-Infinity,lastId=0
  let head:ReturnType<FaceLandmarker['detectForVideo']>|undefined
  let fingers:ReturnType<HandLandmarker['detectForVideo']>|undefined
  let costly=false,tick=0,lastCost=0
  let vacant=-1,stored=false,emptyFrames=0
  function detect(image:HTMLVideoElement|ImageBitmap|HTMLCanvasElement,t:number,locked=0):Finding {
    const start=performance.now()
    const width='videoWidth' in image?image.videoWidth:image.width
    const height='videoHeight' in image?image.videoHeight:image.height
    const ratio=Math.min(1,(costly?488:608)/Math.max(width,height))
    const w=8*Math.max(1,Math.round(width*ratio/8)),h=8*Math.max(1,Math.round(height*ratio/8))
    if(small.width!==w||small.height!==h){small.width=w;small.height=h}
    ctx.drawImage(image,0,0,w,h)
    const input=small as HTMLCanvasElement
    const factor=Math.min(1,256/Math.max(w,h))
    const mw=Math.round(w*factor),mh=Math.round(h*factor)
    if(matte.width!==mw||matte.height!==mh){matte.width=mw;matte.height=mh}
    pixels.drawImage(input,0,0,mw,mh)
    const frame=pixels.getImageData(0,0,mw,mh)
    const body=pose.detectForVideo(input,t)
    try{
      const poses=body.landmarks,aspect=w/h
      const {index,id}=owner.select(poses,aspect,t,locked,frame,body.worldLandmarks)
      if(index<0){
        if(!locked&&poses.length===0){
          if(vacant<0)vacant=t
          emptyFrames++
          if(t-vacant>1200&&emptyFrames>=3&&!stored){
            stored=true
            builder.make(frame,[],[],-1)
            return {pose:[],world:[],face:[],rotation:[],hands:[],anatomical:[],id,t,empty:true,
              snapshot:snapshot(image,width,height)}
          }
        }else{vacant=-1;emptyFrames=0}
        return {pose:[],world:[],face:[],rotation:[],hands:[],anatomical:[],id,t}
      }
      vacant=-1;stored=false;emptyFrames=0
      if(lastId!==id){head=fingers=undefined;lastId=id}
      tick++
      if(face&&(!costly||tick%2===0||!head)){
        head=face.detectForVideo(input,t);lastFace=t
      }
      if(hands&&(!costly||tick%2===1||!fingers)){
        fingers=hands.detectForVideo(input,t);lastHands=t
      }
      const facePoints=head?.faceLandmarks[0]
      const match=facePoints&&t-lastFace<260&&belongs(facePoints[1],poses,index,aspect,true)
      const found:Dot[][]=[],anatomical:Finding['anatomical']=[]
      if(fingers&&t-lastHands<240){
        for(const [i,points] of fingers.landmarks.entries()){
          if(!belongs(points[0],poses,index,aspect))continue
          found.push(points)
          const hand=fingers.handedness[i]?.[0]
          anatomical.push(!hand||hand.score<.74?null:hand.categoryName==='Right'?'L':'R')
        }
      }
      const selected=assignHands(poses[index],found,anatomical,aspect)
      const handSlots=selected.map(i=>found[i]??[])
      const masks=(body.segmentationMasks??[]).map(m=>({
        width:m.width,height:m.height,data:m.getAsFloat32Array()
      }))
      const layer=builder.make(frame,poses,masks,index,handSlots.filter(h=>h.length))
      // Transfer exactly the pixels used for pose inference. Even a quick
      // turn must never combine an older silhouette with a newer frame.
      return {pose:poses[index],world:body.worldLandmarks[index]??[],id,t,
        face:match?facePoints:[],rotation:match?head?.facialTransformationMatrixes[0]?.data??[]:[],
        hands:handSlots,handsFresh:lastHands===t,anatomical:['L','R'],handSlots:true,layer,snapshot:snapshot(image,width,height)}
    }finally{
      body.close()
      lastCost=.8*lastCost+.2*(performance.now()-start)
      if(lastCost>42)costly=true
      if(lastCost<19)costly=false
    }
  }
  const close=()=>{pose.close();void extras.then(()=>{face?.close();hands?.close()})}
  return {detect,extras,close}
}
