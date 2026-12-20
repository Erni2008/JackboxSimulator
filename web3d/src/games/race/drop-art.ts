import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import type {DropGate} from './drop-course';

export const sectors=[
  {light:0xffae51,shaft:'castle_brick_07',fog:0x26130f},
  {light:0x52e6ff,shaft:'metal_plate_02',fog:0x061631},
  {light:0xff4832,shaft:'mossy_brick',fog:0x2b0816}
];

type Parts=THREE.BufferGeometry[];
const box=(x:number,y:number,w:number,h:number,z:number,thickness:number)=>
  new THREE.BoxGeometry(w,h,thickness).translate(x,y,z);
function add(group:THREE.Object3D,parts:Parts,mat:THREE.Material){
  const merged=mergeGeometries(parts);
  for(const g of parts)g.dispose();
  const mesh=new THREE.Mesh(merged,mat);
  group.add(mesh);
  return mesh;
}

// All moving parts are rigid, with the same pivot as the collision opening.
// Merge trim, screws and illuminated markings by material at load time.
export function makeGate(g:DropGate,metal:THREE.Material,iron:THREE.Material,lit:THREE.Material){
  const group=new THREE.Group(),face:Parts=[],rim:Parts=[],marks:Parts=[];
  const r=g.half;
  if(g.sector===0){
    face.push(new THREE.RingGeometry(r,14,72));
    rim.push(new THREE.TorusGeometry(r+.34,.23,8,64),
      new THREE.TorusGeometry(r+.9,.08,6,64),new THREE.TorusGeometry(r+2.25,.1,6,64));
    marks.push(new THREE.TorusGeometry(r+.045,.068,6,64));
    for(let i=0;i<24;i++){
      const a=i*Math.PI/12;
      rim.push(box(0,r+4,.095,6.1,.035,.1).rotateZ(a));
      rim.push(new THREE.SphereGeometry(.115,6,4).translate(0,r+.34,.22).rotateZ(a));
      marks.push(box(0,r+.74,i%3===0?.14:.055,i%3===0?.29:.14,.09,.06).rotateZ(a));
    }
  }else{
    for(let i=0;i<4;i++){
      const a=i*Math.PI/2;
      // Four interlocking plates, extending past the shaft at every rotation.
      face.push(box((14-r)/2,(14+r)/2,14+r,14-r,-.24,.48).rotateZ(a));
      rim.push(box(0,r+.23,2*r+.42,.42,.09,.24).rotateZ(a));
      marks.push(box(0,r+.055,2*r+.1,.11,.235,.06).rotateZ(a));
      for(let j=-3;j<=3;j++){
        rim.push(new THREE.SphereGeometry(.078,6,4).translate(j*r/3,r+.29,.2).rotateZ(a));
        marks.push(box(0,0,.14,.48,.06,.065).rotateZ(.57).translate(j*r/3,r+.79,0).rotateZ(a));
      }
      for(const side of [-1,1]){
        rim.push(box(side*(r+.37),r+4,.22,7.88,.08,.2).rotateZ(a));
        if(g.sector===2)marks.push(box(side*(r+.37),r+2,.065,2.4,.2,.04).rotateZ(a));
      }
    }
    if(g.sector===2){
      rim.push(new THREE.TorusGeometry(r*1.5+1,.18,8,64));
      for(let i=0;i<32;i++)rim.push(box(0,r*1.5+1.22,.3,.38,.07,.2).rotateZ(i*Math.PI/16));
    }
  }
  // World-space grain keeps the scale of the iron consistent across the seams.
  for(const geometry of face){
    const pos=geometry.attributes.position,uv=geometry.attributes.uv;
    for(let i=0;i<pos.count;i++)uv.setXY(i,pos.getX(i)/4,pos.getY(i)/4);
  }
  add(group,face,metal);add(group,rim,iron);add(group,marks,lit);
  return group;
}

export function buildWalls(scene:THREE.Scene,texture:(name:string)=>THREE.Texture){
  const iron=new THREE.MeshStandardMaterial({color:0x504147,metalness:.28,roughness:.65});
  const pipes:Parts=[];
  for(let i=0;i<4;i++){
    const angle=i*Math.PI/2;
    for(const x of [-4.6,-4.2,4.6]){
      pipes.push(new THREE.CylinderGeometry(.13,.13,260,8).rotateX(Math.PI/2).translate(x,5.75,-100).rotateZ(angle));
      for(let d=-20;d<208;d+=8)pipes.push(box(x,5.75,.38,.4,-d,.26).rotateZ(angle));
    }
  }
  add(scene,pipes,iron);
  sectors.forEach((s,j)=>{
    const start=[-32,64,128][j],end=[64,128,222][j];
    const map=texture(s.shaft);map.repeat.set(3,(end-start)/4);
    const mat=new THREE.MeshStandardMaterial({map,side:THREE.DoubleSide,color:0xb6b0ad});
    const wall:Parts[]=[];
    for(let i=0;i<4;i++)wall.push(new THREE.PlaneGeometry(12,end-start).rotateX(Math.PI/2)
      .translate(0,6,-(start+end)/2).rotateZ(i*Math.PI/2));
    add(scene,wall,mat);
  });
}
