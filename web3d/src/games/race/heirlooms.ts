import {landmarks} from './landmarks';
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import type {Course} from './course';
import {t} from './i18n';

const themes={
  cliffs:{color:0xffae42,title:t('Солнце','Sun')},
  graveyard:{color:0x9dabff,title:t('Луна','Moon')},
  manor:{color:0xff6271,title:t('Ключ','Key')},
  crypt:{color:0x56f1c2,title:t('Руна','Rune')}
};

// Shared embossed brass medallions. One batch per material for the entire course.
export function heirlooms(scene:T.Scene,course:Course,hunt:boolean){
  landmarks(scene,course);
  const theme=themes[course.theme];
  const brass:T.BufferGeometry[]=[], enamel:T.BufferGeometry[]=[];
  function add(g:T.BufferGeometry,color:number,lit=false){
    const geo=g.index?g.toNonIndexed():g;
    const c=new T.Color(color),v=new Float32Array(geo.attributes.position.count*3);
    for(let i=0;i<v.length;i+=3)c.toArray(v,i);
    geo.setAttribute('color',new T.BufferAttribute(v,3));
    (lit?enamel:brass).push(geo);
  }
  const gold=0xe6a558;
  add(new T.CylinderGeometry(.445,.445,.087,32).rotateX(Math.PI/2),0x241921);
  add(new T.TorusGeometry(.435,.032,6,36),gold);
  function stroke(x:number,y:number,u:number,v:number,w=.032){
    add(new T.BoxGeometry(w,Math.hypot(u-x,v-y)+.018,.034)
      .rotateZ(-Math.atan2(u-x,v-y)).translate((x+u)/2,(y+v)/2,.068),theme.color,true);
  }
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8;
    add(new T.OctahedronGeometry(i%4?.018:.034).translate(.376*Math.cos(a),.376*Math.sin(a),.05),gold);
  }
  switch(course.theme){
    case 'cliffs':
      add(new T.SphereGeometry(.144,16,10).scale(1,1,.42).translate(0,0,.056),theme.color,true);
      for(let i=0;i<12;i++){
        const a=i*Math.PI/6,x=Math.cos(a),y=Math.sin(a),r=i%2?.26:.32;
        stroke(.19*x,.19*y,r*x,r*y);
      }
      break;
    case 'graveyard':{
      const moon=new T.Shape();
      moon.moveTo(.112,.293);moon.bezierCurveTo(-.409,.235,-.37,-.36,.147,-.26);
      moon.bezierCurveTo(-.095,-.16,-.134,.144,.112,.293);
      add(new T.ExtrudeGeometry(moon,{depth:.02,bevelEnabled:false}).translate(0,0,.06),theme.color,true);
      add(new T.OctahedronGeometry(.073).scale(.7,1.52,.55).translate(.151,.04,.08),theme.color,true);
      break;
    }
    case 'manor':
      add(new T.TorusGeometry(.113,.029,6,24).translate(0,.162,.076),theme.color,true);
      stroke(0,.05,0,-.27,.048);stroke(0,-.155,.083,-.155);stroke(0,-.25,.126,-.25);
      break;
    case 'crypt':
      stroke(0,-.31,0,.32);stroke(-.146,.16,0,.31);stroke(0,.31,.146,.16);
      stroke(-.146,.16,.146,-.1);stroke(.146,.16,-.146,-.1);
      break;
  }
  const spots=course.checkpoints.slice(1).map(z=>new T.Vector3(0,course.spawnY(z)+4.37,z-.09));
  spots.unshift(new T.Vector3(0,course.spawnY(course.finishZ)+7.03,course.finishZ-.1));
  const drops=hunt?[new T.Vector3(-2.4,1.15,9),...course.checkpoints.slice(1).map((z,i)=>
    new T.Vector3((i%2?1:-1)*2.65,course.spawnY(z)+1.15,z+1.55))]:[];
  const seen=new Set<number>(),pose=new T.Object3D();
  const total=spots.length+drops.length;
  const shell=new T.InstancedMesh(mergeGeometries(brass)!,new T.MeshStandardMaterial({vertexColors:true,metalness:.58,roughness:.36,envMapIntensity:1.55}),total);
  const mark=new T.InstancedMesh(mergeGeometries(enamel)!,new T.MeshBasicMaterial({vertexColors:true,toneMapped:false}),total);
  const batches=[shell,mark];
  function place(id:number,p:T.Vector3,scale:number,yaw:number,offset=0){
    pose.position.copy(p);pose.position.y+=offset;
    pose.rotation.y=Math.PI+yaw;pose.scale.setScalar(scale);pose.updateMatrix();
    for(const batch of batches)batch.setMatrixAt(id,pose.matrix);
  }
  spots.forEach((p,i)=>place(i,p,i===0?1.64:1,0));
  drops.forEach((p,i)=>place(spots.length+i,p,1,0));
  for(const b of batches){b.computeBoundingSphere();b.boundingSphere!.radius+=1;scene.add(b);}
  const rings=hunt?new T.InstancedMesh(new T.RingGeometry(.89,.97,40).rotateX(-Math.PI/2),
    new T.MeshBasicMaterial({color:theme.color,transparent:true,opacity:.76,depthWrite:false,blending:T.AdditiveBlending}),drops.length):undefined;
  if(rings){rings.frustumCulled=false;scene.add(rings);}
  return {drops,seen,title:theme.title,animate(time:number){
    if(!drops.length)return;
    drops.forEach((p,i)=>place(spots.length+i,p,seen.has(i)?0:1.13,.53*Math.sin(time*1.9+i),.13*Math.sin(time*3+i)));
    if(rings){
      drops.forEach((p,i)=>{
        pose.position.copy(p);pose.position.y-=1.11;
        pose.scale.setScalar(seen.has(i)?0:1+.105*Math.sin(time*3+i));
        pose.updateMatrix();rings.setMatrixAt(i,pose.matrix);
      });
      rings.instanceMatrix.needsUpdate=true;
    }
    for(const b of batches)b.instanceMatrix.needsUpdate=true;
  }};
}
