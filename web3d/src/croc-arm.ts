import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const palette:Record<string,number>={skeleton:0xbdb7a1,ghost:0x9caec0,zombie:0x587350,
  dracula:0x7e1324,pumpkin:0xb44813,plague_doctor:0x16463b,voodoo:0x92603e,puppeteer:0x9b304b};
const ease=(t:number,a:number,b:number)=>T.MathUtils.smoothstep(t,a,b);
const v=(x:number,y:number,z:number)=>new T.Vector3(x,y,z);

// Fingertip is the origin. Local +Z points back out of the mouth toward the wrist.
export function makeArm(scene:T.Scene,detail:T.Texture){
  const arm=new T.Group();
  scene.add(arm);arm.visible=false;
  const leather=new T.MeshStandardMaterial({color:0x68462f,roughness:.48,bumpMap:detail,bumpScale:.012});
  const sleeve=leather.clone(),trim=new T.MeshStandardMaterial({color:0xdfa953,metalness:.48,roughness:.35});
  const pieces=new Map<T.Material,T.BufferGeometry[]>();
  function add(m:T.Material,g:T.BufferGeometry){
    if(!pieces.has(m))pieces.set(m,[]);
    pieces.get(m)!.push(g);
  }
  function joint(x:number,y:number,z:number,w:number,h:number,d:number){
    add(leather,new T.SphereGeometry(1,20,12).scale(w,h,d).translate(x,y,z));
  }
  function link(a:T.Vector3,b:T.Vector3,r:number){
    const dir=b.clone().sub(a);
    const q=new T.Quaternion().setFromUnitVectors(v(0,1,0),dir.clone().normalize());
    const mid=a.clone().lerp(b,.5);
    add(leather,new T.CapsuleGeometry(r,dir.length(),5,12).applyQuaternion(q).translate(mid.x,mid.y,mid.z));
  }
  link(v(0,0,0),v(0,.1,.33),.108);
  link(v(0,.1,.33),v(.01,-.13,.77),.119);
  link(v(.01,-.13,.77),v(.035,-.44,1.08),.136);
  joint(.24,-.82,1.29,.49,.59,.274);
  for(let i=0;i<3;i++){
    const x=.25+i*.224,y=-.39-i*.105;
    link(v(x,y-.22,1.22),v(x,y+.13,.93),.123-i*.009);
    link(v(x,y+.13,.93),v(x,y-.045,.69),.112-i*.007);
    link(v(x,y-.045,.69),v(x,y-.34,.77),.103-i*.007);
    link(v(x,y-.2,1.44),v(.16+x*.49,-1.06,1.53),.046);
  }
  link(v(-.05,-1.02,1.26),v(-.355,-.75,.97),.17);
  link(v(-.355,-.75,.97),v(-.29,-.46,.75),.136);
  // Bend the forearm toward the camera beyond the cuff so it clears the stand.
  const cloth=new T.CylinderGeometry(.375,.63,3.8,28,32).translate(.22,-3.02,1.44);
  const pos=cloth.attributes.position;
  for(let i=0;i<pos.count;i++){
    const t=Math.max(0,-pos.getY(i)-1.51);
    pos.setZ(i,pos.getZ(i)+1.85*(1-Math.exp(-1.5*t*t)));
  }
  cloth.computeVertexNormals();
  add(sleeve,cloth);
  for(const [y,r] of [[-1.22,.39],[-1.35,.405],[-1.6,.424]]){
    add(trim,new T.TorusGeometry(r,.029,7,32).rotateX(Math.PI/2).translate(.22,y,1.44));
  }
  add(trim,new T.SphereGeometry(.09,14,10).translate(.23,-1.47,1.84));
  for(const [mat,parts] of pieces){
    const m=new T.Mesh(mergeGeometries(parts)!,mat);
    m.receiveShadow=true;arm.add(m);
  }
  const loader=new GLTFLoader(),actors=new Map<string,T.Group>();
  let actor:T.Group|undefined;
  const rest=new Map<T.Object3D,T.Quaternion>();
  function prepare(name:string){
    if(!Object.hasOwn(palette,name)||actors.has(name))return;
    const root=new T.Group();
    actors.set(name,root);root.visible=false;scene.add(root);
    loader.load('/race/chars/a/'+name+'.glb',g=>{
      const bounds=new T.Box3().setFromObject(g.scene);
      const scale=2.7/bounds.getSize(new T.Vector3()).y;
      g.scene.scale.setScalar(scale);
      g.scene.position.copy(bounds.getCenter(new T.Vector3())).multiplyScalar(-scale);
      root.add(g.scene);
      g.scene.traverse(part=>{
        if(part instanceof T.Bone)rest.set(part,part.quaternion.clone());
      });
    },undefined,()=>actors.delete(name));
  }
  let begin=-10000,index=0;
  function reach(i:number,name:string){
    index=i;begin=performance.now();
    sleeve.color.setHex(palette[name]??0x57352b);
    leather.color.setHex(name==='skeleton'?0xc1ac82:name==='ghost'?0x99978c:0x754c32);
    if(actor)actor.visible=false;
    prepare(name);actor=actors.get(name);
  }
  function animate(now:number,targets:T.Mesh[],bitten:boolean,reduced:boolean){
    const t=Math.max(0,now-begin),side=index<4?1:-1;
    const end=bitten?2590:1080;
    arm.visible=t>=0&&t<(bitten?1730:1050);
    if(actor)actor.visible=bitten&&t>1190&&t<end;
    if(t>end||t<0)return false;
    const enter=ease(t,0,430),press=ease(t,430,635);
    const clamp=bitten?ease(t,625,780):0;
    const pull=bitten?ease(t,1350,1730):ease(t,730,1050);
    const tip=targets[index].position.clone();
    tip.y+=.99-.78*press;
    tip.applyAxisAngle(v(1,0,0),.71);
    tip.lerp(v(tip.x*.72,-1.92,3.63),clamp);
    const swing=reduced?0:1-enter+pull;
    arm.position.copy(tip);
    arm.position.x-=side*(swing*1.45+(bitten&&!reduced ? .07*Math.sin(t*.042)*clamp : 0));
    arm.position.y-=swing*4.1;
    arm.position.z+=swing*2.7;
    arm.rotation.z=-side*(((index===0||index===7)?-.25:.32)+.4*swing+.4*clamp);
    arm.rotation.x=-.125-.21*clamp;
    arm.scale.set(side,1,1);
    if(actor?.visible){
      const inFrame=ease(t,1190,1510),fall=ease(t,1640,2250);
      if(!reduced){
        const recoil=Math.sin(Math.PI*ease(t,1230,1830));
        for(const [bone,base] of rest){
          if(!actor.getObjectById(bone.id))continue;
          bone.quaternion.copy(base);
          const dir=bone.name.endsWith('L')?1:-1;
          if(bone.name==='head')bone.rotateX(.64*fall-.5*recoil);
          if(bone.name==='spine')bone.rotateX(.38*fall-.18*recoil);
          if(/^arm[LR]$/.test(bone.name)){
            bone.rotateZ(dir*(.96*recoil+.31*fall));
            bone.rotateX(-.6*recoil);
          }
          if(/^leg[LR]$/.test(bone.name))bone.rotateX(dir*.38*fall);
        }
      }
      actor.position.set(0,-.55-(reduced?0:fall*1.48),8);
      actor.scale.setScalar(reduced?1:inFrame*(1-ease(t,2230,2590)));
      actor.rotation.set(reduced?0:fall*.48,side*.26,reduced?0:side*(fall*1.55-.08));
    }
    return true;
  }
  return {prepare,reach,animate,loaded:(name:string)=>!!actors.get(name)?.children.length};
}
