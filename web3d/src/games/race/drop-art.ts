import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import type {DropGate} from './drop-course';

export const sectors=[
  {light:0xbafa70,fog:0x9adaff},
  {light:0xffcc79,fog:0xf9ceb0},
  {light:0x83fffa,fog:0x948be3}
];

// Generate repeatable stone, sod and mineral tiles once, including mipmaps for distant islands.
function tile(base:number,seed:number){
  const data=new Uint8Array(32*32*4);
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)>>>8)/16777216;
  const cells=Array.from({length:64},()=>random()*.23);
  for(let y=0;y<32;y++)for(let x=0;x<32;x++){
    const i=4*(x+y*32);
    const edge=x===0||y===0?.68:x===31||y===31?1.12:1;
    const gain=(.74+cells[(x>>2)+(y>>2)*8]+random()*.22)*edge;
    for(let j=0;j<3;j++)data[i+j]=Math.min(255,((base>>(16-j*8))&255)*gain);
    data[i+3]=255;
  }
  const map=new THREE.DataTexture(data,32,32);
  map.colorSpace=THREE.SRGBColorSpace;
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.magFilter=THREE.NearestFilter;map.minFilter=THREE.NearestMipmapLinearFilter;
  map.generateMipmaps=true;map.needsUpdate=true;
  return new THREE.MeshLambertMaterial({map});
}
export function terrain(){
  return [[0x966347,0x82c941,0x477f37],[0xa35a40,0xffcb78,0xda7944],
    [0x51417c,0x78edee,0x8e66cc]].map((row,i)=>row.map(c=>tile(c,i+c)));
}
type Parts=THREE.BufferGeometry[];
function block(x:number,y:number,z:number,w:number,h:number,l:number){
  const geo=new THREE.BoxGeometry(w,h,l);
  const uv=geo.attributes.uv;
  for(let i=0;i<uv.count;i++){
    const u=i<8?l:w,v=i>=8&&i<16?l:h;
    uv.setXY(i,uv.getX(i)*Math.max(1,Math.round(u)),uv.getY(i)*Math.max(1,Math.round(v)));
  }
  return geo.translate(x,y,z);
}
function batch(group:THREE.Object3D,parts:Parts,mat:THREE.Material){
  if(!parts.length)return;
  group.add(new THREE.Mesh(mergeGeometries(parts),mat));
  for(const geo of parts)geo.dispose();
}
export function makeGate(g:DropGate,mats:THREE.Material[]){
  const group=new THREE.Group(),layers:Parts[]=[[],[],[]];
  for(const {x,y,d,w,h,l} of g.blocks){
    const top=-d+l/2;
    const cap=Math.min(.32,l*.32);
    layers[0].push(block(x,-y,-d-cap/2,w,h,l-cap));
    layers[1].push(block(x,-y,top-cap/2,w,h,cap));
    // Cut stone inset into the top surface, inside the collision bounds.
    const inset=Math.min(.16,w*.15,h*.15);
    layers[2].push(block(x,-y,top-.012,w-inset*2,h-inset*2,.032));
  }
  layers.forEach((parts,i)=>batch(group,parts,mats[i]));
  return group;
}

// Distant mesas stay outside the playable volume. Batch by region and material.
export function buildValley(scene:THREE.Scene,palettes:THREE.Material[][]){
  for(let zone=0;zone<3;zone++){
    const parts:Parts[]=[[],[],[]];
    for(let j=0;j<36;j++){
      const a=j*2.39996+zone,r=13+j*7%14;
      const x=Math.round(Math.cos(a)*r),y=Math.round(Math.sin(a)*r);
      const z=8-zone*68-j*2,w=4+j%6;
      for(let k=0;k<4;k++){
        const size=w-k;
        parts[0].push(block(x,y,z-1-k*2,size,size,2));
      }
      parts[1].push(block(x,y,z+.25,w,w,.5));
      if(zone===0){
        parts[0].push(block(x,y,z+2,1,1,3));
        parts[2].push(block(x,y,z+4,4,4,2),block(x,y,z+5.5,2,2,1));
      }else if(zone===1){
        for(const s of [-1,1])parts[2].push(block(x+s*1.5,y,z+3,1,1,5));
        parts[1].push(block(x,y,z+6,5,1,1));
      }else for(let k=-1;k<=1;k++){
        const height=6-Math.abs(k)*3;
        parts[2].push(block(x+k,y,z+.5+height/2,.95,.95,height));
      }
    }
    parts.forEach((p,i)=>batch(scene,p,palettes[zone][i]));
  }
}
