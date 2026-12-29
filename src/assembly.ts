// Shared arrival clock for the rigid mesh, the real silhouette and GPU spray.
export const wave={core:.05,chest:.35,shoulder:.59,elbow:1.02,wrist:1.43,hand:1.75,
  hip:1.45,knee:2.04,ankle:2.65,toe:2.95,neck:2.8,cowl:3.22,brow:3.85,seal:4.2}
export function transit(a:number,b:number,t:number){
  t=Math.min(1,Math.max(0,t))
  return a+(b-a)*t*(.64+.36*t*(3-2*t))
}
export function arrival(name:string,x:number,y:number,z:number){
  const w=wave,d=Math.abs(x)
  if(name==='Chest')return transit(w.core,w.shoulder,Math.hypot(x,y+.337,(z-.421)*.45)/.67)
  if(name==='Spine')return transit(.58,1.24,.43-y+.12*d)
  if(name==='Pelvis')return transit(1.17,w.hip,.62-y+.2*d)
  if(name.startsWith('Shoulder'))return w.shoulder+.24*Math.hypot(x,y,z)-y*.17
  if(name.startsWith('Upper'))return transit(w.shoulder,w.elbow,-y/.66)
  if(name.startsWith('Elbow'))return w.elbow-y*.4
  if(name.startsWith('Fore'))return transit(w.elbow,w.wrist,-y/.64)
  if(name.startsWith('Palm'))return transit(w.wrist,1.59,-y/.22)
  if(name.startsWith('Finger'))return transit(1.59,w.hand,(Number(name.slice(7))%3-y/.084)/3)
  if(name.startsWith('Thigh'))return transit(w.hip,w.knee,-y/1.16)
  if(name.startsWith('Knee'))return w.knee-y*.5
  if(name.startsWith('Shin'))return transit(w.knee,w.ankle,-y/1.1)
  if(name.startsWith('Boot'))return transit(w.ankle,w.toe,-2*y+1.6*z)
  if(name==='Neck')return transit(w.neck,w.cowl,y/.39)
  if(name==='Cowl')return transit(w.cowl,w.brow,.44+1.5*y+.41*z)
  if(name==='Visor')return transit(w.brow,4.14,.52-1.8*y-.6*d)
  return -2
}
