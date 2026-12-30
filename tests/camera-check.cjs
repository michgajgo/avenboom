// Optional Chromium smoke test. Run against the camera dev preview with a
// single-person image and a clear-room image; neither image is stored here.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const [url,person,room]=process.argv.slice(2)
const image=file=>`data:image/jpeg;base64,${fs.readFileSync(file).toString('base64')}`

async function run(){
  const browser=await chromium.launch({args:['--no-sandbox','--enable-unsafe-swiftshader','--disable-dev-shm-usage']})
  try{
    for(const mobile of [false,true]){
      const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:960,height:640},isMobile:mobile,hasTouch:mobile})
      const errors=[]
      page.on('pageerror',error=>errors.push(error.message))
      page.on('console',msg=>{
        if(msg.type()==='error'&&!msg.text().includes('XNNPACK'))errors.push(msg.text())
      })
      await page.addInitScript(async({scenes,mobile})=>{
        window.showWearer=false
        if(mobile)Object.defineProperty(window,'OffscreenCanvas',{value:undefined})
        navigator.mediaDevices.getUserMedia=async()=>{
          const canvas=document.createElement('canvas')
          canvas.width=960;canvas.height=640
          const ctx=canvas.getContext('2d')
          const images=await Promise.all(scenes.map(async src=>{
            const i=new Image();i.src=src;await i.decode();return i
          }))
          let frame=0
          const draw=()=>{
            ctx.drawImage(images[+window.showWearer],0,0,960,640)
            ctx.fillStyle=frame++%2===0?'#040305':'#030405';ctx.fillRect(0,0,1,1)
          }
          draw()
          const stream=canvas.captureStream(24)
          const timer=setInterval(()=>stream.active?draw():clearInterval(timer),45)
          return stream
        }
      },{scenes:[image(room),image(person)],mobile})
      await page.route(/\/src\/stage\.ts(?:\?|$)/,async route=>{
        const response=await route.fetch(),source=await response.text()
        await route.fulfill({response,body:source+`
          const originalDraw=Stage.prototype.draw;
          Stage.prototype.draw=function(...args){ const result=originalDraw.apply(this,args); window.testStage=this; return result; };`})
      })
      await page.goto(url,{waitUntil:'domcontentloaded'})
      const wait=(fn,timeout=22000)=>page.waitForFunction(fn,undefined,{timeout})
      const show=next=>page.evaluate(value=>{window.showWearer=value},next)
      const ready=()=>wait(()=>window.testStage?.following&&!!window.testStage.beacon,45000)
      const tap=async()=>{
        const [x,y]=await page.evaluate(()=>window.testStage.beacon.toArray())
        assert.ok(x>0&&y>0)
        await (mobile?page.touchscreen.tap(x,y):page.mouse.click(x,y))
      }
      const shot=async suffix=>{
        const out=process.env.CAMERA_CHECK_IMAGES
        if(out)await page.screenshot({path:`${out}/${mobile?'mobile':'desktop'}-${suffix}.png`})
      }
      try{
        await wait(()=>window.testStage?.composite.captured,45000)
        const size=await page.evaluate(()=>{
          const plate=window.testStage.composite.uniforms.plate.value.image
          return [plate.width,plate.height]
        })
        assert.deepEqual(size,[960,640])
        await show(true);await ready();await shot('camera')
        await tap();assert.equal(await page.evaluate(()=>window.testStage.worn),false)
        await page.waitForTimeout(185);await tap()
        await wait(()=>window.testStage.sealed&&window.testStage.following)
        assert.equal(await page.locator('#camera').evaluate(v=>getComputedStyle(v).visibility),'hidden')
        await shot('sealed')
        // Like a visitor, tap empty space to wake the immersive controls.
        if(mobile)await page.touchscreen.tap(12,innerSafeY(mobile))
        else await page.mouse.click(12,innerSafeY(mobile))
        await page.getByRole('button',{name:'바이저 열기'}).click()
        await wait(()=>window.testStage.lid>.9&&window.testStage.composite.front.visible)
        await show(false)
        await wait(()=>document.body.classList.contains('lost')&&window.testStage.composite.uniforms.hold.value===1)
        assert.equal(await page.evaluate(()=>window.testStage.composite.front.visible),false)
        await shot('paused')
        if(mobile)await page.getByRole('button',{name:'착용 종료'}).click()
        else{
          await show(true);await ready()
          await tap();await page.waitForTimeout(185);await tap()
        }
        await wait(()=>!window.testStage.worn)
        assert.deepEqual(errors,[])
        console.log(`${mobile?'Mobile viewport, touch and browser fallback':'Desktop and worker'} OK`)
      }catch(error){
        console.error(errors,await page.evaluate(()=>({tip:document.querySelector('#tip')?.textContent,notice:document.querySelector('#notice')?.textContent,video:document.querySelector('#camera')?.videoWidth,stage:!!window.testStage,following:window.testStage?.following})))
        throw error
      }finally{await page.close()}
    }
  }finally{await browser.close()}
}
function innerSafeY(mobile){return mobile?780:560}
run().catch(error=>{console.error(error);process.exitCode=1})
