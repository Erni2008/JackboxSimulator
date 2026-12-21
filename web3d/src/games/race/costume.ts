import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {patina} from './patina';

type Pieces=T.BufferGeometry[];
const vec=(x:number,y:number,z:number)=>new T.Vector3(x,y,z);
function add(parts:Pieces,g:T.BufferGeometry,color:number){
  const c=new T.Color(color),n=g.attributes.position.count;
  const values=new Float32Array(n*3);
  for(let i=0;i<n;i++)c.toArray(values,3*i);
  g.setAttribute('color',new T.BufferAttribute(values,3));
  parts.push(g);
}
function tube(points:T.Vector3[],r:number){
  return new T.TubeGeometry(new T.CatmullRomCurve3(points),points.length*2,r,7,false);
}
function attach(target:T.Bone,parts:Pieces,title:string,roughness=.68){
  const g=mergeGeometries(parts)!;
  for(const p of parts)p.dispose();
  const mesh=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness}));
  mesh.name=title;
  target.add(mesh);
  return mesh;
}

// Rind and inner lantern use independent surfaces. The silhouette stays round
// when looking into the cutouts from the side.
function lantern(head:T.Bone,skin:T.SkinnedMesh,close:boolean){
  const geometry=skin.geometry,idx=geometry.index!,p=geometry.attributes.position;
  const keep:number[]=[];
  for(let i=0;i<idx.count;i+=3){
    const a=idx.getX(i),b=idx.getX(i+1),c=idx.getX(i+2);
    if(Math.min(p.getY(a),p.getY(b),p.getY(c))<.772)keep.push(a,b,c);
  }
  geometry.setIndex(keep);
  const rind=new T.SphereGeometry(1,close?112:64,close?54:28);
  const pos=rind.attributes.position,uv=rind.attributes.uv,shades=[];
  for(let i=0;i<pos.count;i++){
    const u=uv.getX(i),v=uv.getY(i),a=2*Math.PI*(u-.5);
    const y=pos.getY(i),radius=Math.sqrt(Math.max(0,1-y*y));
    const groove=Math.pow(.5+.5*Math.cos(a*11+y*.29+Math.sin(a*3)*.35),3);
    const r=radius*(1-.14*groove+.027*Math.sin(a*5+y)+.008*Math.cos(a*17+y*3));
    pos.setXYZ(i,.423*Math.sin(a)*r,.225+.343*y*(1-(y>0?.22:.055)*Math.abs(y)**9),.398*Math.cos(a)*r);
    const hue=.54+.16*y+.4*radius-.53*groove+.04*Math.sin(a*33);
    shades.push(.73*hue,.121*hue**2,.013*hue);
  }
  rind.setAttribute('color',new T.Float32BufferAttribute(shades,3));
  rind.computeVertexNormals();
  const canvas=document.createElement('canvas');
  canvas.width=1024;canvas.height=512;
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle='#fff';ctx.fillRect(0,0,1024,512);
  let seed=814;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)>>>8)/16777216;
  for(let i=0;i<1900;i++){
    const x=rand()*1024,y=rand()*512;
    ctx.strokeStyle='rgba(55,22,10,'+(.03+rand()*.21)+')';
    ctx.lineWidth=.5+rand()*2.2;
    ctx.beginPath();ctx.moveTo(x,y);
    ctx.quadraticCurveTo(x+rand()*6-3,y+10,x+rand()*8-4,y+2+rand()*73);ctx.stroke();
  }
  for(let i=0;i<12500;i++){
    ctx.fillStyle=rand()<.92?'#4524114f':'#2e190cb3';
    ctx.fillRect(rand()*1024,rand()*512,rand()*3,rand()*4);
  }
  ctx.fillStyle="#fff";
  ctx.translate(512,256);
  const eye=new Path2D('M 13 4 Q 47 -16 83 -52 L 78 -22 L 85 -24 Q 71 19 43 21 Q 21 21 13 4 Z');
  const mouth=new Path2D('M -125 30 Q -98 62 -74 59 L -74 72 L -49 76 L -46 63 L -8 68 L -5 83 L 12 82 L 14 67 L 54 62 L 57 74 L 74 68 L 75 55 Q 104 52 123 26 Q 103 86 55 103 L 50 92 L 34 95 L 33 109 L -29 111 L -34 97 L -54 93 L -58 103 Q -107 85 -125 30 Z');
  for(const path of [mouth,eye,eye]){
    if(path===mouth)ctx.lineJoin='round';
    ctx.strokeStyle='#5e2510';ctx.lineWidth=20;ctx.stroke(path);
    ctx.strokeStyle='#230d08';ctx.lineWidth=9;ctx.stroke(path);
    ctx.save();ctx.globalCompositeOperation='destination-out';ctx.fill(path);ctx.restore();
    if(path===eye)ctx.scale(-1,1);
  }
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
  const shell=new T.Mesh(rind,new T.MeshStandardMaterial({
    map,vertexColors:true,alphaTest:.5,roughness:.5,bumpMap:patina(),bumpScale:.018
  }));
  shell.name='Ribbed rind';head.add(shell);
  const flame=new T.SphereGeometry(1,32,20);
  const colors=[];
  for(let i=0;i<flame.attributes.position.count;i++){
    const x=flame.attributes.position.getX(i),y=flame.attributes.position.getY(i);
    const glow=Math.exp(-9*(Math.abs(x)-.27)**2-14*(y+.04)**2);
    colors.push(.81+.19*glow,.056+.46*glow,.004+.068*glow);
  }
  flame.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  flame.scale(.363,.279,.333).translate(0,.222,0);
  head.add(new T.Mesh(flame,new T.MeshBasicMaterial({vertexColors:true})));
  const stem:Pieces=[];
  for(let j=0;j<9;j++){
    const a=j*2*Math.PI/9,x=Math.sin(a),z=Math.cos(a);
    add(stem,tube([vec(.12*x,.487,.12*z),vec(.052*x,.535,.052*z),vec(.035*x-.012,.61,.035*z),vec(.032*x+.044,.674,.031*z-.035)],.021),j%2?0x59442b:0x433322);
  }
  const vine=Array.from({length:32},(_,i)=>vec(-.046-i*.005,.546+.066*Math.sin(i*.27)*Math.exp(-i*.016),.056*Math.cos(i*.27)));
  add(stem,tube(vine,.009),0x637039);
  // A repaired split on the back of the rind is visible from the chase camera.
  for(let j=0;j<7;j++){
    const v=.31+j*.055,y=-Math.cos(v*Math.PI),a=.205+.035*Math.sin(j*.83);
    const rad=Math.sin(v*Math.PI)*(1-.14*(.5+.5*Math.cos(a*11+y*.29+Math.sin(a*3)*.35))**3+.027*Math.sin(a*5+y)+.008*Math.cos(a*17+y*3));
    add(stem,new T.CapsuleGeometry(.006,.041,3,7).rotateZ(1.28+.5*Math.sin(j*3)).rotateY(-a).translate(-.423*Math.sin(a)*rad,.225+.343*y,-.398*Math.cos(a)*rad-.003),0x39211b);
  }
  attach(head,stem,'Twisted stem');
}

