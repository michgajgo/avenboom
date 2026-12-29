export type Matte={pixels:Uint8Array,width:number,height:number}

// Small chamfer distance field. R and G point towards a nearby patch of the
// background, B stores the soft silhouette. No camera pixels leave the device.
export function makeMatte(mask:Float32Array,w:number,h:number):Matte{
  const scale=Math.min(1,244/Math.max(w,h))
  const width=Math.max(2,Math.round(w*scale)),height=Math.max(2,Math.round(h*scale))
  const n=width*height,pixels=new Uint8Array(n*4)
  const alphaMap=new Uint8Array(n)
  const dist=new Uint16Array(n)
  const index=new Uint32Array(n)
  for(let y=0;y<height;y++){
    let row=Math.min(h-1,Math.floor(y/scale))*w
    for(let x=0;x<width;x++){
      const i=y*width+x
      const alpha=mask[row+Math.min(w-1,Math.floor(x/scale))]
      alphaMap[i]=Math.min(255,Math.max(0,alpha*255))
      pixels[4*i+3]=255
      index[i]=i
    }
  }
  // Expand very soft edges a couple of texels to cover flyaway hair.
  for(let i=0;i<n;i++){
    let a=alphaMap[i]
    const x=i%width
    if(x>1&&x<width-2&&i>=width*2&&i<n-width*2){
      a=Math.max(a,alphaMap[i-1],alphaMap[i+1],alphaMap[i-width],alphaMap[i+width],
        alphaMap[i-width-1],alphaMap[i-width+1],alphaMap[i+width-1],alphaMap[i+width+1],
        alphaMap[i-2]*.69,alphaMap[i+2]*.69,alphaMap[i-2*width]*.69,alphaMap[i+2*width]*.69)
    }
    pixels[i*4+2]=a
    dist[i]=a>8?30000:0
  }
  function step(i:number,j:number,cost:number){
    if(dist[j]+cost<dist[i]){
      dist[i]=dist[j]+cost
      index[i]=index[j]
    }
  }
  for(let i=0;i<n;i++){
    if(!dist[i])continue
    const x=i%width
    if(x)step(i,i-1,3)
    if(i>=width){
      step(i,i-width,3)
      if(x)step(i,i-width-1,4)
      if(x<width-1)step(i,i-width+1,4)
    }
  }
  for(let i=n-1;i>=0;i--){
    if(dist[i]){
      const x=i%width
      if(x+1<width)step(i,i+1,3)
      if(i<n-width){
        step(i,i+width,3)
        if(x)step(i,i+width-1,4)
        if(x+1<width)step(i,i+width+1,4)
      }
      const j=index[i]
      pixels[i*4]=128+Math.max(-127,Math.min(127,(j%width)-x))
      pixels[i*4+1]=128+Math.max(-127,Math.min(127,Math.floor(j/width)-Math.floor(i/width)))
    } else pixels[i*4]=pixels[i*4+1]=128
  }
  // Smooth adjacent displacement samples so a change in the nearest
  // background pixel does not leave a staircase along the silhouette.
  const original=pixels.slice()
  for(let i=width+1;i<n-width-1;i++){
    if(dist[i]<7||i%width<1||i%width>=width-1)continue
    for(let k=4*i;k<4*i+2;k++){
      pixels[k]=(original[k]*4+original[k-4]+original[k+4]+original[k-4*width]+original[k+4*width])/8
    }
  }
  return {width,height,pixels}
}
