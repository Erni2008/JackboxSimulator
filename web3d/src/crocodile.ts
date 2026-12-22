import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {ParametricGeometry} from 'three/addons/geometries/ParametricGeometry.js';
const {sin,cos,PI,sqrt,abs,pow}=Math;
const V=T.Vector3;

// Periodic Voronoi cells with raised centres and dark, recessed borders.
function scales(){
  const n=512, count=36, data=new Uint8Array(n*n*4);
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
    const value=52+95*Math.min(1,(sqrt(b)-sqrt(a))*6)+56*h+32*rand()-39*a;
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
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-3.3,3.3,2.77,-3.94,.1,40);
  camera.position.z=15;
  camera.zoom=1.035;camera.updateProjectionMatrix();
  const upper=new T.Group(),lower=new T.Group();
  scene.add(upper,lower);
  scene.add(new T.HemisphereLight(0xdcf8ff,0xffceac,.94));
  function light(color:number,power:number,x:number,y:number,z:number){
    const l=new T.DirectionalLight(color,power);l.position.set(x,y,z);scene.add(l);return l;
  }
  const key=light(0xffebc1,2.85,-5,6,6);
  light(0x70efff,3.4,4,4,-3);
  light(0xffcb98,1.04,4,-1,5);
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFShadowMap;
  key.castShadow=true;
  key.shadow.mapSize.set(1024,1024);
  Object.assign(key.shadow.camera,{left:-5,right:5,bottom:-6,top:5,near:.1,far:23});
  key.shadow.normalBias=.023;
  const texture=scales();
  const fine=texture.clone();fine.repeat.set(5,5);fine.needsUpdate=true;
  function material(color:number,roughness=.45,bump=0){
    return new T.MeshStandardMaterial({color,roughness,side:T.DoubleSide,
      ...(bump?{map:bump>.03?texture:fine,bumpMap:bump>.03?texture:fine,bumpScale:bump}:{})});
  }
  const hide=material(0x607a41,.51,.088),ridge=material(0x839848,.46,.085);
  const lip=material(0x908649,.46,.045),gum=material(0xc05d54,.32,.022);
  const flesh=material(0x8c3541,.32,.018),dark=material(0x180b10),bone=material(0xffedc4,.29);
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
      const y=sin(a)>0?top*(sign===1?1.14-.42*v+.12*cos(13*v):.61):-.11*top;
      p.set(2.45*w*Math.sign(cos(a))*pow(abs(cos(a)),.8),sign*(.09+y)*Math.min(1,w*3),z);
    },96,72);
    mesh(jaw,g,hide);
    line(jaw,lip,arc.map(p=>new V(p.x*1.014,sign*(.13+.037*sin(6*p.z)),p.z)),.19);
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
  oval(lower,gum,0,.2,3.29,1.38,.26,1.31);
  line(lower,flesh,[new V(0,.43,2.77),new V(.02,.46,3.27),new V(0,.404,4.05)],.021);
  const amber=material(0xe4a32b,.22,.025),black=material(0x040704,.18);
  const glint=new T.MeshBasicMaterial({color:0xffffff});
  const eyes:T.Group[]=[];
  for(const s of [-1,1]){
    oval(upper,hide,s*1.47,.84,.38,.9,1.04,1.14);
    oval(upper,dark,s*1.49,1.12,1.08,.64,.59,.56);
    const eye=new T.Group();eye.position.set(s*1.49,1.15,1.19);upper.add(eye);eyes.push(eye);
    oval(eye,amber,0,0,0,.5,.5,.53);
    oval(eye,black,0,0,.46,.102,.36,.106);
    oval(eye,glint,-.108,.145,.515,.061,.061,.032);
    const brow=Array.from({length:21},(_,i)=>{
      const t=i/20;return new V(s*(.75+1.5*t),1.04+.56*sin(t*PI)+.15*t,1.27-.32*t);
    });
    line(upper,ridge,brow,.155);
    for(const p of [brow[0],brow[20]])oval(upper,ridge,p.x,p.y,p.z,.17,.16,.17);
    for(let i=0;i<6;i++){
      const z=1.42+.45*i;
      oval(upper,hide,s*(1.12-.10*i),.90-.046*i,z,.24,.14,.37);
    }
    oval(upper,hide,s*.79,.49,4.52,.62,.39,.54);
    oval(upper,black,s*.79,.61,4.99,.25,.124,.072).rotation.z=s*.32;
    for(let i=0;i<9;i++){
      const p=rim(.27+i*.14);
      oval(upper,hide,s*p.x,.32+.06*sin(i*4),p.z,.16,.13,.16);
    }

  }
  function fang(parent:T.Group,p:T.Vector3,size:number,sign:number){
    const g=new ParametricGeometry((u,v,out)=>{
      const r=size*pow(1-v,.62)*(.31+.055*sin(v*PI));
      out.set(r*cos(2*PI*u)-p.x*.045*v*v,sign*size*v,r*sin(2*PI*u)-.11*v*v);
    },30,18);
    const obj=mesh(parent,g,bone);obj.position.copy(p);return obj;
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
  // Batch only rigid pieces. Teeth, eyes and palate keep independent transforms.
  for(const jaw of [upper,lower]){
    const groups=new Map<T.Material,T.BufferGeometry[]>();
    for(const item of [...jaw.children]){
      if(!(item instanceof T.Mesh)||targets.includes(item))continue;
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
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frame=0,last=0,aim=0,yaw=0,bite=0;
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
    bite=approach(bite,closed?1:0,closed?7:3);
    yaw=approach(yaw,aim,.65);
    upper.rotation.x=-.138+bite*.588;
    throat.scale.y=1.2-.99*bite;
    throat.position.y=-.41-.19*bite;
    lower.rotation.x=.74-bite*.26;
    scene.rotation.y=yaw;
    for(const eye of eyes)eye.rotation.y=aim*3;
    targets.forEach((obj,i)=>{
      obj.scale.y=approach(obj.scale.y,buttons[i].disabled ? .06 : 1-.93*bite,7);
    });

    renderer.render(scene,camera);
    targets.forEach((obj,i)=>{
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
}
