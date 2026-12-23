import {makeTable} from './croc-table';
import {makeArm} from './croc-arm';
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {ParametricGeometry} from 'three/addons/geometries/ParametricGeometry.js';
const {sin,cos,PI,sqrt,abs,pow}=Math;
const V=T.Vector3;

// Periodic Voronoi cells with raised centres and dark, recessed borders.
function scales(){
  const n=512, count=23, data=new Uint8Array(n*n*4);
  let seed=381;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const cells=Array.from({length:count*count},()=>[.14+.72*rand(),.14+.72*rand(),rand()]);
  for(let i=0;i<n*n;i++){
    const u=i%n*count/n,v=Math.floor(i/n)*count/n;
    let a=8,b=8,h=0;
    for(let j=Math.floor(v)-1;j<=Math.floor(v)+1;j++)for(let k=Math.floor(u)-1;k<=Math.floor(u)+1;k++){
      const c=cells[(j+count)%count*count+(k+count)%count];
      const d=(k+c[0]-u)**2+(j+c[1]-v)**2;
      if(d<a){b=a;a=d;h=c[2]}else if(d<b)b=d;
    }
    const value=32+107*Math.min(1,(sqrt(b)-sqrt(a))*5)+69*h+28*rand()-32*a;
    data.set([value,value,value,255],i*4);
  }
  const map=new T.DataTexture(data,n,n);
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.generateMipmaps=true;map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;
  map.needsUpdate=true;
  return map;
}

