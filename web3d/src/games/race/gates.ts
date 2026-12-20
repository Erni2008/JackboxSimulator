import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

type Location = {x:number;y:number;z:number;scale:number};

// All lanterns and their turned bases share buffers across the entire course.
export function lanternPosts(scene:T.Scene, anchors:Location[], timber:T.Material) {
  const brass=new T.MeshStandardMaterial({color:0xc38d51,metalness:.65,roughness:.36});
  const iron=new T.MeshStandardMaterial({color:0x493539,metalness:.55,roughness:.52});
  const light=new T.MeshBasicMaterial({color:0xffdf98,toneMapped:false});
  const pieces=new Map<T.Material,T.BufferGeometry[]>();
  function piece(m:T.Material,geo:T.BufferGeometry,x:number,y:number,z:number){
    if(!pieces.has(m))pieces.set(m,[]);
    pieces.get(m)!.push((geo.index?geo.toNonIndexed():geo).translate(x,y,z));
  }
  function tier(m:T.Material,base:number,top:number,y:number,h:number,n=12){
    piece(m,new T.CylinderGeometry(top,base,h,n),0,y+h/2,0);
  }
  tier(iron,.46,.39,0,.19);
  tier(brass,.392,.385,.19,.055);
  tier(iron,.38,.28,.245,.37);
  tier(timber,.26,.195,.6,3.54);
  for(const y of [.6,.88,3.18,3.92]){
    const radius=y<1?.28:.236;
    tier(iron,radius,radius,y,.15);
    tier(brass,radius+.012,radius+.012,y+.042,.048);
  }
  tier(brass,.22,.35,4.07,.14);
  tier(iron,.35,.29,4.21,.09,8);
  tier(light,.235,.265,4.3,.51,8);
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4;
    piece(iron,new T.CylinderGeometry(.026,.026,.55,5),.265*Math.sin(a),4.56,.265*Math.cos(a));
  }
  tier(brass,.33,.33,4.81,.045,8);
  tier(iron,.39,.085,4.855,.29,8);
  piece(brass,new T.OctahedronGeometry(.105),0,5.19,0);
  const matrix=new T.Matrix4();
  for(const [material,geos] of pieces){
    const mesh=new T.InstancedMesh(mergeGeometries(geos)!,material,anchors.length);
    anchors.forEach(({x,y,z,scale},i)=>mesh.setMatrixAt(i,matrix.makeScale(scale,scale,scale).setPosition(x,y,z)));
    mesh.castShadow=material===timber || material===iron;
    mesh.receiveShadow=material!==light;
    mesh.computeBoundingSphere();
    scene.add(mesh);
  }
}

// Lettering and metallic piping are rasterised once per language and gate type.
export function standard(title:string,finish:boolean) {
  const canvas=document.createElement('canvas');
  canvas.width=1024;canvas.height=144;
  const ctx=canvas.getContext('2d')!;
  const velvet=ctx.createLinearGradient(0,0,0,144);
  [0,.16,.56,1].forEach((stop,i)=>velvet.addColorStop(stop,(finish?
    ['#310f1a','#872032','#641124','#230914']:['#0b1821','#215561','#16303d','#0d1728'])[i]));
  ctx.fillStyle=velvet;ctx.fillRect(0,0,1024,144);
  for(let i=0;i<1024;i+=2){
    ctx.fillStyle='rgba(0,0,0,.09)';ctx.fillRect(i,0,1,144);
  }
  ctx.fillStyle='#d5a25a';
  for(const y of [5,13,129,137]) ctx.fillRect(0,y,1024,2);
  for(const side of [-1,1]){
    ctx.save();ctx.translate(512,72);ctx.scale(side,1);
    ctx.beginPath();ctx.moveTo(301,0);ctx.lineTo(467,-3);ctx.lineTo(467,3);ctx.fill();
    for(const x of [279,481]){
      ctx.save();ctx.translate(x,0);ctx.rotate(Math.PI/4);ctx.fillRect(-10,-10,20,20);
      ctx.fillStyle='#241222';ctx.fillRect(-6,-6,12,12);ctx.restore();
    }
    ctx.restore();
  }
  ctx.shadowColor='#080509';ctx.shadowBlur=6;ctx.shadowOffsetY=3;
  ctx.font='bold 78px Georgia, serif';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillStyle='#fff0c8';ctx.fillText(title,512,76,504);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  return map;
}

export function drape(width:number,height:number,map:T.Texture,clock:{value:number}) {
  const geo=new T.PlaneGeometry(width,height,40,5);
  const p=geo.attributes.position;
  for(let i=0;i<p.count;i++){
    const t=p.getX(i)/width+.5, fall=.5-p.getY(i)/height;
    p.setY(i,p.getY(i)-height*.115*Math.sin(t*Math.PI));
    p.setZ(i,height*(.032*Math.sin(40*t)+.048*Math.sin(19*t))*(.32+fall));
  }
  geo.computeVertexNormals();
  const mat=new T.MeshStandardMaterial({map,emissiveMap:map,emissive:0x42322a,emissiveIntensity:.72,
    side:T.DoubleSide,roughness:.86,transparent:true,depthWrite:true});
  mat.forceSinglePass=true;
  mat.onBeforeCompile=shader=>{
    shader.uniforms.uBreeze=clock;
    shader.vertexShader='uniform float uBreeze;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      transformed.z += (1.0-uv.y)*sin(uv.x*3.14159)*.105*sin(uv.x*12.0+uBreeze*1.65);
    `);
  };
  const mesh=new T.Mesh(geo,mat);
  // Draw after background mist, while respecting opaque track geometry.
  mesh.renderOrder=4;
  mesh.rotation.y=Math.PI;
  return mesh;
}

export function finishCarpet(){
  const c=document.createElement('canvas');c.width=512;c.height=512;
  const ctx=c.getContext('2d')!;
  const velvet=ctx.createLinearGradient(0,0,512,0);
  velvet.addColorStop(0,'#290d19');velvet.addColorStop(.5,'#711925');velvet.addColorStop(1,'#290d19');
  ctx.fillStyle=velvet;ctx.fillRect(0,0,512,512);
  ctx.strokeStyle='#c781473d';ctx.lineWidth=2;
  for(let x=32;x<510;x+=64)for(let y=0;y<560;y+=64){
    ctx.save();ctx.translate(x,y);ctx.rotate(Math.PI/4);ctx.strokeRect(-19,-19,38,38);ctx.restore();
  }
  for(let i=0;i<512;i++){
    ctx.fillStyle=i%2?'#ffffff08':'#00000012';ctx.fillRect(0,i,512,1);
  }
  ctx.fillStyle='#cc9557';
  for(const x of [7,15,493,501])ctx.fillRect(x,0,3,512);
  for(let i=0;i<24;i++)for(let j=0;j<2;j++){
    ctx.fillStyle=(i+j)%2?'#ebd9b8':'#21191b';
    ctx.fillRect(16+i*20,236+j*20,20,20);
  }
  for(const y of [64,448]){
    ctx.save();ctx.translate(256,y);ctx.rotate(Math.PI/4);
    ctx.strokeStyle='#dea855';ctx.lineWidth=3;
    ctx.strokeRect(-26,-26,52,52);ctx.strokeRect(-20,-20,40,40);
    ctx.fillRect(-6,-6,12,12);ctx.restore();
  }
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
  const carpet=new T.Mesh(new T.PlaneGeometry(13,16).rotateX(-Math.PI/2),
    new T.MeshStandardMaterial({map,roughness:.96}));
  carpet.receiveShadow=true;
  return carpet;
}
