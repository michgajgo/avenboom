// Seconds along one continuous front, measured in each Blender bone's
// rest space. Values match at the two ends of each joint. Negative is
// reserved for the permanent core and independent weapon attachments.
export function arrival(name:string,x:number,y:number,z:number){
  const lateral=Math.abs(x)
  if(name==='Chest'){
    return .12+2.91*Math.hypot(x,y+.185,(z-.457)*.55)
  }
  if(name==='Spine')return 1.53-2.23*y+lateral*.94+.25*(.32-z)
  if(name==='Pelvis')return 2.76-y*1.68+lateral*.68
  if(name.startsWith('Shoulder'))return 1.94+.78*Math.hypot(x,y,z)+x*(name.endsWith('R')?1:-1)-y*.37
  if(name.startsWith('Upper'))return 1.98-y*1.82+.28*lateral
  if(name.startsWith('Elbow'))return 3.34-1.5*y
  if(name.startsWith('Fore'))return 3.34-1.92*y
  if(name.startsWith('Palm'))return 4.62-1.78*y
  if(name.startsWith('Finger'))return 5.04-y*2+.17*(Number(name.slice(7))%3)
  if(name.startsWith('Thigh'))return 2.98-y*1.51+lateral*.43
  if(name.startsWith('Knee'))return 4.62-y*1.56
  if(name.startsWith('Shin'))return 4.65-y*1.56
  if(name.startsWith('Boot'))return 6.29-y*1.47+z*.64
  if(name==='Neck')return 5.32+y*1.8
  if(name==='Cowl')return 6.19+y*1.83+.23*z
  if(name==='Visor')return 7.68-3.05*lateral-1.88*Math.abs(y+.017)
  return -2
}
