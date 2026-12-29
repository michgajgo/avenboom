// The saved image isn't updated while anyone is in view or while wearing the suit.
export class Backdrop {
  private since=0
  private empty=0
  private frames=0
  private saved=false
  constructor(button:HTMLButtonElement,hint:HTMLElement,canvas:HTMLCanvasElement){
    this.button=button
    this.hint=hint
    this.canvas=canvas
    this.reset()
  }
  private button:HTMLButtonElement
  private hint:HTMLElement
  private canvas:HTMLCanvasElement
  get ready(){return this.saved&&!this.since}
  reset(){
    this.saved=false
    this.canvas.width=this.canvas.height=1
    this.finish()
  }
  private say(text:string){if(this.hint.textContent!==text)this.hint.textContent=text}
  private finish(){
    this.since=this.empty=this.frames=0
    this.button.textContent=this.saved?'배경 다시 찍기':'5초 타이머'
    this.say(this.saved?'준비됐어요. 화면에 들어와 가슴의 원형 리액터를 두 번 톡톡 눌러 주세요.':'카메라를 고정하고 잠시 화면 밖으로 나가세요. 빈 배경을 자동으로 찍어요.')
  }
  toggle(now:number){
    if(this.since){this.finish();return}
    this.since=now
    this.empty=this.frames=0
    this.button.textContent='배경 촬영 취소'
    this.say('화면 밖으로 나가 주세요. 5초 뒤에 촬영해요.')
  }
  see(input:ImageBitmap|HTMLVideoElement,nobody:boolean,now:number){
    if(this.ready)return
    const left=this.since?Math.ceil((this.since+5000-now)/1000):0
    if(left>0){this.say(`화면 밖으로 나가 주세요. ${left}초 뒤에 촬영해요.`);return}
    if(!nobody){
      this.empty=this.frames=0
      this.say('카메라를 고정하고 잠시 화면 밖으로 나가세요. 빈 배경을 자동으로 찍어요.')
      return
    }
    this.empty||=now
    this.frames++
    if(now-this.empty<(this.since?700:1100)||this.frames<3){this.say('빈 배경을 찍고 있어요.');return}
    const width=input instanceof HTMLVideoElement?input.videoWidth:input.width
    const height=input instanceof HTMLVideoElement?input.videoHeight:input.height
    if(!width||!height)return
    const context=this.canvas.getContext('2d',{alpha:false})!
    this.canvas.width=width
    this.canvas.height=height
    context.drawImage(input,0,0)
    this.saved=true
    this.finish()
  }
}
