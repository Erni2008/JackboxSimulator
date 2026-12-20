import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// Sample the actual skin in bind pose, including variants with different UVs.
// Bake all head fittings into one bone-local mesh.
export function fittings(root:T.Object3D, skin:T.SkinnedMesh, name:string){
  const bone=skin.skeleton?.bones.find(b=>b.name==='head');
  if(!bone)return;
  root.updateMatrixWorld(true);
  let local=bone.matrixWorld.clone().invert();
  const surface=new T.Mesh(skin.geometry,skin.material);
  surface.matrixWorld.copy(skin.matrixWorld);
  const ray=new T.Raycaster();
  let parts:T.BufferGeometry[]=[];
  const brass=0xc28746,black=0x251d21,gold=0xf5c175,ruby=0xb11929;
  function point(x:number,y:number,side=1){
    ray.set(new T.Vector3(x,y,side*2),new T.Vector3(0,0,-side));
    return ray.intersectObject(surface,false)[0]?.point;
  }
  function add(g:T.BufferGeometry,p:T.Vector3,tint:number){
    const c=new T.Color(tint),v=new Float32Array(g.attributes.position.count*3);
    for(let i=0;i<v.length;i+=3)c.toArray(v,i);
    g.setAttribute('color',new T.BufferAttribute(v,3));
    g.translate(p.x,p.y,p.z).applyMatrix4(local);
    parts.push(g);
  }
  function setting(x:number,y:number,r:number,gem:number,rim=brass,side=1){
    const p=point(x,y,side);if(!p)return;
    p.z+=side*.009;
    add(new T.SphereGeometry(r,16,10).scale(1,1,.54),p,gem);
    add(new T.TorusGeometry(r,.15*r,6,24),p,rim);
    for(let i=0;i<4;i++){
      const a=i*Math.PI/2+.785;
      add(new T.SphereGeometry(.115*r,6,4),p.clone().add(new T.Vector3(r*Math.cos(a),r*Math.sin(a),side*r*.135)),gold);
    }
  }
  function stud(x:number,y:number,r:number,c:number,side=1){
    const p=point(x,y,side);
    if(p)add(new T.SphereGeometry(r,10,7),p,c);
  }
  function seam(x:number,y:number,angle:number,side:number,c:number){
    const p=point(x,y,side);if(!p)return;
    add(new T.CapsuleGeometry(.006,.036,3,6).rotateZ(angle),p,c);
  }
  function cord(points:T.Vector3[],width:number,c:number){
    if(points.length<2)return;
    const curve=new T.CatmullRomCurve3(points);
    add(new T.TubeGeometry(curve,points.length*2,width,5,false),new T.Vector3(),c);
  }
  function line(count:number,path:(i:number)=>[number,number],side:number,width:number,c:number){
    const pts:T.Vector3[]=[];
    for(let i=0;i<count;i++){
      const p=point(...path(i),side);
      if(p){p.z+=side*.003;pts.push(p);}
    }
    cord(pts,width,c);
  }
  switch(name){
    case 'plague_doctor':
      setting(-.018,1.135,.069,0x102630);
      for(let i=0;i<5;i++)stud(-.055-i*.045,1.36+i*.014,.011,gold);
      break;
    case 'voodoo':
      setting(-.18,1.096,.097,0x8e1215,0x431517);
      setting(.197,1.002,.075,0x351e15);
      for(const x of [-.201,-.16])for(const y of [1.077,1.115]){
        const p=point(-.18,1.096);if(p)add(new T.SphereGeometry(.012,8,6),p.set(x,y,p.z+.058),black);
      }
      for(let i=0;i<6;i++)seam(.076+.047*Math.sin(i*.62),1.16+i*.043,-1.2,1,black);
      break;
    case 'pumpkin':
      cord([new T.Vector3(-.171,1.31,.036),new T.Vector3(-.201,1.365,.037),new T.Vector3(-.218,1.414,.027)],.017,0x52321b);
      line(10,i=>[-.266-.014*Math.sin(i*.55),1.08+i*.024],1,.005,0x391711);
      for(let i=0;i<6;i++)seam(-.266-.014*Math.sin(i),1.08+i*.043,-1.05,1,0x542414);
      break;
    case 'ghost':
      for(const [x,y] of [[-.055,1.235],[.074,1.205]])stud(x,y,.032,0xfff9df);
      break;
    case 'zombie':
      stud(.36,1.093,.018,0x301b10);
      stud(.355,1.103,.009,0xffedbd);
      for(let i=0;i<5;i++)seam(-.155+i*.043,1.329+i*.012,-.12,1,black);
      break;
    case 'skeleton':
      line(9,i=>[-.185+.0115*i+.01*(i%2),1.466-.0185*i],1,.004,0x38211a);
      for(let i=0;i<5;i++)seam(-.185+.023*i,1.466-.037*i,-.56+(i%2)*.9,1,0x56402c);
      break;
    case 'dracula':
      setting(-.236,1.315,.038,ruby,gold);
      stud(-.236,1.244,.018,gold);
      break;
    case 'puppeteer':
      setting(.153,1.382,.039,ruby);
      for(let i=0;i<5;i++)stud(-.134+i*.053,1.396-i*.008,.009,gold);
  }
  // Rear details remain visible from the chase camera.
  if(['pumpkin','voodoo','zombie','puppeteer'].includes(name)){
    line(12,i=>[.055+.017*Math.sin(i*.38),.99+i*.032],-1,.006,0x392020);
    for(let i=0;i<8;i++)seam(.055+.017*Math.sin(i*.6),.99+i*.05,1.12+(i%2)*.31,-1,black);
  }else if(name==='plague_doctor'){
    setting(0,1.31,.046,ruby,brass,-1);
  }
  function attach(target:T.Bone){
    if(!parts.length)return;
    const mesh=new T.Mesh(mergeGeometries(parts)!,new T.MeshStandardMaterial({vertexColors:true,metalness:.36,roughness:.34}));
    target.add(mesh);
    parts=[];
  }
  attach(bone);
  const spine=skin.skeleton.bones.find(b=>b.name==='spine');
  if(!spine || !['plague_doctor','dracula','pumpkin','puppeteer'].includes(name))return;
  local=spine.matrixWorld.clone().invert();
  if(name==='pumpkin'){
    for(let i=0;i<4;i++)seam(-.012,.46+i*.058,1.15,-1,0x512917);
    line(11,i=>[-.012,.43+i*.022],-1,.006,black);
  }else{
    const width=name==='puppeteer'?.127:.167;
    for(const depth of [.087,.139]){
      line(15,i=>[width*(i-7)/7,.678+depth*((i-7)**2/49-1)],-1,.007,brass);
    }
    for(const x of [-width,width])stud(x,.678,.022,gold,-1);
    setting(0,.543,.039,name==='plague_doctor'?0x0d6258:ruby,gold,-1);
  }
  attach(spine);
}
