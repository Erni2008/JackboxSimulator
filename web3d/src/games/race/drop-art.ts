import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import type {Block,DropGate} from './drop-course';

export const sectors=[
  {light:0xbafa70,fog:0x9adaff},
  {light:0xffcc79,fog:0xf9ceb0},
  {light:0x83fffa,fog:0x948be3}
];

// Four blocks per repeat in each direction. The map is generated once at load.
function tile(zone:number,layer:number){
  const colors=[
    [[0x573427,0x714431,0x89553a,0xa3704b,0xc29266],
     [0x447235,0x58903d,0x78ac43,0x91c950,0xb2d960],
     [0x275437,0x39703b,0x50923b,0x69aa42,0x97c654]],
    [[0x673839,0x8b4640,0xb36249,0xc87954,0xe29b62],
     [0xa15a36,0xc2814b,0xe3aa64,0xf5c985,0xffdfa4],
     [0x874737,0xb86a42,0xd78b50,0xe9a75b,0xffcb80]],
    [[0x262540,0x39335e,0x534579,0x6a5599,0x8870ba],
     [0x246e99,0x33a0bf,0x5cd1d9,0x8beee5,0xd2fff9],
     [0x443570,0x594599,0x765fc8,0x987ae6,0xc5acff]]
  ][zone][layer];
  let seed=colors[0];
  const rand=(n:number)=>((seed=Math.imul(seed,1664525)+1013904223>>>0)>>>8)%n;
  const data=new Uint8Array(64*64*4);
  const patches=new Uint8Array(64*64).fill(2);
  for(let i=0;i<740;i++){
    const u=rand(64),v=rand(64),w=1+rand(4),h=1+rand(3);
    const tone=rand(7)===0?rand(2)*4:1+rand(3);
    for(let j=0;j<h;j++)for(let k=0;k<w;k++)
      patches[((v+j)%64)*64+(u+k)%64]=tone;
  }
  for(let y=0;y<64;y++)for(let x=0;x<64;x++){
    const u=x%16,v=y%16,i=y*64+x;
    let tone=patches[i],gain=.95+rand(9)*.01;
    if(zone===0){
      if(layer===0&&rand(43)===0)tone=4;
      if(layer>0&&rand(26)===0)tone=rand(2)?4:0;
    }else if(zone===1){
      const seam=(x+8*Math.floor(y/8))%16;
      if(!seam||y%8===0)gain*=.61;
      else if(seam===1||y%8===7)gain*=1.13;
      else if(rand(4))tone=2;
    }else{
      const vein=(x+Math.abs(y%24-12)+Math.floor(y/4)+patches[i]*2)%19;
      if(vein<2&&tone>=2)tone=layer?4:3;
      else if(vein<5)gain*=.78;
    }
    if(!u||!v)gain*=.87;
    else if(u===15||v===15)gain*=1.06;
    for(let k=0;k<3;k++)data[i*4+k]=Math.min(255,((colors[tone]>>(16-k*8))&255)*gain);
    data[i*4+3]=255;
  }
  const map=new THREE.DataTexture(data,64,64);
  map.colorSpace=THREE.SRGBColorSpace;
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.magFilter=THREE.NearestFilter;map.minFilter=THREE.NearestMipmapLinearFilter;
  map.generateMipmaps=true;map.needsUpdate=true;
  return new THREE.MeshLambertMaterial({map,vertexColors:true});
}
// Reuse the race texture sets. Keep procedural tiles available for slow or failed loads.
export async function terrain(renderer:THREE.WebGLRenderer){
  const loader=new THREE.TextureLoader();
  const anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
  const names=['forest_ground_04','leafy_grass','castle_brick_07','mossy_brick','rock_face_03'];
  const packs=new Map<string,THREE.Texture[]>();
  let closed=false;
  async function load(name:string){
    const files=await Promise.allSettled(['diffuse','nor_gl','arm'].map(f=>loader.loadAsync(`tex/${name}/${f}.jpg`)));
    const textures=files.flatMap(f=>f.status==='fulfilled'?[f.value]:[]);
    if(closed||textures.length!==3){
      textures.forEach(t=>t.dispose());
      return;
    }
    textures[0].colorSpace=THREE.SRGBColorSpace;
    for(const t of textures){
      t.anisotropy=anisotropy;
      t.wrapS=t.wrapT=THREE.RepeatWrapping;
    }
    packs.set(name,textures);
  }
  await Promise.race([Promise.all(names.map(load)),new Promise(resolve=>setTimeout(resolve,2400))]);
  closed=true;
  const ids=[[0,1,1],[3,2,2],[4,4,4]];
  const tint=[[0xffdda8,0xacffaf,0x93d463],[0xc6997a,0xffd69a,0xda915a],[0x8c7ea6,0x7ceeff,0x927acb]];
  return ids.map((row,zone)=>row.map((id,layer)=>{
    const maps=packs.get(names[id]);
    if(!maps)return tile(zone,layer);
    const [map,normalMap,arm]=maps;
    const strength=zone===0?.68:.95;
    return new THREE.MeshStandardMaterial({
      map,normalMap,normalScale:new THREE.Vector2(strength,strength),
      roughnessMap:arm,roughness:zone===2?.48:1,aoMap:arm,aoMapIntensity:.74,
      vertexColors:true,color:tint[zone][layer],
      emissive:zone===2&&layer===1?0x0b4352:0,emissiveMap:zone===2&&layer===1?map:null
    });
  }));
}

