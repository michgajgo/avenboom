import {MaskVoice} from './voice'
import type {Stage} from './stage'
import type {Tracking} from './track'

const video=document.querySelector<HTMLVideoElement>('#camera')!
const canvas=document.querySelector<HTMLCanvasElement>('#fx')!
const notice=document.querySelector<HTMLButtonElement>('#notice')!
const quality=document.querySelector<HTMLSelectElement>('#quality')!
const visor=document.querySelector<HTMLButtonElement>('#visor')!
const tip=document.querySelector<HTMLElement>('#tip')!
quality.onchange=()=>stage?.choose(quality.value as 'Auto'|'Ultra'|'Balanced'|'Saver')
visor.onclick=()=>{if(stage?.sealed)stage.visor=!stage.visor}

let stage:Stage|undefined
const fullscreen=document.querySelector<HTMLButtonElement>('#fullscreen')!
const root=document.documentElement as HTMLElement & {webkitRequestFullscreen?:()=>Promise<void>|void}
const doc=document as Document & {webkitFullscreenElement?:Element,webkitExitFullscreen?:()=>Promise<void>|void}
const native=()=>!!(doc.fullscreenElement||doc.webkitFullscreenElement)
let expanded=false,immersive=false,hideTimer=0
function wake(){
  clearTimeout(hideTimer)
  document.body.classList.remove('quiet')
  if(immersive)hideTimer=window.setTimeout(()=>document.body.classList.add('quiet'),2700)
}
function immersion(){
  const active=native()||expanded||!!stage?.sealed
  if(active===immersive)return
  immersive=active
  document.body.classList.toggle('immersive',active)
  wake()
}
function layout(){
  const active=native()||expanded
  fullscreen.setAttribute('aria-pressed',String(active))
  fullscreen.textContent=active?'전체화면 종료':'전체화면'
  immersion()
  stage?.invalidate()
}
fullscreen.onclick=async()=>{
  try{
    if(native())await (doc.exitFullscreen??doc.webkitExitFullscreen)?.call(doc)
    else if(expanded)expanded=false
    else if(root.requestFullscreen||root.webkitRequestFullscreen)
      await (root.requestFullscreen??root.webkitRequestFullscreen)?.call(root)
    else expanded=true // iPhone browser without the element fullscreen API
  }catch{expanded=!native()}
  layout()
  wake()
}
for(const event of ['fullscreenchange','webkitfullscreenchange'])doc.addEventListener(event,layout)
for(const event of ['resize','orientationchange'])window.addEventListener(event,layout)
window.visualViewport?.addEventListener('resize',layout)
video.addEventListener('resize',layout)
doc.addEventListener('pointerdown',wake,true)
doc.addEventListener('keydown',wake,true)
doc.addEventListener('focusin',wake)
const mic=document.querySelector<HTMLButtonElement>('#mic')!
let voiceHint='',voiceHintUntil=0
const voice=new MaskVoice((state,message)=>{
  mic.setAttribute('aria-pressed',String(state!=='off'))
  mic.textContent=state==='off'?'음성 켜기':state==='loading'?'준비 취소':'음성 끄기'
  voiceHint=message
  voiceHintUntil=performance.now()+3800
  if(message)wake()
},open=>{
  if(stage?.sealed&&stage.following&&live&&!document.hidden)stage.visor=open
})
mic.onclick=()=>void voice.toggle()
let tracking:Tracking|undefined
let stream:MediaStream|undefined
let live=false,paused=false,failed=false
let sequence=0
const exit=document.querySelector<HTMLButtonElement>('#exit')!
exit.onclick=()=>{if(stage?.worn)stage.endWear();else void start()}
function alertOnly(message:string,action:()=>void){
  notice.textContent=message
  notice.onclick=action
  notice.hidden=false
}

function stop(){
  ++sequence
  voice.stop()
  mic.hidden=true
  live=false
  document.body.classList.remove('live','suited','lost','acquired')
  tracking?.stop()
  tracking=undefined
  stage?.reset()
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
  mic.hidden=false
  notice.hidden=true
  document.body.classList.add('live')
  try{
    const [{Tracking},{solve}]=await Promise.all([import('./track'),import('./rig'),ready])
    if(id!==sequence||!stage)return
    tracking=new Tracking(video,(data,exposure)=>{
      if(id!==sequence||!stage||!video.videoWidth){
        if(data.snapshot&&'close' in data.snapshot)data.snapshot.close()
        return
      }
      const w=video.videoWidth,h=video.videoHeight
      const frame=solve(data,w/h,exposure)
      const now=performance.now()
      stage.receive(frame,data.t,now,data,w/h)
    },()=>onFailure('Tracking unavailable'),stage.quality==='Ultra')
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
      video:{facingMode:{ideal:'user'},width:{ideal:1280},height:{ideal:720},frameRate:{ideal:60,max:60}}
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
const ready=import('./stage').then(({Stage})=>Stage.create(canvas)).then(created=>{
  stage=created
  created.choose(quality.value as 'Auto'|'Ultra'|'Balanced'|'Saver')
  let status='',level=''
  function render(t:number){
    if(!paused&&!document.hidden){
      if(live)tracking?.step(t,created.locked)
      const suited=live&&created.worn
      const lost=!created.following
      document.body.classList.toggle('suited',suited)
      document.body.classList.toggle('lost',lost)
      document.body.classList.toggle('acquired',created.hasWearer)
      const action=suited?'착용 종료':'카메라 다시 시작'
      if(exit.textContent!==action)exit.textContent=action
      immersion()
      const current=created.quality
      if(current!==level){
        level=current
        quality.options[0].text='자동 · '+({Ultra:'Ultra',Balanced:'균형',Saver:'절약'})[current]
      }
      visor.hidden=!suited||!created.sealed||lost
      voice.listen(!visor.hidden)
      const label=created.visor?'바이저 닫기':'바이저 열기'
      if(visor.textContent!==label)visor.textContent=label
      const next=!live?'':lost&&created.hasWearer?'착용자를 놓쳤어요. 같은 사람이 화면으로 돌아와 주세요.':
        voiceHint&&t<voiceHintUntil?voiceHint:suited?'':!lost?'가슴 리액터 중앙을 두 번 두드리세요':'카메라에 상체를 비춰 주세요'
      if(next!==status){status=next;tip.textContent=next}
      if(live||!notice.hidden)created.draw(t,live?video:null)
    }
    requestAnimationFrame(render)
  }
  requestAnimationFrame(render)
}).catch(onFailure)

window.addEventListener('pointerdown',event=>{
  if(!event.isPrimary||event.button!==0){stage?.cancel();return}
  if((event.target as HTMLElement).closest?.('button,a,select,label')){stage?.cancel();return}
  const time=event.timeStamp
  stage?.hit(event.clientX,event.clientY,time>0&&time<1e12?time:performance.now())
})
window.addEventListener('pointermove',event=>{
  if(event.buttons&&event.isPrimary)stage?.move(event.clientX,event.clientY)
})
window.addEventListener('pointerup',event=>{
  if(!event.isPrimary)return
  const time=event.timeStamp
  stage?.finish(event.clientX,event.clientY,time>0&&time<1e12?time:performance.now())
})
for(const event of ['pointercancel','blur'])window.addEventListener(event,()=>stage?.cancel())
canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();onFailure('Context lost')})
window.addEventListener('pagehide',()=>{paused=true;stop()})
window.addEventListener('pageshow',event=>{if(event.persisted){paused=false;void start()}})
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&live&&video.paused)void video.play().catch(disconnected)
  if(document.hidden){voice.stop();stage?.cancel()}
})