export function mount(stage:HTMLElement,buttons:HTMLButtonElement[]){
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true});
  const canvas=renderer.domElement;
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-3.3,3.3,2.62,-4.09,.1,60);
  camera.position.z=15;
  camera.zoom=.995;camera.updateProjectionMatrix();
  const upper=new T.Group(),lower=new T.Group();
  scene.add(upper,lower);
  scene.add(new T.HemisphereLight(0xffeddb,0xa5776a,.56));
  function light(color:number,power:number,x:number,y:number,z:number){
    const l=new T.DirectionalLight(color,power);l.position.set(x,y,z);scene.add(l);return l;
  }
  const key=light(0xffe6bf,3.65,-4,7,4);
  light(0xff5634,2.1,-5,1,-2);
  light(0xb6daff,1.05,4,1,5);
  light(0xffcc88,2.55,3,5,-4);
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFShadowMap;
  key.castShadow=true;
  // Centre the shadow frustum on the near station during close-ups.
  scene.add(key.target);
  key.target.position.set(1,-.5,6.3);
  key.position.add(key.target.position);
  key.shadow.mapSize.set(1024,1024);
  Object.assign(key.shadow.camera,{left:-5,right:5,bottom:-6,top:5,near:.1,far:23});
  key.shadow.normalBias=.023;
  const texture=scales();
  const fine=texture.clone();fine.repeat.set(5,5);fine.needsUpdate=true;
  function material(color:number,roughness=.45,bump=0){
    return new T.MeshStandardMaterial({color,roughness,side:T.DoubleSide,
      ...(bump?{map:bump>.03?texture:fine,bumpMap:bump>.03?texture:fine,bumpScale:bump}:{})});
  }
  const hide=material(0x42624c,.34,.23),ridge=material(0x687d4d,.35,.19);
  const lip=material(0x82744d,.54,.07),gum=material(0x893232,.34,.022);
  const flesh=material(0x66252c,.35,.018),dark=material(0x180b10),bone=material(0xfff2d5,.24);
  function mesh(parent:T.Object3D,g:T.BufferGeometry,m:T.Material){
    const obj=new T.Mesh(g,m);obj.receiveShadow=true;obj.castShadow=true;parent.add(obj);return obj;
  }
  const ball=new T.SphereGeometry(1,28,18);
  function oval(parent:T.Object3D,m:T.Material,x:number,y:number,z:number,w:number,h:number,d:number){
    const obj=mesh(parent,ball,m);obj.position.set(x,y,z);obj.scale.set(w,h,d);return obj;
  }
  function line(parent:T.Object3D,m:T.Material,points:T.Vector3[],r:number){
    return mesh(parent,new T.TubeGeometry(new T.CatmullRomCurve3(points),points.length*2,r,12),m);
  }
  // Turned mahogany and brass stand. Its local Y axis leans toward the viewer.
  const stand=new T.Group();
  scene.add(stand);
  stand.position.set(0,-3.21,2.4);
  stand.rotation.x=0;
  // Soft occlusion under the chin fades out toward the rim.
  const contact=new T.CircleGeometry(1,72);
  const tones=new Float32Array(contact.attributes.position.count*4);
  tones[3]=.97;
  contact.setAttribute('color',new T.BufferAttribute(tones,4));
  const pad=mesh(stand,contact,new T.MeshBasicMaterial({vertexColors:true,
    transparent:true,depthWrite:false}));
  pad.rotation.x=-PI/2;pad.scale.set(2.48,1.72,1);pad.position.set(0,.24,.87);
  pad.castShadow=false;
  const wood=material(0x482118,.49,.014);
  const brass=material(0xc49350,.31,.012);
  brass.metalness=.45;
  const bronze=material(0x563323,.38,.015);
  bronze.metalness=.35;
  function disc(parent:T.Group,m:T.Material,r:number,h:number,y:number){
    const part=mesh(parent,new T.CylinderGeometry(r,r,h,80),m);
    part.position.y=y;
    return part;
  }
  disc(stand,wood,2.77,.57,-.465);
  disc(stand,wood,2.89,.34,-.03);
  disc(stand,brass,2.93,.045,.116);
  disc(stand,brass,2.92,.045,-.18);
  disc(stand,bronze,2.83,.075,.173);
  disc(stand,dark,2.76,.03,.22);
  const lamps:T.MeshStandardMaterial[]=[];
  for(let i=-8;i<=8;i++){
    const a=i*.183;
    if(abs(i)<=3){
      const lamp=material(0x491310,.2);
      lamps.push(lamp);
      oval(stand,brass,sin(a)*2.89,-.03,cos(a)*2.89,.12,.12,.11);
      oval(stand,lamp,sin(a)*2.961,-.03,cos(a)*2.961,.084,.085,.081);
      continue;
    }
    oval(stand,brass,sin(a)*2.886,-.03,cos(a)*2.886,.045,.045,.045);
  }
  for(const s of [-1,1]){
    const post=mesh(stand,new T.CylinderGeometry(.13,.25,2.65,20),bronze);
    post.position.set(2.56*s,1.48,-1.59);
    for(const y of [.34,.52,2.48,2.65]){
      disc(stand,brass,y<1?.29:.21,.08,y).position.set(s*2.56,y,-1.59);
    }
    const axle=new T.Group();
    axle.position.set(s*2.51,-.27,1.3);
    axle.rotation.x=PI/2;
    scene.add(axle);
    disc(axle,bronze,.486,.36,0);
    disc(axle,brass,.459,.07,.19);
    disc(axle,wood,.385,.03,.24);
    disc(axle,brass,.234,.08,.28);
    disc(axle,bronze,.13,.025,.33);
    mesh(axle,new T.BoxGeometry(.196,.025,.045),dark).position.y=.35;
    for(let i=0;i<8;i++){
      oval(axle,brass,.32*sin(i*PI/4),.266,.32*cos(i*PI/4),.035,.035,.035);
    }
    stand.attach(axle);
  }
  // The same horseshoe outline drives both gums, both jaws and tooth sockets.
  function rim(a:number){
    return new V(2.42*sin(a)*(1-.09*cos(a)),0,1.04+4.05*cos(a));
  }
  const arc=Array.from({length:65},(_,i)=>rim((i/64-.5)*PI));
  for(const jaw of [upper,lower]){
    const sign=jaw===upper?1:-1;
    const g=new ParametricGeometry((u,v,p)=>{
      const a=2*PI*u,z=6.4*v-1.25,t=Math.max(0,(z-1.04)/4.12);
      const w=sqrt(1-t*t)*(1-.09*t);
      const top=pow(abs(sin(a)),.68);
      const y=sin(a)>0?top*(sign===1?1.32-.46*v+.09*cos(13*v):.61):-.11*top;
      p.set(2.45*w*Math.sign(cos(a))*pow(abs(cos(a)),.8),sign*(.09+y)*Math.min(1,w*3),z);
    },96,72);
    mesh(jaw,g,hide);
    line(jaw,lip,arc.map(p=>new V(p.x*1.014,sign*(.13+.04*sin(6*p.z)+.022*cos(p.x*11)),p.z)),.19);
    line(jaw,gum,arc.map(p=>new V(p.x*.91,-sign*.02,p.z*.94)),.21);
  }
  oval(lower,flesh,0,.03,2.52,2.02,.29,2.22);
  // Stretch the soft palate between the two hinge lines as the jaws rotate.
  const lining=material(0x561928,.56,.012);
  const throat=mesh(scene,new ParametricGeometry((u,v,p)=>{
    const x=u*2-1;
    p.set(x*2.37,2*v-1,.36+1.23*x*x+.06*sin(22*v)*x*x);
  },48,32),lining);
  oval(throat,dark,0,.04,.48,1.25,.62,.22);
  for(const s of [-1,1]){
    for(let i=0;i<3;i++){
      const points=Array.from({length:13},(_,j)=>{
        const t=j/12;
        return new V(s*(1.54+.225*i+.12*sin(PI*t)),2*t-1,1.04+.18*i);
      });
      line(throat,lining,points,.115);
    }
  }
  const tongue=new ParametricGeometry((u,v,p)=>{
    const a=PI*2*u,r=sin(v*PI);
    const x=1.48*r*cos(a),z=3.12+1.4*r*sin(a);
    const crease=.044*Math.exp(-x*x*54);
    const ripple=.011*sin(z*16+abs(x)*3)*x*x;
    p.set(x,.17+.36*cos(PI*v)-crease+ripple,z);
  },72,32);
  for(let i=0;i<73;i++)tongue.attributes.normal.setXYZ(i,0,1,0);
  mesh(lower,tongue,gum);

  const black=material(0x040704,.18);
  const amber=material(0xd38c27,.23);
  amber.vertexColors=true;
  const iris=new ParametricGeometry((u,v,p)=>{
    const a=2*PI*u;
    p.set(.345*v*cos(a),.345*v*sin(a),.09*(1-v*v));
  },128,12);
  const pigment=[];
  for(let i=0;i<iris.attributes.position.count;i++){
    const a=iris.attributes.uv.getX(i)*PI*2,r=iris.attributes.uv.getY(i);
    const k=(.88+.24*cos(a*58)+.16*sin(a*37+r*4))*(1-.82*r**6);
    pigment.push(k,k*.85,k*.53);
  }
  iris.setAttribute('color',new T.Float32BufferAttribute(pigment,3));
  const glint=new T.MeshBasicMaterial({color:0xffffff});
  const eyes:T.Group[]=[];
  const lids:T.Mesh[]=[];
  for(const s of [-1,1]){
    oval(upper,hide,s*1.46,1.05,.44,.91,1.05,1.23);
    oval(upper,dark,s*1.53,1.53,1.37,.64,.405,.42);
    const eye=new T.Group();eye.position.set(s*1.53,1.53,1.52);upper.add(eye);eyes.push(eye);
    mesh(eye,iris,amber).position.z=.268;
    oval(eye,black,0,0,.346,.065,.258,.037);
    oval(eye,glint,-.084,.081,.367,.043,.039,.018);
    oval(eye,glint,.066,.032,.362,.014,.014,.012);
    for(const edge of [1,-1]){
      const lid=new ParametricGeometry((u,v,p)=>{
        const x=u*2-1;
        const arc=sqrt(1-x*x);
        const width=edge===1?.49:.38;
        p.set(s*(1.53+x*(.62+v*.16)),1.52+.17*x+edge*(.198+v*width)*arc,
          1.28+arc*(.63+.06*sin(PI*v)-.83*v*v));
      },48,16);
      const piece=mesh(upper,lid,edge===1?ridge:hide);
      const offsets=new Float32Array(lid.attributes.position.count*3);
      for(let i=0;i<lid.attributes.position.count;i++){
        const x=lid.attributes.uv.getX(i)*2-1;
        const w=sqrt(1-x*x)*(1-lid.attributes.uv.getY(i));
        offsets[i*3+1]=-edge*.205*w;
        offsets[i*3+2]=.04*w;
      }
      lid.morphTargetsRelative=true;
      lid.morphAttributes.position=[new T.BufferAttribute(offsets,3)];
      piece.updateMorphTargets();
      lids.push(piece);
    }
    for(let i=0;i<6;i++){
      const z=1.42+.45*i;
      oval(upper,hide,s*(1.12-.10*i),.90-.046*i,z,.24,.14,.37);
    }
    oval(upper,hide,s*.79,.60,4.52,.62,.39,.54);
    oval(upper,black,s*.79,.74,4.99,.25,.124,.072).rotation.z=s*.32;
    for(let i=0;i<9;i++){
      const p=rim(.27+i*.14);
      oval(upper,hide,s*p.x,.32+.06*sin(i*4),p.z,.16,.13,.16);
    }

  }
  bone.vertexColors=true;
  function fang(parent:T.Group,p:T.Vector3,size:number,sign:number){
    const g=new ParametricGeometry((u,v,out)=>{
      const r=size*pow(1-v,.49)*(.31+.055*sin(v*PI));
      out.set(r*cos(2*PI*u)-p.x*.045*v*v,sign*size*(v-.05),r*sin(2*PI*u)-.18*v*v);
    },30,18);
    // A collapsed pole otherwise receives undefined normals on the enamel tip.
    const normals=g.attributes.normal;
    for(let i=normals.count-31;i<normals.count;i++)normals.setXYZ(i,0,sign,0);
    const enamel=[];
    for(let i=0;i<g.attributes.position.count;i++){
      const v=g.attributes.uv.getY(i);
      const k=1-.52*(1-v)**4;
      enamel.push(k,k*k,k**3);
    }
    g.setAttribute('color',new T.Float32BufferAttribute(enamel,3));

    const obj=mesh(parent,g,bone);obj.userData.height=size;obj.position.copy(p);return obj;
  }
  for(let i=-8;i<=8;i++){
    const p=rim(i*.17);p.x*=.93;p.z*=.96;
    fang(upper,p,i%3===0?.67:.39+.08*cos(i*3),-1);
  }
  const targets=[-1.29,-.95,-.57,-.19,.19,.57,.95,1.29].map(a=>{
    const p=rim(a);p.x*=.91;p.z*=.94;p.y=.08;
    oval(lower,flesh,p.x,.09,p.z,.33,.15,.33);
    return fang(lower,p,.86+.07*sin(8*a),1);
  });
  const enamel=targets.map(obj=>obj.material=bone.clone());
  // Batch only rigid pieces. Teeth, eyes and palate keep independent transforms.
  for(const jaw of [upper,lower,stand,...stand.children.filter((child):child is T.Group=>child instanceof T.Group)]){
    const groups=new Map<T.Material,T.BufferGeometry[]>();
    for(const item of [...jaw.children]){
      if(!(item instanceof T.Mesh)||item===pad||lids.includes(item)||targets.includes(item))continue;
      item.updateMatrix();
      const parts=groups.get(item.material)||[];
      parts.push(item.geometry.clone().applyMatrix4(item.matrix));
      groups.set(item.material,parts);
      jaw.remove(item);
    }
    for(const [mat,parts] of groups){
      mesh(jaw,mergeGeometries(parts)!,mat);
      for(const g of parts)g.dispose();
    }
  }
  const carriage=new T.Group();
  for(const node of [...scene.children])if(!(node instanceof T.Light))carriage.add(node);
  const table=makeTable(scene,camera,carriage);
  key.position.set(-6,13,11);
  Object.assign(key.shadow.camera,{left:-14,right:14,bottom:-14,top:14,far:40});
  key.shadow.camera.updateProjectionMatrix();
  const arm=makeArm(scene,fine,camera,renderer,table,carriage,refresh);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frame=0,last=0,aim=0,bite=0,snapAt=-1000,blinkAt=-1000;
  let previousSafe=0,recoilAt=-1000;
  function blink(){
    if(!document.hidden&&!stage.classList.contains('bite')){
      blinkAt=performance.now();
      refresh();
    }
    setTimeout(blink,4200+1600*Math.random());
  }
  if(!reduced)setTimeout(blink,3100);
  function refresh(){if(!frame&&!renderer.getContext().isContextLost())frame=requestAnimationFrame(draw)}
  function draw(now:number){
    frame=0;
    const dt=Math.min(.033,(now-last)/1000);last=now;
    let moving=false;
    function approach(value:number,target:number,speed:number){
      if(reduced||Math.abs(value-target)<.001)return target;
      moving=true;
      return value+Math.sign(target-value)*Math.min(abs(value-target),speed*dt);
    }
    const closed=stage.classList.contains('bite');
    const safe=stage.classList.contains('danger')?previousSafe:buttons.reduce((n,button)=>n+Number(button.disabled),0);
    if(previousSafe!==safe){
      if(safe>previousSafe&&!reduced)recoilAt=now;
      previousSafe=safe;
      lamps.forEach((lamp,i)=>lamp.emissive.setHex(i<safe?0xff911e:0));
    }
    const age=(now-recoilAt)/310;
    const recoil=age>=0&&age<1&&!closed?sin(age*PI*2)*(1-age)**2:0;
    if(age<1&&!closed)moving=true;
    if(!closed)snapAt=-1000;
    else if(snapAt<0)snapAt=now;
    const snap=(now-snapAt)/125;
    if(closed&&!reduced){
      bite=snap<1?snap*snap:1-.095*abs(sin((snap-1)*4))*Math.exp(-2*(snap-1));
      if(snap<3)moving=true;
    }else bite=approach(bite,closed?1:0,4);
    const phase=Math.min(1,Math.max(0,(now-blinkAt)/210));
    const blinkAmount=phase<1?sin(PI*phase):0;
    for(const lid of lids)lid.morphTargetInfluences![0]=blinkAmount;
    if(phase<1)moving=true;
    upper.rotation.x=-.089+bite*.477+recoil*.112;
    throat.scale.y=1.2-.99*bite;
    throat.position.y=-.41-.19*bite;
    lower.rotation.x=.71-bite*.18;

    for(const eye of eyes)eye.rotation.y=aim*3;
    targets.forEach((obj,i)=>{
      enamel[i].emissive.setHex(buttons[i].classList.contains("aim")?0xa35a13:0);
      obj.scale.y=approach(obj.scale.y,buttons[i].disabled ? .06 : 1-.93*bite,7);
    });

    if(arm.animate(now,targets,closed,reduced))moving=true;
    renderer.render(scene,camera);
    if(!stage.classList.contains("reach"))targets.forEach((obj,i)=>{
      const p=obj.parent!.localToWorld(obj.position.clone().add(new V(0,.39,0))).project(camera);
      buttons[i].style.left=(p.x+1)*50+'%';
      buttons[i].style.top=(1-p.y)*50+'%';
    });
    if(moving)refresh();
  }
  function resize(){
    renderer.setPixelRatio(Math.min(2,devicePixelRatio));
    renderer.setSize(stage.clientWidth,stage.clientHeight,false);refresh();
  }
  stage.addEventListener('pointermove',e=>{
    if(e.pointerType==='touch'||reduced)return;
    const r=stage.getBoundingClientRect();aim=((e.clientX-r.left)/r.width-.5)*.11;refresh();
  });
  stage.addEventListener('pointerleave',()=>{aim=0;refresh()});
  const observer=new MutationObserver(refresh);
  observer.observe(stage,{attributes:true,attributeFilter:['class','disabled'],subtree:true});
  canvas.addEventListener('webglcontextlost',()=>{
    stage.classList.remove('real');
    cancelAnimationFrame(frame);frame=0;
    for(const button of buttons){
      button.style.left=button.dataset.left!;
      button.style.top=button.dataset.top!;
    }
  });
  canvas.addEventListener('webglcontextrestored',()=>{stage.classList.add('real');refresh()});
  for(const button of buttons){
    button.dataset.left=button.style.left;
    button.dataset.top=button.style.top;
  }
  resize();new ResizeObserver(resize).observe(stage);
  stage.prepend(canvas);stage.classList.add('real');
  function arrange(all:string[],living:string[],active:string,reset=false,instant=false){
    const duration=table.layout(all,living,active,reset,instant||reduced);
    arm.arrange(all,active);
    refresh();
    return duration;
  }
  return {arrange,showingActor:arm.showingActor,loaded:arm.loaded,prepare:arm.prepare,reach(i:number,name:string){arm.reach(i,name);refresh()}};
}
export {RoomConnection,formPost} from './runtime/network';
