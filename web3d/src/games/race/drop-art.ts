import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import type {Block,DropGate} from './drop-course';

export const sectors=[
  {light:0xbafa70,fog:0x9adaff},
  {light:0xffcc79,fog:0xf9ceb0},
  {light:0x83fffa,fog:0x88c4e6}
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
// Seamless fracture field. Bake it once rather than evaluating the nearest
// two ice cells for every fragment of every frame.
function iceMap(){
  const size=256,data=new Uint8Array(size*size*4);
  let seed=18753;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)>>>8)/16777216;
  const points=Array.from({length:27},()=>[rand(),rand()]);
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const u=i/size,v=j/size;
    const x=u+.013*Math.sin(v*31.416)+.004*Math.sin((u+v)*113.097);
    const y=v+.016*Math.cos(u*25.133)+.003*Math.cos(v*94.248);
    let first=2,second=2;
    for(const point of points){
      let dx=x-point[0],dy=y-point[1];
      dx-=Math.round(dx);dy-=Math.round(dy);
      const d=dx*dx+dy*dy;
      if(d<first){second=first;first=d;}
      else if(d<second)second=d;
    }
    const edge=Math.sqrt(second)-Math.sqrt(first);
    const vein=.48*Math.exp(-320*edge)+.24*Math.exp(-27*edge);
    const k=4*(i+j*size),frost=.12*rand()+vein+.1*Math.sin((u-v)*12.566);
    data[k]=Math.min(255,73+183*frost);
    data[k+1]=Math.min(255,163+103*frost);
    data[k+2]=Math.min(255,201+70*frost);
    data[k+3]=255;
  }
  const map=new THREE.DataTexture(data,size,size);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.colorSpace=THREE.SRGBColorSpace;
  map.magFilter=THREE.LinearFilter;map.minFilter=THREE.LinearMipmapLinearFilter;
  map.generateMipmaps=true;map.needsUpdate=true;
  return map;
}

// Reuse the race texture sets. Keep procedural tiles available for slow or failed loads.
export async function terrain(renderer:THREE.WebGLRenderer,level:number){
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
  const needed=level===1?[0,1,4]:level===2?[2,3,4]:level===3?[4]:[0,1,2,3,4];
  await Promise.race([Promise.all(needed.map(i=>load(names[i]))),new Promise(resolve=>setTimeout(resolve,2400))]);
  closed=true;
  const ids=[[0,1,1],[3,2,2],[4,4,4]];
  const tint=[[0xffdda8,0xacffaf,0x93d463],[0xc6997a,0xffd69a,0xda915a],[0x7094bf,0x9feaff,0x539dcb]];
  return ids.map((row,zone)=>row.map((id,layer)=>{
    const maps=packs.get(names[id]);
    if(!maps)return tile(zone,layer);
    const [map,normalMap,arm]=maps;
    if(zone===2&&layer===1&&(!level||level===3)){
      const ice=iceMap();
      return new THREE.MeshStandardMaterial({map:ice,normalMap,normalScale:new THREE.Vector2(.29,.29),
        roughness:.42,color:0xb7d4ee,vertexColors:true,emissive:0x143245,emissiveMap:ice});
    }
    const strength=zone===0?.68:.95;
    return new THREE.MeshStandardMaterial({
      map,normalMap,normalScale:new THREE.Vector2(strength,strength),
      roughnessMap:arm,roughness:zone===2?.48:1,aoMap:arm,aoMapIntensity:.74,
      vertexColors:true,color:tint[zone][layer]
    });
  }));
}

