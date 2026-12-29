import {makeMatte,type Matte} from './matte'
import {FilesetResolver,PoseLandmarker,HandLandmarker,FaceLandmarker} from '@mediapipe/tasks-vision'

export type Dot={x:number,y:number,z:number,visibility?:number}
export interface Finding {
  pose:Dot[]
  world:Dot[]
  face:Dot[]
  rotation:number[]
  hands:Dot[][]
  snapshot?:ImageBitmap
  matte?:Matte
  t:number
}

// Use GPU for pose plus segmentation, CPU for the smaller tasks. All model and
// runtime URLs are relative to the page, including on a GitHub Pages subpath.
export async function makeDetector(base:string,worker:boolean,useMask=true){
  const wasm=await FilesetResolver.forVisionTasks(base+'wasm',worker)
  // Each task consumes and clears the WASM ModuleFactory. Fragment IDs
  // re-evaluate the ES module in workers without re-fetching the WASM.
  const files=(id:string)=>worker?{...wasm,wasmLoaderPath:wasm.wasmLoaderPath+'#'+id}:wasm
  const opts=(name:string)=>({
    baseOptions:{modelAssetPath:base+'models/'+name+'.task',delegate:useMask&&name.includes('pose')?'GPU' as const:'CPU' as const},
    runningMode:'VIDEO' as const, minTrackingConfidence:.48
  })
  const pose=await PoseLandmarker.createFromOptions(wasm,{
    ...opts('pose_landmarker_lite'),outputSegmentationMasks:useMask,minPoseDetectionConfidence:.42,minPosePresenceConfidence:.43
  })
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
  // Pose inference resizes to a small fixed tensor. Avoid allocating a
  // full 1080p floating-point mask, without downsampling the actual camera view.
  const small=worker?new OffscreenCanvas(1,1):undefined
  const ctx=small?.getContext('2d',{alpha:false})
  let lastFace=-Infinity,lastHands=-Infinity
  let head:ReturnType<FaceLandmarker['detectForVideo']>|undefined
  let fingers:ReturnType<HandLandmarker['detectForVideo']>|undefined
  let costly=false,tick=0
  function detect(image:HTMLVideoElement|ImageBitmap|HTMLCanvasElement,t:number):Finding {
    const start=performance.now()
    let input=image
    if(small&&ctx&&image instanceof ImageBitmap){
      const ratio=Math.min(1,608/Math.max(image.width,image.height))
      if(ratio<1){
        const w=Math.round(image.width*ratio),h=Math.round(image.height*ratio)
        if(w!==small.width||h!==small.height){small.width=w;small.height=h}
        ctx.drawImage(image,0,0,w,h)
        input=small as unknown as HTMLCanvasElement
      }
    }
    const body=pose.detectForVideo(input,t)
    const segment=body.segmentationMasks?.[0]
    let matte:Matte|undefined
    if(segment){
      try{matte=makeMatte(segment.getAsFloat32Array(),segment.width,segment.height)}
      finally{segment.close()}
    }
    // On slower hardware, interleave the two auxiliary tasks. Always solve
    // the skeleton; do not queue old camera frames behind a busy worker.
    tick++
    if(face && (!costly||tick%2===0||t-lastFace>120)){
      head=face.detectForVideo(input,t);lastFace=t
    }
    if(hands && (!costly||tick%2===1||t-lastHands>120)){
      fingers=hands.detectForVideo(input,t);lastHands=t
    }
    const spent=performance.now()-start
    if(spent>42)costly=true
    if(spent<16)costly=false
    return {
      pose:body.landmarks[0]??[],world:body.worldLandmarks[0]??[],
      face:head?.faceLandmarks[0]??[],rotation:head?.facialTransformationMatrixes[0]?.data??[],
      hands:fingers?.landmarks??[],t,matte
    }
  }
  const close=()=>{pose.close();void extras.then(()=>{face?.close();hands?.close()})}
  return {detect,extras,close}
}