function ribs(spine:T.Bone){
  const parts:Pieces=[];
  add(parts,new T.SphereGeometry(1,24,16).scale(.163,.275,.128).translate(.046,-.021,-.023),0x391922);
  for(let i=0;i<7;i++){
    const y=.103-i*.048,w=.171-i*.006;
    const points=Array.from({length:17},(_,j)=>{
      const a=j*Math.PI/8;
      return vec(.045+w*Math.sin(a),y-.054*Math.cos(a)+.016*Math.sin(2*a+i*.33),-.027+.177*Math.cos(a));
    });
    add(parts,tube(points,.012),i%2?0x856348:0x9d7c56);
    add(parts,new T.SphereGeometry(.034,10,7).translate(.043,y+.03,-.206),0x967858);
  }
  add(parts,tube([vec(.052,.109,.131),vec(.037,-.014,.141),vec(.063,-.102,.125)],.023),0x926947);
  add(parts,tube([vec(.043,.13,-.199),vec(.036,-.018,-.217),vec(.043,-.195,-.202)],.019),0x926947);
  attach(spine,parts,'Ribs and vertebrae');
}

function mantle(spine:T.Bone){
  const positions=[],colors=[],index=[];
  const cols=32,rows=22;
  for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){
    const u=j/cols*2-1,t=i/rows;
    const fold=Math.cos(u*18+.4*Math.sin(t*5));
    const x=(.158+.265*t)*u-.015;
    const y=.226-.747*t+u*u*(.029+.05*t)+.025*t**5*Math.cos(14*u);
    const z=-.105-.23*t+.047*u*u+fold*(.012+.024*t);
    positions.push(x,y,z);
    const edge=j===0||j===cols||i===rows;
    const shade=(.68-.28*fold)*(.55+.45*t);
    colors.push(...(edge?[.24,.104,.035]:[.135*shade,.004*shade,.013*shade]));
    if(i<rows&&j<cols){
      const k=i*(cols+1)+j;
      index.push(k,k+1,k+cols+1,k+1,k+cols+2,k+cols+1);
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geo.setIndex(index);geo.computeVertexNormals();
  const mesh=new T.Mesh(geo,new T.MeshStandardMaterial({side:T.DoubleSide,roughness:.84,vertexColors:true}));
  mesh.name='Velvet mantle';spine.add(mesh);
  const gold:Pieces=[];
  for(const drop of [.094,.137]){
    const path=Array.from({length:15},(_,j)=>{
      const x=j/7-1;
      return vec(.14*x,.183-drop*(1-x*x),-.213+.064*x*x);
    });
    add(gold,tube(path,.005),0xb28b42);
  }
  add(gold,new T.TorusGeometry(.026,.006,6,16).translate(0,.026,-.222),0xcd9a4f);
  add(gold,new T.SphereGeometry(.024,12,8).translate(0,.026,-.222),0xb21119);
  attach(spine,gold,'Cape clasp',.31);
}

export function costume(skin:T.SkinnedMesh,name:string,close:boolean){
  const bones=skin.skeleton.bones;
  const head=bones.find(b=>b.name==='head'),spine=bones.find(b=>b.name==='spine');
  if(!head||!spine)return;
  if(name==='plague_doctor')hat(head,skin);
  if(name==='puppeteer')ruff(spine);
  if(name==='ghost')hoodEyes(head);
  if(name==='skeleton')boneHarness(spine);
  if(name==='pumpkin'||name==='voodoo')sash(spine,name);
  if(name==='pumpkin')lantern(head,skin,close);
  if(name==='zombie')ribs(spine);
  if(name==='dracula')mantle(spine);
}

// Turned profiles allow the brim, band and collar seams to follow the head.
function hat(head:T.Bone,skin:T.SkinnedMesh){
  const g=skin.geometry,p=g.attributes.position,idx=g.index!;
  const keep:number[]=[];
  for(let i=0;i<idx.count;i+=3){
    const a=idx.getX(i),b=idx.getX(i+1),c=idx.getX(i+2);
    const y=Math.min(p.getY(a),p.getY(b),p.getY(c));
    const nose=y>.69 && Math.max(p.getZ(a),p.getZ(b),p.getZ(c))>.295;
    if(y<.945 && !nose)keep.push(a,b,c);
  }
  g.setIndex(keep);
  const parts:Pieces=[];
  const profile=[[0,-.071],[.31,-.047],[.48,-.028],[.49,-.008],[.48,.006],
    [.28,.018],[.263,.043],[.246,.212],[.258,.241],[.238,.256],[.08,.24],[0,.24]];
  const leather=new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),56);
  const v=leather.attributes.position;
  for(let i=0;i<v.count;i++){
    const a=Math.atan2(v.getX(i),v.getZ(i)),r=Math.hypot(v.getX(i),v.getZ(i));
    v.setY(i,v.getY(i)+Math.max(0,r-.28)*(.19*Math.sin(3*a)+.1*Math.cos(7*a)));
  }
  leather.computeVertexNormals();
  add(parts,leather,0x231e21);
  add(parts,new T.CylinderGeometry(.261,.272,.076,48,1,true).translate(0,.077,0),0x59271d);
  for(const y of [.042,.114])add(parts,new T.TorusGeometry(y>.05?.262:.273,.005,6,48).rotateX(Math.PI/2).translate(0,y,0),0xba8350);
  for(let j=0;j<20;j++){
    const a=j*Math.PI/10;
    add(parts,new T.SphereGeometry(.01,7,5).translate(.269*Math.cos(a),.079,.269*Math.sin(a)),0xbf8749);
  }
  const mesh=attach(head,parts,'Oiled leather hat',.75);
  const leatherMat=mesh.material as T.MeshStandardMaterial;
  leatherMat.bumpMap=patina();leatherMat.bumpScale=.021;
  mesh.position.set(.007,.404,.014);
  mesh.rotation.set(.05,.12,-.06);
  const mask:Pieces=[];
  add(mask,new T.SphereGeometry(1,32,24).scale(.245,.263,.236).translate(0,.177,0),0x352624);
  add(mask,new T.SphereGeometry(1,24,16).scale(.221,.198,.176).translate(0,.122,.073),0x775039);
  // Taper the nose along a bent centreline, keeping stitched panels on both sides.
  const path=Array.from({length:18},(_,j)=>{
    const t=j/17;
    return vec(0,.139-.317*t*t,.177+.437*t-.09*t*t);
  });
  const beak=new T.TubeGeometry(new T.CatmullRomCurve3(path),17,1,24,false);
  const bp=beak.attributes.position;
  for(let i=0;i<bp.count;i++){
    const j=Math.floor(i/25),t=j/17,c=path[j],r=.148*(1-t)**1.17+.004;
    bp.setXYZ(i,bp.getX(i)*r+c.x*(1-r),bp.getY(i)*r+c.y*(1-r),bp.getZ(i)*r+c.z*(1-r));
  }
  beak.computeVertexNormals();
  add(mask,beak,0x95623c);
  for(const sign of [-1,1]){
    const row=path.map((c,j)=>vec(c.x+sign*(.148*(1-j/17)**1.17+.004),c.y,c.z));
    add(mask,tube(row,.006),0x402419);
    for(let i=2;i<14;i+=2)add(mask,new T.SphereGeometry(.009,7,5).translate(row[i].x,row[i].y,row[i].z),0xc69858);
    const x=sign*.12;
    add(mask,new T.SphereGeometry(1,20,12).scale(.104,.105,.076).translate(x,.24,.192),0x211c1a);
    add(mask,new T.TorusGeometry(.09,.015,8,32).rotateY(sign*.31).translate(x,.244,.25),0xb58445);
    add(mask,new T.SphereGeometry(1,24,14).scale(.085,.085,.033).rotateY(sign*.31).translate(x,.244,.251),0x0b2530);
    add(mask,new T.SphereGeometry(.012,8,6).translate(x-.018,.273,.284),0xbed9db);
    for(let j=0;j<8;j++){
      const a=j*Math.PI/4;
      add(mask,new T.SphereGeometry(.006,6,4).translate(x+.086*Math.cos(a),.244+.09*Math.sin(a),.264-sign*.028*Math.cos(a)),0xf2c57f);
    }
  }
  const face=attach(head,mask,'Stitched plague mask',.46);
  face.rotation.y=-.26;
  const hide=face.material as T.MeshStandardMaterial;
  hide.bumpMap=patina();hide.bumpScale=.009;
}

