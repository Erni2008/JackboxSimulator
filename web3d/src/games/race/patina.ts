import * as T from 'three';

// Three seamless scales of wear packed into a single mipmapped texture.
// The same tile is reused for every runner, including in the turntable.
let tile:T.DataTexture|undefined;
export function patina(){
  if(tile)return tile;
  const size=256, data=new Uint8Array(size*size*4);
  let seed=8141;
  for(const [ch,n] of [8,42,256].entries()){
    const values=Float32Array.from({length:n*n},()=> (seed=seed*16807%2147483647)/2147483647);
    const get=(x:number,y:number)=>values[(x%n)+(y%n)*n];
    for(let i=0;i<size*size;i++){
      const u=i%size*n/size,v=Math.floor(i/size)*n/size,x=Math.floor(u),y=Math.floor(v);
      const f=T.MathUtils.smoothstep(u-x,0,1),g=T.MathUtils.smoothstep(v-y,0,1);
      data[4*i+ch]=255*T.MathUtils.lerp(T.MathUtils.lerp(get(x,y),get(x+1,y),f),
        T.MathUtils.lerp(get(x,y+1),get(x+1,y+1),f),g);
      data[4*i+3]=255;
    }
  }
  tile=new T.DataTexture(data,size,size);
  tile.wrapS=tile.wrapT=T.RepeatWrapping;
  tile.generateMipmaps=true;
  tile.minFilter=T.LinearMipmapLinearFilter;tile.magFilter=T.LinearFilter;
  tile.needsUpdate=true;
  return tile;
}
