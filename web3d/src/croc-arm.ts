import type {makeTable} from './croc-table';
import * as T from 'three';
import {dressRunner} from './games/race/runner-art';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const palette:Record<string,number>={skeleton:0xbdb7a1,ghost:0x9caec0,zombie:0x587350,
  dracula:0x7e1324,pumpkin:0xb44813,plague_doctor:0x16463b,voodoo:0x92603e,puppeteer:0x9b304b};
const ease=(t:number,a:number,b:number)=>T.MathUtils.smoothstep(t,a,b);
const v=(x:number,y:number,z:number)=>new T.Vector3(x,y,z);

// Fingertip is the origin. Local +Z points back out of the mouth toward the wrist.
export function makeArm(scene:T.Scene,detail:T.Texture,camera:T.OrthographicCamera,renderer:T.WebGLRenderer,table:ReturnType<typeof makeTable>,carriage:T.Group,refresh:()=>void){
  const arm=new T.Group();
  table.station.add(arm);arm.visible=false;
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
  add(sleeve,new T.CylinderGeometry(.375,.425,.55,28).translate(.22,-1.37,1.44));
  for(const [y,r] of [[-1.22,.39],[-1.35,.405],[-1.6,.424]]){
    add(trim,new T.TorusGeometry(r,.029,7,32).rotateX(Math.PI/2).translate(.22,y,1.44));
  }
  add(trim,new T.SphereGeometry(.09,14,10).translate(.23,-1.47,1.84));
  for(const [mat,parts] of pieces){
    const m=new T.Mesh(mergeGeometries(parts)!,mat);
    m.receiveShadow=true;arm.add(m);
  }
  // The sleeve follows the near shoulder. Two tapered segments meet at the elbow.
  const upper=new T.Mesh(new T.CylinderGeometry(.255,.31,1,18),sleeve);
  const lower=new T.Mesh(new T.CylinderGeometry(.29,.26,1,18),sleeve);
  const elbow=new T.Mesh(new T.SphereGeometry(.265,16,12),sleeve);
  // Keep the shadows in world space when the camera tracks a player.
  const penumbra=new T.CircleGeometry(1,48);
  const rgba=new Float32Array(penumbra.attributes.position.count*4);
  rgba[3]=.94;
  penumbra.setAttribute('color',new T.BufferAttribute(rgba,4));
  const shadowMat=new T.MeshBasicMaterial({transparent:true,vertexColors:true,depthWrite:false});
  const shadow=new T.Mesh(penumbra,shadowMat),baseShadow=shadow.clone();
  baseShadow.position.set(0,-3.69,-1);
  baseShadow.scale.set(3.43,.58,1);
  shadow.scale.set(1.05,.26,1);
  table.station.add(upper,lower,elbow,shadow);
  baseShadow.scale.set(3.75,3.8,1);
  baseShadow.rotation.x=-Math.PI/2;baseShadow.position.set(0,-3.94,2.4);
  carriage.add(baseShadow);
  shadow.rotation.x=-Math.PI/2;shadow.scale.y=1.3;
  const axis=v(0,1,0);
  function segment(obj:T.Mesh,a:T.Vector3,b:T.Vector3){
    const dir=b.clone().sub(a);
    obj.scale.y=dir.length()+.085;
    obj.quaternion.setFromUnitVectors(axis,dir.normalize());
    obj.position.lerpVectors(a,b,.5);
  }
  type Rig={name:string,root:T.Group,rest:Map<T.Bone,T.Quaternion>,bones:Map<string,T.Bone>};
  const loader=new GLTFLoader(),actors=new Map<string,Rig>();
  let actor:Rig|undefined;
  const loading=new Map<string,Promise<void>>();
  function prepare(name:string){
    if(!Object.hasOwn(palette,name))return;
    if(loading.has(name))return loading.get(name);
    const task=loader.loadAsync('/race/chars/a/'+name+'.glb').then(g=>{
      const root=new T.Group();
      dressRunner(g.scene,name,false,g.animations);
      const bounds=new T.Box3().setFromObject(g.scene);
      const scale=4.8/bounds.getSize(new T.Vector3()).y;
      g.scene.scale.setScalar(scale);
      g.scene.position.copy(bounds.getCenter(new T.Vector3())).multiplyScalar(-scale);
      root.add(g.scene);
      const rest=new Map<T.Bone,T.Quaternion>(),bones=new Map<string,T.Bone>();
      g.scene.traverse(part=>{
        if(part instanceof T.Bone){
          rest.set(part,part.quaternion.clone());
          bones.set(part.name,part);
        }
      });
      root.visible=false;table.world.add(root);
      // Compile and upload while the player is choosing, before starting the action clock.
      root.traverse(child=>{
        if(child instanceof T.Mesh){
          child.castShadow=false;
          if(child.material.map)renderer.initTexture(child.material.map);
        }
      });
      actors.set(name,{name,root,rest,bones});
      table.locate(name,root);
      renderer.compileAsync(root,camera,scene).catch(()=>{});
      refresh();
    }).catch(()=>{loading.delete(name)});
    loading.set(name,task);
    return task;
  }
  // Soft folds catch the lamp around the elbow and crease at the wrist.
  for(const segment of [upper,lower]){
    const g=new T.CylinderGeometry(.28,.29,1,24,24);
    const p=g.attributes.position;
    for(let i=0;i<p.count;i++){
      const y=p.getY(i),a=Math.atan2(p.getZ(i),p.getX(i));
      const w=1+.018*Math.sin(27*y+2.6*Math.cos(a))+.023*Math.cos(14*y-2*a);
      p.setXYZ(i,p.getX(i)*w,y,p.getZ(i)*w);
    }
    g.computeVertexNormals();
    segment.geometry.dispose();segment.geometry=g;
  }
  // Highlight the exact contact point while the finger approaches.
  const cue=new T.PointLight(0xffbf57,0,1.12,1.7);
  table.station.add(cue);
  let begin=-10000,index=0;
  function arrange(names:string[],active:string){
    actor=undefined;begin=-10000;
    for(const rig of actors.values()){
      for(const [bone,base] of rig.rest){
        bone.quaternion.copy(base);
        if(/^arm[LR]$/.test(bone.name))bone.scale.setScalar(1);
      }
      table.world.add(rig.root);table.locate(rig.name,rig.root);
    }
    for(const name of new Set([active,...names]))prepare(name);
  }
  function reach(i:number,name:string){
    index=i;begin=performance.now();
    sleeve.color.setHex(palette[name]??0x57352b).multiplyScalar(.56);
    leather.color.setHex(name==='skeleton'?0xc1ac82:name==='ghost'?0x99978c:0x754c32);

    actor=actors.get(name);
    if(actor)table.station.add(actor.root);
  }
  function animate(now:number,targets:T.Mesh[],bitten:boolean,reduced:boolean){
    const t=Math.max(0,now-begin),side=1;
    const end=bitten?2630:1100;
    const active=t<end;
    const exit=ease(t,end-(bitten?355:320),end);
    const wide=actor&&!reduced?ease(t,0,300)*(1-exit):0;
    const far=1-ease(targets[index].position.x,-2.2,1.3);
    const travelling=table.update(now,wide,wide*(.08+far*.84));
    arm.visible=active;
    upper.visible=lower.visible=elbow.visible=active;
    shadow.visible=active&&!!actor&&!reduced;
    if(actor)actor.root.visible=true;
    cue.intensity=0;
    if(!active)return travelling;
    const blend=reduced?1:ease(t,0,120)*(bitten?1:1-ease(t,935,1090));
    const enter=ease(t,35,442),press=ease(t,480,640);
    const clamp=bitten?ease(t,625,780):0;
    const pull=bitten?ease(t,1300,1630):ease(t,720,1040);
    const fall=bitten&&!reduced?ease(t,1420,2060):0;
    const impact=bitten&&!reduced?Math.sin(Math.PI*ease(t,1990,2250)):0;
    const shudder=bitten&&!reduced?.052*Math.sin(t*.048)*clamp*(1-pull):0;
    const lean=reduced?1:enter*(1-pull);
    const tip=targets[index].position.clone();
    tip.y+=.095+targets[index].scale.y*targets[index].userData.height+.10*(1-press);
    tip.applyAxisAngle(v(1,0,0),.71);
    tip.lerp(v(tip.x*.38,-1.86,3.23),clamp);
    table.station.worldToLocal(carriage.localToWorld(tip));
    cue.position.copy(tip);cue.position.z+=.43;
    cue.intensity=.38*(1-press);
    const shoulder=v(side*3.86,-1.35,5.25);
    if(actor){
      const {root,rest,bones}=actor;
      const recoil=bitten&&!reduced?Math.sin(Math.PI*ease(t,1080,1800)):0;
      const stagger=bitten?ease(t,1160,1610):0;
      const floor=-3.96;
      const angle=fall*1.49-.12*impact;
      // Step nearer to the centre teeth instead of stretching the forearm across the jaw.
      const distance=far;
      const step=ease(enter,0,.92)*(1-pull);
      const x=3.92-(.16+.75*distance)*step+.24*stagger-.85*fall+shudder;
      root.position.set(x,floor+.87+1.53*Math.cos(angle)+.26*recoil+.09*impact+.095*Math.sin(step*Math.PI)-.17*lean,5.1+.44*distance*step);
      root.rotation.order='ZXY';
      root.rotation.set(.04+fall*.18,-1.83+.41*lean+1.23*stagger,
        side*(.23*lean-.24*recoil-angle));
      for(const [bone,base] of rest){
        bone.quaternion.copy(base);
        const dir=bone.name.endsWith('L')?1:-1;
        if(bone.name==='head')bone.rotateX(.28*lean+.46*fall-.56*recoil);
        if(bone.name==='spine')bone.rotateX(.15*lean+.22*fall-.16*recoil);
        if(/^arm[LR]$/.test(bone.name)&&actor.name!=='ghost'){
          bone.scale.setScalar(dir===side?1-.96*blend:1);
          bone.rotateZ(dir*(.79*recoil+.19*fall));
          bone.rotateX(-.6*recoil);
        }
        if(/^leg[LR]$/.test(bone.name)&&actor.name!=='ghost')bone.rotateX(dir*(.25*lean+.47*fall+.39*Math.sin(step*Math.PI)));
      }
      root.updateMatrixWorld(true);
      const socket=bones.get(side===1?'armL':'armR');
      if(socket)table.station.worldToLocal(shoulder.setFromMatrixPosition(socket.matrixWorld));
      shadow.position.set(x,floor+.024,5.1);shadow.scale.x=1.34+fall*1.38;
      root.scale.setScalar(1-.18*fall);
    }
    const restTip=shoulder.clone().add(v(-side*(.91+.6*fall),-1.42+1.46*fall,.5));
    tip.lerp(restTip,reduced?0:1-lean);
    tip.y+=.36*Math.sin(enter*Math.PI)*(1-pull)+shudder;
    arm.position.copy(tip);
    arm.rotation.z=side*(1.24-.38*lean+.27*clamp+.68*fall);
    arm.rotation.x=-.19-.19*clamp;
    const size=(.58+.16*lean)*blend;
    arm.scale.set(-side*size,size,size);
    arm.updateMatrix();
    const wrist=v(.22,-1.54,1.44).applyMatrix4(arm.matrix);
    elbow.position.lerpVectors(shoulder,wrist,.49);
    // Bend in a plane perpendicular to the shoulder–wrist line.
    const axis=wrist.clone().sub(shoulder);
    const bend=Math.sqrt(Math.max(.24,1.42**2-axis.lengthSq()*.25));
    axis.normalize();
    const pole=v(.1,-1+.55*fall,.64+.42*lean);
    pole.addScaledVector(axis,-pole.dot(axis)).normalize();
    elbow.position.addScaledVector(pole,bend);
    elbow.position.z=Math.max(5.12,elbow.position.z);
    for(const part of [upper,lower])part.scale.x=part.scale.z=blend;
    elbow.scale.setScalar(blend);
    segment(upper,shoulder,elbow.position);segment(lower,elbow.position,wrist);
    return true;
  }
  return {arrange,prepare,reach,animate,showingActor:()=>!!actor?.root.visible,loaded:(name:string)=>actors.has(name)};
}