function ruff(spine:T.Bone){
  const parts:Pieces=[];
  for(let i=0;i<30;i++){
    const a=i*Math.PI/15;
    const g=new T.SphereGeometry(1,8,6).scale(.024,.029,.077).rotateZ(.54).rotateY(a);
    g.translate(.174*Math.sin(a),.295+.017*Math.sin(2*a),.173*Math.cos(a)+.024);
    add(parts,g,i%2?0xc7ae8c:0xe9d2a5);
  }
  add(parts,new T.TorusGeometry(.146,.016,8,40).rotateX(Math.PI/2).translate(0,.32,.022),0x7d2632);
  const linen=attach(spine,parts,'Pleated linen ruff');
  linen.position.set(0,.137,.04);
  linen.scale.set(.86,1,.89);
}

function hoodEyes(head:T.Bone){
  const parts:Pieces=[];
  for(const [x,y,z] of [[-.055,.367,.229],[.074,.337,.256]]){
    add(parts,new T.SphereGeometry(1,16,12).scale(.063,.075,.042).translate(x,y,z),0x100f19);
    add(parts,new T.SphereGeometry(.031,12,9).translate(x,y,z+.03),0x8bcfc5);
    add(parts,new T.SphereGeometry(.021,12,9).translate(x,y,z+.043),0xdfffff);
  }
  attach(head,parts,'Spirit eyes',.24);
}

