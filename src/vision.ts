import {FilesetResolver,PoseLandmarker,HandLandmarker,FaceLandmarker} from '@mediapipe/tasks-vision'

export type Dot={x:number,y:number,z:number,visibility?:number}
export interface Finding {
  pose:Dot[]
  world:Dot[]
  face:Dot[]
  rotation:number[]
  hands:Dot[][]
  anatomical:('L'|'R'|null)[]
  checked:boolean
  worker:boolean
  snapshot?:ImageBitmap
  t:number
}

// Model and runtime URLs are relative to the page, even on a GitHub Pages subpath.
export async function makeDetector(base:string,worker:boolean){
  const wasm=await FilesetResolver.forVisionTasks(base+'wasm',worker)
  // Each task consumes and clears the WASM ModuleFactory. Fragment IDs
  // re-evaluate the ES module in workers without re-fetching the WASM.
  const files=(id:string)=>worker?{...wasm,wasmLoaderPath:wasm.wasmLoaderPath+'#'+id}:wasm
  const opts=(name:string)=>({
    baseOptions:{modelAssetPath:base+'models/'+name+'.task',delegate:'CPU' as const},
    runningMode:'VIDEO' as const, minTrackingConfidence:.48
  })
  const pose=await PoseLandmarker.createFromOptions(wasm,{
    ...opts('pose_landmarker_lite'),minPoseDetectionConfidence:.42,minPosePresenceConfidence:.43
  })
  let face:FaceLandmarker|undefined
  let hands:HandLandmarker|undefined
  let initialized=false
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
    initialized=true
  })()
  // Downsize input for tracking, keeping the original frame for the background photo.
  const small=worker?new OffscreenCanvas(1,1):undefined
  const ctx=small?.getContext('2d',{alpha:false})
  let lastFace=-Infinity,lastHands=-Infinity
  let head:ReturnType<FaceLandmarker['detectForVideo']>|undefined
  let fingers:ReturnType<HandLandmarker['detectForVideo']>|undefined
  let costly=false,tick=0,lastCost=0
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
    // On slower hardware, interleave the two auxiliary tasks. Always solve
    // the skeleton; do not queue old camera frames behind a busy worker.
    tick++
    if(face && (!costly||tick%2===0||!head||t-lastFace>205&&tick%3===0)){
      head=face.detectForVideo(input,t);lastFace=t
    }
    if(hands && (!costly||tick%2===1||!fingers||t-lastHands>112&&tick%3!==0)){
      fingers=hands.detectForVideo(input,t);lastHands=t
    }
    const spent=performance.now()-start
    lastCost=.8*lastCost+.2*spent
    if(lastCost>36)costly=true
    if(lastCost<17)costly=false
    return {
      pose:body.landmarks[0]??[],world:body.worldLandmarks[0]??[],
      face:head?.faceLandmarks[0]??[],rotation:head?.facialTransformationMatrixes[0]?.data??[],
      hands:fingers?.landmarks??[],t,
      // MediaPipe assumes mirrored selfie input. The inference image is
      // unmirrored. Correct handedness once, before assigning the wrists.
      anatomical:fingers?.handedness.map(([h])=>!h||h.score<.74?null:h.categoryName==='Right'?'L':'R')??[],
      worker,checked:initialized&&(!hands||!!fingers)&&(!face||!!head)
    }
  }
  const close=()=>{pose.close();void extras.then(()=>{face?.close();hands?.close()})}
  return {detect,extras,close}
}
