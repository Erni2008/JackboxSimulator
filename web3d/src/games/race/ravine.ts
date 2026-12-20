import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// Outside the playable bounds. Independent seed so decoration never affects obstacles.
export function ravine(scene:T.Scene,end:number,rock:T.Material,brick:T.Material,night:boolean){
  let seed=98117;
  const rand=()=> (seed=seed*16807%2147483647)/2147483647;
  const verts:number[]=[],uv:number[]=[],indices:number[]=[];
  const base=night?-6:-39;
  const points=night?[25,33,42,49,60,78,100,150]:[13,21,26,30,37,44,58,77,105,155];
  for(const side of [-1,1]){
    for(let z=-68;z<end+170;z+=3){
      const valley=Math.sin(z*.039+side*2)*6+Math.sin(z*.097)*3+Math.sin(z*.24)*1.6;
      for(let j=0;j<points.length;j++){
        const d=points[j],x=side*(d+Math.sin(z*.08+side)*2+rand()*2);
        const y=night?[-6,-3,-1,1,3,11,15,37][j]:[-39,-34,-19,-10,-8,-3,6,9,24,51][j];
        const h=j===0?base:y+valley*Math.min(1,j/3)+(rand()-.5)*(j<6?4:10);
        const i=verts.length/3;
        verts.push(x,h,z);
        uv.push(z/8,(d+h*.65)/9);
        if(z>-68 && j>0){
          const a=i-points.length;
          indices.push(i,a,i-1,a,a-1,i-1);
        }
      }
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(verts,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.setIndex(indices);geo.computeVertexNormals();
  const stone=rock.clone() as T.MeshStandardMaterial;
  stone.userData.valley=!night;
  stone.side=T.DoubleSide;
  stone.color.set(night?0x464e54:0x858283);
  scene.add(new T.Mesh(geo,stone));

  // Broken aqueduct spans, thickened arch stones and uneven masonry courses.
  const pieces:T.BufferGeometry[]=[];
  function add(shape:T.BufferGeometry,x:number,y:number,z:number){
    const g=shape.index?shape.toNonIndexed():shape;
    g.translate(x,y,z);
    const {position:p,normal:n,uv:t}=g.attributes;
    for(let i=0;i<p.count;i++){
      const u=Math.abs(n.getX(i))>.55?p.getZ(i):p.getX(i);
      t.setXY(i,u/4,(Math.abs(n.getY(i))>.65?p.getZ(i):p.getY(i))/4);
    }
    pieces.push(g);
  }
  for(const side of [-1,1]){
    for(let start=side===1?10:70;start<end+70;start+=112){
      const x=side*(night?37:30+rand()*6),y=(night?3:6)+rand()*5;
      for(let j=0;j<5;j++){
        const z=start+16*j;
        const broken=j===4;
        const top=broken?y-5:y;
        add(new T.BoxGeometry(4.4,top-base,4),x,(top+base)/2,z);
        add(new T.BoxGeometry(5.1,.68,4.7),x,top,z);
        if(broken)continue;
        add(new T.BoxGeometry(4.1,7,3.8),x,y+3.5,z);
        const count=j===3?4:17;
        for(let k=0;k<count;k++){
          const a=(k+.5)*Math.PI/17;
          const block=new T.BoxGeometry(4.25,1.35,1.27).rotateX(a-Math.PI/2);
          add(block,x,y+6.68*Math.sin(a),z+8-6.68*Math.cos(a));
        }
        if(j===3)continue;
        add(new T.BoxGeometry(4.6,1.25,16),x,y+7.86,z+8);
        for(let k=0;k<8;k++) if(rand()>.26)
          add(new T.BoxGeometry(.83,.58+rand()*.65,1.97),x-side*1.78,y+8.66,z+1+2*k);
      }
    }
  }
  const masonry=brick.clone() as T.MeshStandardMaterial;
  masonry.userData.valley=!night;
  masonry.color.set(night?0x635c60:0x8a8180);
  scene.add(new T.Mesh(mergeGeometries(pieces)!,masonry));
}
