"""Run with Python Playwright and Chromium after npm run dev:legacy.
Pass an optional single-person .y4m camera fixture for the immersive test.
Test images are written under .qa/, outside the Pages bundle.
"""
from pathlib import Path
import shutil, sys
from playwright.sync_api import sync_playwright

base = 'http://localhost:5173/'
out = Path('.qa/mark50')
out.mkdir(exist_ok=True, parents=True)
args = ['--no-sandbox', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage']
if len(sys.argv)>1:
    args += ['--use-fake-device-for-media-stream',
             '--use-file-for-fake-video-capture='+str(Path(sys.argv[1]).resolve(strict=True))]
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'), args=args)
    page = browser.new_page(viewport={'width':534,'height':896}, permissions=['camera'])
    errors = []
    page.on('pageerror', lambda e:errors.append(str(e)))
    # MediaPipe writes successful XNNPACK initialization to stderr.
    def report(msg):
        if msg.type=='error' and msg.text!='INFO: Created TensorFlow Lite XNNPACK delegate for CPU.':
            errors.append(msg.text)
    page.on('console', report)
    page.goto(base+'tests/inspection50.html')
    page.wait_for_function('window.ready && stage.suit.paint.uniforms.normalMaps.value && stage.suit.paint.uniforms.detailed.value')
    shots = [(0,4.2,'front'),(45,4.2,'half'),(90,4.2,'side'),(180,4.2,'back'),
             (0,1,'t1'),(0,2.2,'t22'),(0,3.5,'t35'),(0,4.2,'close')]
    for angle,age,key in shots:
        err, triangles, normal = page.evaluate('params=>renderFrame(...params)',[angle,age,.397 if key=='close' else .19])
        assert not err and triangles>0 and normal, (key,err,triangles,normal)
        page.screenshot(path=out/(key+'.png'))
    if len(sys.argv)>1:
        page.goto(base)
        page.wait_for_function("document.querySelector('#tip').textContent.includes('리액터')",timeout=60000)
        page.wait_for_timeout(4000)
        page.click('#fullscreen')
        page.wait_for_function('!!document.fullscreenElement')
        # Read the projected reactor for this camera fixture without
        # introducing a keyboard or debug activation path in the app.
        page.evaluate('''async()=>{
            const {Stage}=await import('/src/stage.ts')
            const draw=Stage.prototype.draw
            Stage.prototype.draw=function(...args){
                draw.apply(this,args)
                if(this.beacon)window.hub=this.beacon.toArray()
            }
        }''')
        page.wait_for_function('window.hub')
        x,y,r=page.evaluate('window.hub')
        page.mouse.dblclick(x,y,delay=85)
        page.wait_for_function('!document.querySelector("#visor").hidden')
        page.wait_for_function('getComputedStyle(document.querySelector("#controls")).opacity==="0"')
        page.screenshot(path=out/'fullscreen.png')
        page.set_viewport_size({'width':896,'height':534})
        page.wait_for_function('document.querySelector("#fx").width>document.querySelector("#fx").height')
        page.screenshot(path=out/'landscape.png')
        page.mouse.click(24,190)
        page.locator('#fullscreen').click(force=True)
        page.wait_for_function('!document.fullscreenElement')
    browser.close()
    assert not errors, errors
