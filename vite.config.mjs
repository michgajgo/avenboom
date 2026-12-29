import {defineConfig} from 'vite'
import {copyFileSync, mkdirSync, readdirSync} from 'node:fs'
const wasm = 'node_modules/@mediapipe/tasks-vision/wasm'
mkdirSync('public/wasm', {recursive:true})
for (const f of readdirSync(wasm)) copyFileSync(wasm+'/'+f, 'public/wasm/'+f)
export default defineConfig({
  base:'./',
  worker:{format:'es'},
  build:{target:'es2022',chunkSizeWarningLimit:650}
})
