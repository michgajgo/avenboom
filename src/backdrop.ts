import type {CameraLayer} from './camera-layer'

// Guides the wearer out of the picture, photographs the empty room and tells the layer to trust it.
export class Backdrop {
  private since=0
  private empty=0
  private frames=0
  constructor(private button:HTMLButtonElement,private hint:HTMLElement){this.reset()}
  reset(){
    this.since=this.empty=this.frames=0
    this.button.textContent='배경 먼저 찍기'
    this.button.disabled=false
    this.hint.textContent='휴대폰을 세워 두고 배경을 먼저 찍으면 뒤가 깨끗하게 가려져요'
  }
  start(now:number){
    this.since=now
    this.empty=this.frames=0
    this.button.disabled=true
    this.hint.textContent='화면 밖으로 나가 주세요. 5초 뒤에 찍어요'
  }
  // Returns true while this frame belongs to the empty room.
  see(layer:CameraLayer,nobody:boolean,now:number){
    if(!this.since)return false
    const left=Math.ceil((this.since+5000-now)/1000)
    if(left>0){this.hint.textContent=`화면 밖으로 나가 주세요. ${left}초 뒤에 찍어요`;return false}
    if(!nobody){
      this.empty=this.frames=0
      this.hint.textContent='아직 몸이 보여요. 화면 밖으로 완전히 나가 주세요'
      return false
    }
    this.empty||=now
    if(now-this.empty<700){this.hint.textContent='배경을 찍고 있어요';return false}
    if(!this.frames++)layer.forget()
    if(this.frames>12){
      layer.trust(true)
      this.since=0
      this.button.textContent='배경 다시 찍기'
      this.button.disabled=false
      this.hint.textContent='배경을 저장했어요. 다시 들어와 가슴의 불빛을 두 번 눌러 주세요'
    }
    return true
  }
}
