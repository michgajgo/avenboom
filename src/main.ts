import type {Stage} from './stage'
import type {Tracking} from './track'
import {Backdrop} from './backdrop'

const video=document.querySelector<HTMLVideoElement>('#camera')!
const canvas=document.querySelector<HTMLCanvasElement>('#fx')!
const notice=document.querySelector<HTMLButtonElement>('#notice')!

let stage:Stage|undefined
let tracking:Tracking|undefined
let stream:MediaStream|undefined
let live=false,paused=false,failed=false
let sequence=0
const room=document.querySelector<HTMLElement>('#room')!
const plate=document.querySelector<HTMLButtonElement>('#plate')!
const exit=document.querySelector<HTMLButtonElement>('#exit')!
const photo=document.querySelector<HTMLCanvasElement>('#background')!
const backdrop=new Backdrop(plate,document.querySelector<HTMLElement>('#hint')!,photo)
let lastPresence=-Infinity
let haveBody=false
plate.onclick=()=>{
  backdrop.toggle(performance.now())
  stage?.allowWear(backdrop.ready)
}
exit.onclick=()=>stage?.endWear()
function alertOnly(message:string,action:()=>void){
  notice.textContent=message
  notice.onclick=action
  notice.hidden=false
}

function stop(){
  ++sequence
  live=false
  document.body.classList.remove('live','suited','lost')
  lastPresence=-Infinity
  haveBody=false
  tracking?.stop()
  tracking=undefined
  stage?.reset()
  backdrop.reset()
  stream?.getTracks().forEach(track=>track.stop())
  stream=undefined
  video.srcObject=null
}
function onFailure(reason:unknown){
  failed=true
  console.error(reason)
  stop()
  alertOnly('3D 효과를 불러오지 못했어요. 여기를 눌러 다시 시도하세요.',()=>location.reload())
}
function disconnected(){
  stop()
  alertOnly('카메라 연결이 끊겼어요. 여기를 눌러 다시 연결하세요.',start)
}
async function run(id:number){
  if(id!==sequence)return
  try{await video.play()}catch{
    if(id===sequence)alertOnly('화면을 눌러 카메라를 시작하세요.',()=>void run(id))
    return
  }
  if(id!==sequence)return
  live=true
  notice.hidden=true
  document.body.classList.add('live')
  try{
    const [{Tracking},{solve}]=await Promise.all([import('./track'),import('./rig')])
    if(id!==sequence)return
    tracking=new Tracking(video,data=>{
      if(id!==sequence||!stage||!video.videoWidth)return
      const w=video.videoWidth,h=video.videoHeight
      const frame=solve(data,w/h)
      const nobody=!data.pose.length&&!data.face.length&&!data.hands.length
      if(frame)lastPresence=performance.now()
      haveBody=!!frame
      if(!backdrop.ready&&data.checked&&(!nobody||data.snapshot||!data.worker)){
        backdrop.see(data.snapshot??video,nobody,data.t)
        if(backdrop.ready)stage.setRoom(photo)
      }
      stage.allowWear(backdrop.ready)
      stage.receive(frame,data.t)
    },()=>onFailure('Tracking unavailable'))
  }catch(e){onFailure(e)}
}

async function start(){
  if(failed||paused)return
  stop()
  const id=sequence
  notice.hidden=true
  if(!navigator.mediaDevices?.getUserMedia){
    alertOnly('카메라를 사용할 수 있는 브라우저에서 HTTPS로 열어 주세요.',()=>location.reload())
    return
  }
  try{
    const camera=await navigator.mediaDevices.getUserMedia({
      audio:false,
      video:{facingMode:{ideal:'user'},width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30,max:60}}
    })
    if(id!==sequence){camera.getTracks().forEach(t=>t.stop());return}
    stream=camera
    camera.getVideoTracks()[0].onended=()=>{if(id===sequence) disconnected()}
    video.srcObject=camera
    video.muted=true
    await run(id)
  }catch(e){
    if(id!==sequence)return
    const denied=e instanceof DOMException&&['NotAllowedError','SecurityError'].includes(e.name)
    alertOnly(denied?'카메라를 허용한 뒤 여기를 눌러 주세요.':'카메라를 연결한 뒤 여기를 눌러 주세요.',start)
  }
}

// Begin requesting the camera before loading the renderer or the ML runtime.
void start()
import('./stage').then(({Stage})=>Stage.create(canvas)).then(created=>{
  stage=created
  function render(t:number){
    if(!paused&&!document.hidden){
      if(live)tracking?.step(t,!backdrop.ready)
      const suited=live&&created.worn
      const lost=!haveBody&&t-lastPresence>1100
      document.body.classList.toggle('suited',suited)
      document.body.classList.toggle('lost',lost)
      room.hidden=suited||backdrop.ready&&!lost
      if(live||!notice.hidden)created.draw(t,live?video:null)
    }
    requestAnimationFrame(render)
  }
  requestAnimationFrame(render)
}).catch(onFailure)

window.addEventListener('pointerdown',event=>{
  if(event.target===notice||(event.target as HTMLElement).closest?.('#more,#room,#exit')||!event.isPrimary)return
  const time=event.timeStamp
  stage?.hit(event.clientX,event.clientY,time>0&&time<1e12?time:performance.now())
})
window.addEventListener('pointermove',event=>{
  if(event.buttons&&event.isPrimary)stage?.move(event.clientX,event.clientY)
})
for(const event of ['pointerup','pointercancel','blur'])window.addEventListener(event,()=>stage?.release())
canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();onFailure('Context lost')})
window.addEventListener('pagehide',()=>{paused=true;stop()})
window.addEventListener('pageshow',event=>{if(event.persisted){paused=false;void start()}})
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&live&&video.paused)void video.play().catch(disconnected)
  if(document.hidden)stage?.release()
})
