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

export function makeGate(g:DropGate,metal:THREE.Material,iron:THREE.Material,lit:THREE.Material){
  const group=new THREE.Group(),face:Parts=[],rim:Parts=[],marks:Parts=[];
  for(const {x,y,d,w,h,l} of g.blocks){
    face.push(box(x,-y,w,h,-d,l));
    const top=-d+l/2;
    for(const sign of [-1,1]){
      rim.push(box(x,-y+sign*(h/2-.09),w,.18,top,.06));
      rim.push(box(x+sign*(w/2-.09),-y,.18,h,top,.06));
      marks.push(box(x,-y+sign*(h/2-.1),w*.75,.07,top+.04,.04));
      marks.push(box(x+sign*(w/2-.1),-y,.07,h*.75,top+.04,.04));
    }
    for(let i=-.32;i<.33;i+=.16){
      marks.push(new THREE.BoxGeometry(.13,.5,.035).rotateZ(-.55)
        .translate(x+(w>h?w*i:0),-y+(h>=w?h*i:0),top+.025));
    }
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
