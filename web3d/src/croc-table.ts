import * as T from 'three';
const tau=2*Math.PI;
const ease=T.MathUtils.smoothstep;
const radius=6.3;
const floor=-3.96;
const pivot=2.4;

// The table, the fixed seats and the travelling carriage share one coordinate system.
export function makeTable(scene:T.Scene,camera:T.OrthographicCamera,carriage:T.Group){
  const world=new T.Group();
  scene.add(world);
  const wood=document.createElement('canvas');
  wood.width=wood.height=1024;
  const c=wood.getContext('2d')!;
  let seed=127;
  const noise=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let i=0;i<16;i++){
    const y=i*64;
    c.fillStyle=['#653a26','#563023','#73442e','#512d20'][i%4];
    c.fillRect(0,y,1024,64);
    for(let n=0;n<230;n++){
      const x=noise()*1100-250,h=y+noise()*62;
      c.beginPath();c.moveTo(x,h);
      c.bezierCurveTo(x+66,h+6*noise(),x+200,h-5*noise(),x+100+noise()*450,h+2);
      c.strokeStyle=noise()<.65?'#170a0640':'#ffaa6824';
      c.lineWidth=noise()+.24;c.stroke();
    }
    c.fillStyle='#160b07';c.fillRect(0,y,1024,1.8);
    c.fillStyle='#dc925566';c.fillRect(0,y+2,1024,1);
  }
  c.translate(512,512);
  for(const r of [78,84,115,268,277,402,477,489,500]){
    c.strokeStyle='#c39855';c.lineWidth=r===489?5:1.6;
    c.beginPath();c.arc(0,0,r,0,tau);c.stroke();
  }
  for(let i=0;i<64;i++){
    c.rotate(tau/64);
    c.fillStyle='#d5ad6c';c.fillRect(-1.5,454,3,i%4?12:21);
    if(!(i%4)){
      c.beginPath();c.moveTo(-8,112);c.lineTo(0,50);c.lineTo(8,112);c.lineTo(0,135);c.fill();
    }
  }
  const map=new T.CanvasTexture(wood);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  const varnish=c.createRadialGradient(0,0,35,0,0,511);
  varnish.addColorStop(0,'#ffb96a14');varnish.addColorStop(.71,'#200b0640');varnish.addColorStop(1,'#0d0402a0');
  c.fillStyle=varnish;c.fillRect(-512,-512,1024,1024);
  const top=new T.Mesh(new T.CircleGeometry(12.4,128),new T.MeshStandardMaterial({map,bumpMap:map,bumpScale:.036,roughness:.65}));
  top.rotation.x=-Math.PI/2;top.position.y=floor;top.receiveShadow=true;world.add(top);
  for(const [r,h,y,color] of [[12.38,.83,-.43,0x33170c],[12.44,.09,-.09,0xb38a51],[12.42,.09,-.73,0x9d7036]]){
    const rim=new T.Mesh(new T.CylinderGeometry(r,r,h,128,1,true),new T.MeshStandardMaterial({color,roughness:.44}));
    rim.position.y=floor+y;world.add(rim);
  }
  const station=new T.Group(),mobile=new T.Group();
  world.add(station,mobile);mobile.add(carriage);
  carriage.position.z=-pivot;
  const axis=new T.Vector3(0,1,0);
  const place=(node:T.Object3D,angle:number,distance:number)=>{
    node.rotation.y=angle;
    node.position.set(Math.sin(angle)*distance,0,Math.cos(angle)*distance);
  };
  const halo=new T.PointLight(0xffbf62,6,6,2);
  world.add(halo);
  const pads:T.Group[]=[];
  const figures=new Map<string,T.Group>();
  for(let i=0;i<8;i++){
    const group=new T.Group();
    const ring=new T.Mesh(new T.RingGeometry(1.51,1.60,48),new T.MeshBasicMaterial({color:0xb38a51}));
    ring.rotation.x=-Math.PI/2;ring.position.set(3.92,floor+.015,5.1);
    const spot=new T.Mesh(new T.CircleGeometry(1.51,44),new T.MeshBasicMaterial({color:0x100707,transparent:true,opacity:.5}));
    spot.rotation.x=-Math.PI/2;spot.position.copy(ring.position);
    group.add(ring,spot);world.add(group);pads.push(group);
  }
  let angle=0,from=0,start=-10000,initial=true,key='',duration=0;
  let names:string[]=[],survivors:string[]=[],focusName="";
  function layout(all:string[],living:string[],active:string,reset:boolean,instant:boolean){
    const id=all.join('|')+':'+active;
    if(id===key&&!reset)return 0;
    names=all;survivors=living;focusName=active;
    const target=Math.max(0,all.indexOf(active))*tau/all.length;
    initial=reset||!key||key.split(':')[0]!==all.join('|');
    from=initial?target:angle;
    angle=from+Math.atan2(Math.sin(target-from),Math.cos(target-from));
    key=id;start=performance.now();
    duration=instant?0:initial?1350:1650;
    place(station,angle,radius-pivot);
    halo.position.set(3.2,floor+2.6,radius-pivot+5.9).applyAxisAngle(axis,angle);
    pads.forEach((pad,i)=>{
      pad.visible=i<all.length;
      if(!pad.visible)return;
      place(pad,i*tau/all.length,radius-pivot);
      const mat=(pad.children[0] as T.Mesh<T.RingGeometry,T.MeshBasicMaterial>).material;
      mat.color.setHex(all[i]===active?0xffbe56:living.includes(all[i])?0xa7804a:0x691e19);
    });
    return duration;
  }
  function locate(name:string,root:T.Group){
    const i=names.indexOf(name);
    figures.set(name,root);
    root.visible=i>=0&&survivors.includes(name);
    if(!root.visible)return;
    const a=i*tau/names.length;
    root.position.set(3.92,floor+2.4,radius-pivot+5.1).applyAxisAngle(axis,a);
    root.rotation.set(0,a-1.83,0);root.scale.setScalar(1);
  }
  function update(now:number,action:number,swivel:number){
    const p=duration?Math.min(1,Math.max(0,(now-start)/duration)):1;
    const wide=(initial?1:ease(p,0,.24))*(1-ease(p,.69,1));
    const progress=ease(p,initial?.08:.2,.79);
    const heading=from+(angle-from)*progress;
    // Quadratic track with its control point inside the ring of seats.
    const u=1-progress;
    const startRadius=initial?0:radius*u*u;
    const endRadius=radius*progress*(initial?1:progress);
    mobile.position.set(Math.sin(from)*startRadius+Math.sin(angle)*endRadius,0,
      Math.cos(from)*startRadius+Math.cos(angle)*endRadius);
    mobile.rotation.y=heading;
    for(const [name,root] of figures){
      const participating=survivors.includes(name);
      const focus=name===focusName;
      if(root.parent===world)root.visible=participating&&(focus||wide>.42);
    }
    mobile.rotation.y+=Math.sin(progress*Math.PI)*(initial?-.24:.3*Math.sign(angle-from))+.065+swivel;
    mobile.position.x+=Math.cos(angle)*swivel*.95;
    mobile.position.z-=Math.sin(angle)*swivel*.95;
    // Keep a stable overview while the trap changes seats; follow only on arrival.
    world.rotation.y=-(from+(angle-from)*ease(p,.48,1));
    halo.intensity=2+7*wide;
    const local=1-wide;
    camera.zoom=(.753-.093*action)*local+.244*wide;
    const pitch=.195+wide*.81;
    const target=new T.Vector3((1.13+.42*action)*local,-.59-.82*wide,radius*local);
    camera.position.copy(target).add(new T.Vector3(0,Math.sin(pitch)*23,Math.cos(pitch)*23));
    camera.rotation.x=-pitch;
    camera.updateProjectionMatrix();
    world.updateMatrixWorld(true);
    return p<1;
  }
  return {world,station,layout,locate,update};
}
