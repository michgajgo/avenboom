// Run after npm ci and the Blender export. Keep large generated assets out of source control.
import {copyFileSync,cpSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const art='Assets/Avenboom/Generated', vision='Assets/StreamingAssets/Vision';
for (const dir of [art,vision]) mkdirSync(dir,{recursive:true});
for (const file of ['Web.fbx','assembly.json']) copyFileSync('../blender/exports/'+file,art+'/'+file);
copyFileSync('../blender/textures/armor_shell/HexNormal.png',art+'/HexNormal.png');
const pkg='../node_modules/@mediapipe/tasks-vision/';
cpSync(pkg+'wasm',vision+'/wasm',{recursive:true});
copyFileSync(pkg+'vision_bundle.mjs',vision+'/vision.mjs');
for (const f of ['face_landmarker.task','pose_landmarker_lite.task','pose_landmarker_full.task','hand_landmarker.task']) copyFileSync('../public/models/'+f,vision+'/'+f);
cpSync('../public/licenses',vision+'/licenses',{recursive:true});
const model=execFileSync('curl',['-fsSL','--retry','3','https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite'],{maxBuffer:4*1024*1024});
if(createHash('sha256').update(model).digest('hex')!=='191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b') throw Error('Bad segmenter checksum');
writeFileSync(vision+'/person.tflite',model);
const spec=JSON.parse(readFileSync(art+'/assembly.json'));
const ids=new Set(spec.parts.map(p=>p.id));
if(ids.size!==96||spec.reference.length!==15||spec.parts.some(p=>p.parent&&!ids.has(p.parent))||spec.duration!==4.2||spec.retract!==2.4)
  throw Error('Run the nano Blender master + validate jobs before staging');
console.log('Unity input ready:',spec.parts.length,'meshes');