function sash(spine:T.Bone,name:string){
  const parts:Pieces=[];
  const size=name==='voodoo'?.18:.204;
  const depth=name==='voodoo'?.157:.223;
  const y=name==='voodoo'?-.21:-.1;
  const z=name==='voodoo'?-.024:-.026;
  const strap=new T.CylinderGeometry(1,1.02,.067,32,1,true).scale(size,1,depth).translate(0,y,z);
  add(parts,strap,0x482519);
  for(const sign of [-1,1]){
    const edge=new T.TorusGeometry(1,.018,5,40).rotateX(Math.PI/2).scale(size,depth,depth);
    add(parts,edge.translate(0,y+sign*.029,z),0xa2703d);
    for(let i=-1;i<=1;i++)add(parts,new T.SphereGeometry(.008,8,5).translate(.044*i,y,z+sign*depth),0xb78143);
  }
  for(const d of [-1,1])add(parts,new T.TorusGeometry(.037,.007,6,16).translate(0,y,z+d*depth),0xb18147);
  attach(spine,parts,'Distressed leather belt',.55);
}

function boneHarness(spine:T.Bone){
  const gear:Pieces=[];
  for(const sign of [-1,1]){
    for(let i=0;i<4;i++){
      const radius=.134-i*.006,y=.176-i*.043;
      const path=Array.from({length:10},(_,k)=>{
        const a=.15+Math.PI*.95*k/9;
        return vec(sign*radius*Math.sin(a)-.022,y-.051*Math.sin(a),.018+.182*Math.cos(a));
      });
      add(gear,tube(path,.014),i%2?0xa98b6f:0xd9bd91);
    }
    const strap=Array.from({length:14},(_,k)=>{
      const a=k*Math.PI/13;
      return vec(sign*(.112+.039*Math.sin(a))-.023,.039+.211*Math.sin(a),.02+.213*Math.cos(a));
    });
    add(gear,tube(strap,.024),0x462c21);
    for(const z of [.227,-.191])add(gear,new T.SphereGeometry(.014,8,5).translate(sign*.123-.023,.093,z),0xdeac63);
  }
  add(gear,tube([vec(-.02,.191,.2),vec(-.026,.117,.208),vec(-.021,-.012,.186)],.019),0xceaf84);
  for(let j=0;j<7;j++)add(gear,new T.SphereGeometry(.032,8,5).scale(1,.74,1).translate(-.022,.18-.044*j,-.17),0xb59576);
  attach(spine,gear,'Bone harness');
}