// Project the boxes towards the sun once, in world space. A small penumbra
// and edge darkening keep the silhouette readable at fast falling speeds.
function litTop(b:Block,casters:Block[]){
  const {w,h,x,y,d,l}=b;
  const depth=d-l/2;
  const geo=new THREE.PlaneGeometry(w,h,Math.ceil(w*4),Math.ceil(h*4)).translate(x,-y,-depth);
  const pos=geo.attributes.position,uv=geo.attributes.uv;
  const colors=[];
  for(let i=0;i<pos.count;i++){
    const px=pos.getX(i),py=pos.getY(i);
    uv.setXY(i,px/4,py/4);
    let shadow=0;
    for(const other of casters){
      const gap=depth-other.d-other.l/2;
      if(gap<=0||gap>18)continue;
      const dx=Math.abs(px+gap*.25-other.x)-other.w/2;
      const dy=Math.abs(py+gap*.5+other.y)-other.h/2;
      const blur=.16+.045*gap;
      shadow=Math.max(shadow,THREE.MathUtils.clamp(.5-Math.max(dx,dy)/blur,0,1));
    }
    const edge=Math.min(w/2-Math.abs(px-x),h/2-Math.abs(py+y));
    const k=edge<.01?.78:1;
    colors.push(k*(1-.64*shadow),k*(1-.57*shadow),k*(1-.43*shadow));
  }
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  return geo;
}
type Parts=THREE.BufferGeometry[];
function block(x:number,y:number,z:number,w:number,h:number,l:number){
  const geo=new THREE.BoxGeometry(w,h,l);
  const uv=geo.attributes.uv, pos=geo.attributes.position;
  const shades=[];
  for(let i=0;i<uv.count;i++){
    const u=i<8?l:w,v=i>=8&&i<16?l:h;
    uv.setXY(i,(uv.getX(i)*u+Math.floor(x))/4,(uv.getY(i)*v+Math.floor(y+z))/4);
    // Bake a darker underside and two distinct side values into the vertices.
    const light=i>=16?(i<20?1:.42):(i<8?.81:.68)*(pos.getZ(i)>0?1:.68);
    shades.push(light,light,light);
  }
  geo.setAttribute('color',new THREE.Float32BufferAttribute(shades,3));
  return geo.translate(x,y,z);
}
function batch(group:THREE.Object3D,parts:Parts,mat:THREE.Material){
  if(!parts.length)return;
  group.add(new THREE.Mesh(mergeGeometries(parts),mat));
  for(const geo of parts)geo.dispose();
}
export function makeGate(g:DropGate,mats:THREE.Material[],previous?:DropGate){
  const group=new THREE.Group(),layers:Parts[]=[[],[],[]];
  const casters=[...(previous?.blocks??[]),...g.blocks];
  for(const b of g.blocks){
    const {x,y,d,w,h,l}=b;
    const top=-d+l/2;
    const cap=Math.min(.25,l*.3);
    const base=block(x,-y,-d-cap/2,w,h,l-cap);
    const edge=block(x,-y,top-cap/2,w,h,cap);
    // Only the four side faces of the rim and the exposed base faces are needed.
    const indices=Array.from(base.index!.array);
    base.setIndex([...indices.slice(0,24),...indices.slice(30)]);
    edge.setIndex(indices.slice(0,24));
    const surface=litTop(b,casters);
    layers[0].push(base);
    layers[1].push(surface);
    layers[2].push(edge);
  }
  layers.forEach((parts,i)=>batch(group,parts,mats[i]));
  if(g.sector===0){
    const blades=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
    blades.clippingPlanes=mats[0].clippingPlanes;
    group.add(new THREE.Mesh(grass(g),blades));
  }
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

// A single field of tapered grass for each island group, with no collision volume.
function grass(g:DropGate){
  const vertices:number[]=[],colors:number[]=[];
  let seed=341+g.index;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)>>>8)/16777216;
  for(const b of g.blocks){
    const z=-b.d+b.l/2;
    for(let n=0;n<Math.ceil((b.w+b.h)*6);n++){
      const side=n%2===0;
      const sign=rand()>.5?1:-1;
      const x=b.x+(side?sign*(b.w/2-.04-rand()*.13):(rand()-.5)*b.w);
      const y=-b.y+(side?(rand()-.5)*b.h:sign*(b.h/2-.04-rand()*.13));
      const tone=.55+rand()*.45;
      for(let j=0;j<5;j++){
        const angle=rand()*Math.PI*2;
        const u=Math.cos(angle),v=Math.sin(angle),h=.06+rand()*.21;
        vertices.push(x-v*.026,y+u*.026,z,x+v*.026,y-u*.026,z,x+u*h*.69,y+v*h*.69,z+h);
        colors.push(.052,.085,.014,.078,.115,.022,.46*tone,.75*tone,.12*tone);
      }
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  return geo;
}

// A repeating, multi-scale noise field keeps the distant cloud layer to one draw.
export function cloudDeck(color:THREE.Color){
  const size=256,field=new Float32Array(size*size);
  let seed=31;
  for(let m=4;m<=128;m*=2){
    const grid=Float32Array.from({length:m*m},()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)>>>8)/16777216);
    const value=(x:number,y:number)=>grid[(y%m)*m+x%m];
    const smooth=(t:number)=>t*t*(3-2*t);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const u=x*m/size,v=y*m/size,a=Math.floor(u),b=Math.floor(v);
      const fx=smooth(u-a),fy=smooth(v-b);
      const row=(j:number)=>value(a,j)*(1-fx)+value(a+1,j)*fx;
      field[y*size+x]+=(row(b)*(1-fy)+row(b+1)*fy-.5)*Math.pow(4/m,.75);
    }
  }
  const noise=new THREE.DataTexture(Uint8Array.from(field,x=>THREE.MathUtils.clamp((x+.5)*255,0,255)),size,size,THREE.RedFormat);
  noise.magFilter=noise.minFilter=THREE.LinearFilter;
  noise.wrapS=noise.wrapT=THREE.RepeatWrapping;noise.needsUpdate=true;
  const material=new THREE.ShaderMaterial({
    uniforms:{sky:{value:color},clouds:{value:noise}},
    vertexShader:`varying vec2 v;
      void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 v;uniform vec3 sky;uniform sampler2D clouds;
      void main(){
        float n=texture2D(clouds,v*6.).r*.77+texture2D(clouds,v*15.).r*.23;
        float mist=smoothstep(.22,.86,n);
        vec3 col=mix(sky*.61,sky*1.04+vec3(.17,.14,.12),mist);
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`
  });
  const mesh=new THREE.Mesh(new THREE.PlaneGeometry(900,900),material);
  mesh.renderOrder=3;
  return mesh;
}
