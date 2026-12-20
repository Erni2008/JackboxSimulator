import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import type {Course} from './course';

// The same assembly repeats along the track, anchored outside the running lanes.
export function landmarks(scene:T.Scene,course:Course){
  const parts:T.BufferGeometry[]=[];
  const iron=0x43363a,bronze=0xad7241,stone=0x716966;
  function add(raw:T.BufferGeometry,color:number){
    const g=raw.index?raw.toNonIndexed():raw;
    const c=new T.Color(color),v=new Float32Array(g.attributes.position.count*3);
    for(let i=0;i<v.length;i+=3)c.toArray(v,i);
    g.setAttribute('color',new T.BufferAttribute(v,3));
    parts.push(g);
  }
  function bar(x:number,y:number,u:number,v:number,r:number,color:number,z=0){
    add(new T.CylinderGeometry(r,r,Math.hypot(u-x,v-y)+.04,8).rotateZ(-Math.atan2(u-x,v-y))
      .translate((x+u)/2,(y+v)/2,z),color);
  }
  for(const s of [-1,1]){
    const x=s*5.5;
    if(course.theme==='cliffs'){
      // Timber trestle, diagonal bracing and bronze bosses.
      bar(x,.25,x+s*1.35,4.8,.14,0x56372a);
      bar(x,2.4,x+s*1.6,4.84,.12,0x734932);
      bar(x,3.8,0,4.42,.09,bronze);
      for(let j=0;j<5;j++)bar(x+s*j*.31,4.13,x+s*j*.31,4.84,.044,iron);
      bar(x,4.14,x+s*1.67,4.14,.11,iron);
      bar(x,4.84,x+s*1.67,4.84,.11,bronze);
      for(const y of [2.4,3.8])add(new T.OctahedronGeometry(.2).translate(x,y,-.235),bronze);
    }else if(course.theme==='graveyard'){
      // Pointed wrought-iron tracery.
      for(const offset of [0,.16]){
        const curve=new T.QuadraticBezierCurve3(new T.Vector3(x,3.23+offset,0),new T.Vector3(s*3.35,5.15+offset,0),new T.Vector3(0,4.4+offset,0));
        add(new T.TubeGeometry(curve,20,.055,6,false),iron);
      }
      for(let j=1;j<=7;j++){
        const px=s*j*.67,y=4.62+.23*Math.sin(j*.52)-.47*(j/7)**3;
        bar(px,3.68,px,y,.032,iron);
        add(new T.OctahedronGeometry(.095).scale(1,2.7,1).translate(px,y,0),bronze);
      }
      bar(x,3.65,0,3.65,.066,iron);
    }else if(course.theme==='manor'){
      // Gilt carved lintel with velvet inset panels.
      for(const y of [3.78,4.06,4.59])bar(x,y,0,y,.077,bronze);
      add(new T.BoxGeometry(5.34,.49,.18).translate(s*2.7,4.325,.03),0x571526);
      for(let j=1;j<=7;j++)add(new T.BoxGeometry(.265,.265,.12).rotateZ(Math.PI/4).translate(s*j*.675,4.32,-.1),bronze);
      for(let j=0;j<4;j++)add(new T.BoxGeometry(.75-j*.125,.22,.59).translate(x-s*.22,3.9-j*.235,0),j%2?bronze:iron);
    }else{
      // Stepped voussoirs and oxidised copper bands.
      for(let j=0;j<9;j++){
        const px=(j+.5)*.599;
        add(new T.BoxGeometry(.58,.68,.52).rotateZ(-s*.093).translate(s*px,4.45-px*.095,.23),j%2?stone:0x585559);
        add(new T.BoxGeometry(.14,.36,.065).rotateZ(.65*s).translate(s*px,4.45-px*.095,-.061),0x528b79);
      }
      bar(x,3.55,0,4.09,.085,0x426e69);
    }
  }
  const zs=course.checkpoints.slice(1);
  const gates=new T.InstancedMesh(mergeGeometries(parts)!,new T.MeshStandardMaterial({vertexColors:true,metalness:.27,roughness:.63}),zs.length);
  zs.forEach((z,i)=>gates.setMatrixAt(i,new T.Matrix4().makeTranslation(0,course.spawnY(z),z)));
  gates.receiveShadow=true;
  gates.computeBoundingSphere();
  scene.add(gates);
}