// Rings follow the same footprint the physics engine sweeps against.
function rockMesh(b:Block,casters:Block[],part:number){
  const outline=b.outline!,n=outline.length,top=-b.d+b.l/2;
  const pos:number[]=[],uv:number[]=[],colors:number[]=[],indices:number[]=[];
  const rings=part===1?6:1;
  const lip=Math.min(.32,b.l*.28);
  for(let j=0;j<=rings;j++)for(let i=0;i<n;i++){
    const p=outline[i],r=part===1?j/rings:1;
    const x=b.x+p.x*r,y=b.y+p.y*r;
    const seam=top-lip*(1+.48*Math.sin(i*6.97+b.d));
    // A low relief on the interior leaves the collision rim unchanged.
    const relief=.058*Math.sin(3*x+y)*Math.cos(y*4-b.d)*Math.sin(Math.PI*r);
    const z=part===1?top+relief:part===2?(j?seam:top):(j?top-b.l:seam);
    pos.push(x,-y,z);
    if(part===1)uv.push(x/3.3,-y/3.3);
    else uv.push((p.x+p.y*.63)/2.5,z/2.5);
    let shade=part===1?1-.19*r**6:part===2?.82:.74-.34*j;
    if(part===1)for(const other of casters){
      const gap=-top-other.d-other.l/2;
      if(gap<=0||gap>18)continue;
      const dx=(x+gap*.25-other.x)*2/other.w,dy=(y-gap*.5-other.y)*2/other.h;
      shade=Math.min(shade,.46+.54*THREE.MathUtils.smoothstep(dx*dx+dy*dy,.65,1.3));
    }
    if(part!==1)shade*=.87+.13*Math.cos(i*13.8+b.d);
    colors.push(shade,shade,shade+.055*(1-shade));
    if(j<rings){
      const a=j*n+i,c=j*n+(i+1)%n;
      indices.push(a,c,a+n,c,c+n,a+n);
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setIndex(indices);geo.computeVertexNormals();
  return geo;
}
type Parts=THREE.BufferGeometry[];
function batch(group:THREE.Object3D,parts:Parts,mat:THREE.Material){
  if(!parts.length)return;
  group.add(new THREE.Mesh(mergeGeometries(parts),mat));
  for(const geo of parts)geo.dispose();
}
export function makeGate(g:DropGate,mats:THREE.Material[],previous?:DropGate){
  const group=new THREE.Group(),layers:Parts[]=[[],[],[]];
  const casters=[...(previous?.blocks??[]),...g.blocks];
  for(const b of g.blocks)layers.forEach((parts,i)=>parts.push(rockMesh(b,casters,i)));
  layers.forEach((parts,i)=>batch(group,parts,mats[i]));
  if((g.level?g.level-1:g.sector)===0){
    const blades=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
    blades.clippingPlanes=mats[0].clippingPlanes;
    group.add(new THREE.Mesh(grass(g),blades));
  }
  return group;
}

// Wrap each stretch of the descent in a continuous eroded cliff. Evaluate
// the same profile at shared section boundaries to avoid cracks in the rock.
function gorge(zone:number){
  const cols=96,rows=66;
  const pos:number[]=[],uv:number[]=[],colors:number[]=[],indices:number[]=[];
  for(let j=0;j<=rows;j++){
    const d=(zone*rows+j)*1.25-16;
    for(let i=0;i<=cols;i++){
      const a=i/cols*Math.PI*2;
      const strata=Math.sin(.69*d+2*Math.sin(3*a)+.45*Math.sin(9*a));
      const ridge=1.8*Math.sin(5*a+d*.048)+1.2*Math.cos(11*a-d*.036)+.52*Math.cos(23*a+d*.16);
      const cut=Math.pow(.5+.5*Math.sin(a*2+d*.028),3);
      const r=14.1+ridge+cut*7+strata*.61+.37*Math.sin(31*a+d*1.63);
      pos.push(r*Math.cos(a),r*Math.sin(a),-d);
      uv.push(14*i/cols,-d/6);
      const shade=.68-.065*ridge+.12*strata;
      colors.push(shade*.79,shade*.9,shade);
      if(i<cols&&j<rows){
        const k=j*(cols+1)+i;
        indices.push(k,k+1,k+cols+1,k+1,k+cols+2,k+cols+1);
      }
    }
  }
  const geom=new THREE.BufferGeometry();
  geom.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geom.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geom.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geom.setIndex(indices);geom.computeVertexNormals();
  return geom;
}

// Distant cliffs and trees remain outside the flight envelope.
export function buildValley(scene:THREE.Scene,palettes:THREE.Material[][],level:number){
  for(let zone=0;zone<3;zone++){
    const parts:Parts[]=[[],[],[]];
    const theme=level?level-1:zone;
    const stone=palettes[2][0].clone();
    stone.color.setHex([0x8eaa88,0xe29b6e,0x80b9f4][theme]);
    scene.add(new THREE.Mesh(gorge(zone),stone));
    function crag(layer:number,x:number,y:number,z:number,w:number,h:number,l:number,seed:number){
      const geo=new THREE.IcosahedronGeometry(1,1);
      const p=geo.attributes.position,uv=geo.attributes.uv,colors=[];
      for(let k=0;k<p.count;k++){
        const a=p.getX(k),b=p.getY(k),c=p.getZ(k);
        const scale=.9+.13*Math.sin(a*8+b*12+c*4+seed);
        p.setXYZ(k,x+a*w*scale,y+b*h*scale,z+c*l*scale);
        uv.setXY(k,(a*w+c*l*.35)/4,(b*h+c*l*.3)/4);
        const shade=.67+.31*c;
        colors.push(shade,shade,shade);
      }
      geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
      geo.computeVertexNormals();
      parts[layer].push(geo);
    }
    for(let j=0;j<28;j++){
      const a=j*2.39996+zone,r=13.8+j*7%5;
      const x=Math.cos(a)*r,y=Math.sin(a)*r,z=8-zone*76-j*2.7,w=3+j%3;
      crag(0,x,y,z-8,w*1.06,w,13,j);
      crag(1,x,y,z,w*.94,w*.8,3,j+7);
      if(theme===0){
        for(let k=0;k<4;k++){
          const tx=x+Math.sin(k*7)*2,ty=y+Math.cos(k*7)*2;
          for(let t=0;t<3;t++)crag(2,tx,ty,z+2+t*1.1+k*.4,1.35-t*.32,1.35-t*.32,1.7,j+k+t);
        }
      }else for(let k=-1;k<=1;k++)crag(2,x+k*1.2,y,z+2,1,1,6-Math.abs(k)*3,j+k);
    }
    parts.forEach((p,i)=>batch(scene,p,palettes[theme][i]));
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
      const points=b.outline!,i=n%points.length,a=points[i],p=points[(i+1)%points.length];
      const u=rand(),r=.87+rand()*.12;
      const x=b.x+(a.x+(p.x-a.x)*u)*r;
      const y=-b.y-(a.y+(p.y-a.y)*u)*r;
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

// Scatter the shoreline outside the playable pool and merge its stones.
export function landing(scene:THREE.Scene,mat:THREE.Material,radius:number,depth:number){
  const stones:Parts=[];
  for(let i=0;i<94;i++){
    const a=2.39996*i,r=radius+.43+(i%7)*.34;
    const stone=new THREE.IcosahedronGeometry(1,1);
    stone.scale(.22+.13*Math.cos(i),.28+.32*(i%3),.19+.1*Math.sin(i*17));
    stone.rotateZ(a).translate(Math.cos(a)*r,Math.sin(a)*r,-depth-.13);
    stones.push(stone);
  }
  batch(scene,stones,mat);
  const ground=new THREE.PlaneGeometry(52,52,68,68);
  const p=ground.attributes.position,uv=ground.attributes.uv;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),r=Math.hypot(x,y);
    p.setZ(i,-depth-.075+Math.max(0,r-4)*(.26+.16*Math.sin(x*1.6+y)*Math.cos(y*1.3)));
    uv.setXY(i,x/4,y/4);
  }
  ground.computeVertexNormals();
  scene.add(new THREE.Mesh(ground,mat));
}

// Landmarks are outside the maximum diagonal reach of the player.
// Batch each material for the entire course, including mixed multiplayer routes.
export function landmarks(scene:THREE.Scene,palettes:THREE.Material[][],level:number,time:{value:number}){
  const water:Parts=[],arches:Parts=[],ice:Parts=[];
  for(let i=0;i<12;i++){
    const theme=level?level-1:Math.floor(i/4);
    const angle=i*2.4+.68,z=-i*16;
    if(theme===0){
      const curtain=new THREE.PlaneGeometry(3.2,33,12,32);
      const p=curtain.attributes.position;
      for(let j=0;j<p.count;j++){
        const u=p.getX(j),v=16.5-p.getY(j);
        p.setXYZ(j,u*(1+.024*v),11.8-2.55*(1-Math.exp(-v*.3))+.09*Math.sin(u*11+v),z+4-v);
      }
      water.push(curtain.rotateZ(angle));
    }else if(theme===1){
      // Three stone vaults, with a continuous walkway above the piers.
      const slab=(x:number,y:number,d:number,w:number,h:number,l:number)=>{
        const geo=new THREE.BoxGeometry(w,h,l);
        const uv=geo.attributes.uv;
        for(let j=0;j<uv.count;j++)uv.setXY(j,uv.getX(j)*(j<8?l:w)/4,uv.getY(j)*(j>=8&&j<16?l:h)/4);
        arches.push(geo.translate(x,y,d).rotateZ(angle));
      };
      for(let k=-1;k<=1;k++){
        const arc=new THREE.TorusGeometry(2.35,.42,6,20,Math.PI);
        arches.push(arc.rotateX(Math.PI/2).translate(5*k,9.7,z-7).rotateZ(angle));
      }
      for(const x of [-7.5,-2.5,2.5,7.5]){
        slab(x,9.7,z-12,1.08,1.9,14);
        slab(x,9.7,z-7,1.45,2.3,.52);
      }
      slab(0,9.7,z-4.3,17,2.2,.72);
      slab(0,8.7,z-3.78,17,.24,.4);
    }else{
      for(let k=0;k<11;k++){
        const length=3+4*Math.abs(Math.sin(k*21+i));
        const shard=new THREE.ConeGeometry(.38+.45*Math.abs(Math.cos(i+k)),length,5);
        shard.rotateX(Math.PI/2).rotateY(.42*Math.sin(k*4)).rotateX(.34);
        ice.push(shard.translate((k-5)*.81,9.67+.26*Math.cos(k),z-6+Math.sin(k*5)*2).rotateZ(angle));
        ice.push(shard.clone().rotateZ(Math.PI));
      }
    }
  }
  if(arches.length){
    const stone=palettes[1][1].clone();stone.vertexColors=false;
    batch(scene,arches,stone);
  }
  if(ice.length)batch(scene,ice,new THREE.MeshStandardMaterial({
    color:0x83ceff,flatShading:true,roughness:.2,emissive:0x154267
  }));
  if(water.length)batch(scene,water,new THREE.ShaderMaterial({
    uniforms:{time},transparent:true,side:THREE.DoubleSide,depthWrite:false,
    vertexShader:`varying vec2 v;varying float distanceToEye;
      void main(){v=uv;vec4 p=modelViewMatrix*vec4(position,1.);distanceToEye=-p.z;gl_Position=projectionMatrix*p;}`,
    fragmentShader:`varying vec2 v;varying float distanceToEye;uniform float time;
      float hash(vec2 p){return fract(sin(dot(p,vec2(23.23,63.31)))*4375.81);}
      float noise(vec2 p){
        vec2 i=floor(p),u=fract(p);u=u*u*(3.-2.*u);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),u.x),
                   mix(hash(i+vec2(0.,1.)),hash(i+1.),u.x),u.y);
      }
      void main(){
        float x=v.x+.009*sin(25.*v.y+time*3.);
        float f=v.y*13.+time*4.;
        float ribbon=.55*noise(vec2(x*19.,f*1.6))+.45*noise(vec2(x*57.,f*4.));
        float mist=smoothstep(.0,.11,v.y)*(1.-smoothstep(.88,1.,v.y));
        float edge=smoothstep(0.,.16,min(v.x,1.-v.x));
        float alpha=mist*edge*(.23+.6*ribbon)*(1.-smoothstep(25.,57.,distanceToEye));
        gl_FragColor=vec4(mix(vec3(.24,.62,.65),vec3(.86,.99,1.),ribbon),alpha);
      }`
  }));
}
