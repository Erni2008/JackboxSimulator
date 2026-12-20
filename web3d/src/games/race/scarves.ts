import * as T from 'three';

// Neck height in the spine frame, collar radii, cloth, worn thread and length.
const patterns:Record<string,[number,number,number,number,number,number]>={
  pumpkin:[.169,.249,.25,0x762422,0xc88440,.48],
  plague_doctor:[.228,.224,.219,0x15413f,0xb49256,.42],
  skeleton:[.316,.174,.19,0x642738,0xc29d69,.49],
  voodoo:[.086,.096,.095,0x69232d,0xc2a462,.31],
  zombie:[.247,.157,.181,0x384437,0x999064,.31]
};
type Wave=(time:number,speed:number,turn:number)=>void;
const waves=new WeakMap<T.Object3D,Wave>();
export function ripple(root:T.Object3D,time:number,speed:number,turn=0){
  waves.get(root)?.(time,speed,turn);
}
export function scarf(root:T.Object3D,name:string){
  const spine=root.getObjectByName('spine'),pattern=patterns[name];
  if(!spine||!pattern)return;
  const [height,rx,rz,dye,thread,length]=pattern;
  const cloth=new T.Color(dye),gold=new T.Color(thread);
  const positions:number[]=[],colors:number[]=[],indices:number[]=[];
  function vertex(x:number,y:number,z:number,shade:number,trim=false){
    positions.push(x,y,z);
    const c=trim?gold:cloth;
    colors.push(c.r*shade,c.g*shade,c.b*shade);
  }
  function patch(start:number,cols:number,rows:number){
    for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){
      const a=start+i*(cols+1)+j,b=a+cols+1;
      indices.push(a,b,a+1,b,b+1,a+1);
    }
  }
  // Overlapping rolled folds with a sunken inner edge.
  const profile=[[.69,-.036],[.87,-.065],[.96,-.05],[1,-.03],[.93,-.016],[1.02,.002],[.96,.018],[1,.039],[.94,.054],[.7,.044]];
  for(const [row,[radius,y]] of profile.entries())for(let j=0;j<=32;j++){
    const a=2*Math.PI*j/32,fold=radius+.028*Math.sin(a*5+y*33);
    vertex(rx*Math.sin(a)*fold,height+y+.027*Math.sin(a+y*8)-.052*Math.max(0,Math.cos(a)),rz*Math.cos(a)*fold,
      row===4||row===6?.47:.91+.08*Math.sin(a*7),row===2&&j%3!==0);
  }
  patch(0,32,profile.length-1);
  const start=positions.length/3,rows=16,cols=8;
  for(let n=0;n<2;n++){
    patch(positions.length/3,cols,rows);
    for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){
      vertex(0,0,0,.72+.24*Math.cos(j*2.7+i*.36), (j===1||j===7||i===14)&& (i+j*3)%7!==0);
    }
  }
  const geo=new T.BufferGeometry();
  const p=new T.Float32BufferAttribute(positions,3).setUsage(T.DynamicDrawUsage);
  geo.setAttribute('position',p);
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geo.setIndex(indices);
  const mesh=new T.Mesh(geo,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.91}));
  mesh.frustumCulled=false;
  spine.add(mesh);
  const wave:Wave=(time,speed,turn)=>{
    const drive=Math.min(1,speed/8);
    let id=start;
    for(let n=0;n<2;n++){
      const sign=n?1:-1,len=length*(n?.74:1);
      for(let i=0;i<=rows;i++){
        const t=i/rows,phase=time*5+drive*.8-t*6+n;
        const bend=Math.sin(phase),lift=drive*.62+.07*bend;
        const x=sign*(rx*.32+t*.084)+t*t*(.043*bend+turn*.12);
        for(let j=0;j<=cols;j++){
          const u=j/cols-.5;
          const fray=i===rows?.037*Math.sin(13*j+n*2.7+j*j):0;
          const drop=(len+fray)*t;
          p.setXYZ(id++,x+u*rx*.68,height-.013-drop*(1-lift*.54)+t*.022*Math.cos(phase+u),
            -rz*(1.01+.31*Math.sin(t*2))-drop*(.29+lift)+.012*Math.cos(u*9+t*4)+.034*u*bend);
        }
      }
    }
    p.needsUpdate=true;
    geo.computeVertexNormals();
  };
  waves.set(root,wave);
  wave(0,0,0);
}
