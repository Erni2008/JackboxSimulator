import * as T from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// Build once per shape. Each moving assembly has three material batches, including its fasteners.
export function foundry(wood:T.Material, iron:T.Material, square:boolean) {
  const brass = new T.MeshStandardMaterial({color:0xc38b49,roughness:.38,metalness:.68,envMapIntensity:1.55});
  const cache = new Map<string,T.Group>();
  const bolt = new T.CylinderGeometry(.056,.068,.054,6);
  function ring(radius:number, width:number, bevel:number, sides=20) {
    const h=width/2;
    return new T.LatheGeometry([
      new T.Vector2(0,-h),new T.Vector2(radius-bevel,-h),
      new T.Vector2(radius,bevel-h),new T.Vector2(radius,h-bevel),
      new T.Vector2(radius-bevel,h),new T.Vector2(0,h)
    ],sides);
  }
  return (length:number,arms:number) => {
    const key=length+':'+arms;
    const cached=cache.get(key);
    if(cached) return cached.clone();
    const parts = new Map<T.Material,T.BufferGeometry[]>();
    const add=(mat:T.Material,shape:T.BufferGeometry,x=0,y=0,z=0,turn=0)=>{
      const geo=shape.index ? shape.toNonIndexed() : shape.clone();
      geo.translate(x,y,z).rotateY(turn);
      if(!parts.has(mat)) parts.set(mat,[]);
      parts.get(mat)!.push(geo);
    };
    add(wood,new T.CylinderGeometry(.8,.8,.78,24));
    for(const sign of [-1,1]){
      add(iron,ring(.87,.16,.025),0,sign*.31);
      add(brass,ring(.876,.024,.006),0,sign*.264);
    }
    const reach=Math.max(.5,length-.82);
    const timber=square ? new RoundedBoxGeometry(reach,.62,.62,1,.045) :
      new T.CylinderGeometry(.41,.42,reach,20).rotateZ(-Math.PI/2);
    // Keep grain spacing consistent across short and long sweeper variants.
    const uv=timber.attributes.uv;
    for(let i=0;i<uv.count;i++){
      if(square) uv.setX(i,uv.getX(i)*reach/2);
      else uv.setY(i,uv.getY(i)*reach/2.5);
    }
    const collar=square ? new RoundedBoxGeometry(.2,.697,.697,1,.036) :
      ring(.463,.20,.023,16).rotateZ(-Math.PI/2);
    const rim=square ? new RoundedBoxGeometry(.044,.707,.707,1,.014) :
      ring(.472,.044,.009,16).rotateZ(-Math.PI/2);
    const radial=square ? .353 : .464;
    for(let i=0;i<2*arms;i++){
      const turn=i*Math.PI/arms;
      add(wood,timber,.77+reach/2,0,0,turn);
      for(const x of [1.01,.8+reach*.56,length-.105]){
        add(iron,collar,x,0,0,turn);
        add(brass,rim,x-.065,0,0,turn);
        for(let j=0;j<4;j++){
          const a=j*Math.PI/2;
          add(brass,bolt.clone().rotateX(a),x+.024,radial*Math.cos(a),radial*Math.sin(a),turn);
        }
      }
      add(brass,new T.CylinderGeometry(.115,.148,.055,8).rotateZ(-Math.PI/2),length,0,0,turn);
    }
    const group=new T.Group();
    group.userData.keep=true;
    for(const [material,list] of parts){
      const mesh=new T.Mesh(mergeGeometries(list)!,material);
      mesh.castShadow=material!==brass;
      mesh.receiveShadow=true;
      group.add(mesh);
    }
    cache.set(key,group);
    return group.clone();
  };
}

// These are rigid subassemblies. The caller bakes each material into one mesh.
export function piston(steel:T.Material, cast:T.Material) {
  const group=new T.Group();
  const profile=[
    [0,-.55],[1.10,-.55],[1.20,-.47],[1.20,-.34],[1.12,-.30],
    [1.12,.28],[1.2,.32],[1.2,.43],[1.09,.54],[.58,.54],
    [.48,.67],[.34,.67],[.30,.76],[.21,.76],[.21,8.5],[0,8.5]
  ];
  const body=new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),32);
  // Cylinder UVs by actual height, not the spacing of the profile samples.
  const uv=body.attributes.uv;
  for(let i=0;i<uv.count;i++) uv.setXY(i,uv.getX(i)*3,body.attributes.position.getY(i)*.78);
  group.add(new T.Mesh(body,cast));
  for(const height of [-.32,.30,.64,.85,1.05]) {
    const radius=height<.5 ? 1.17 : height<.8 ? .46 : .25;
    const bead=new T.Mesh(new T.TorusGeometry(radius,.042,6,32).rotateX(Math.PI/2),steel);
    bead.position.y=height;
    group.add(bead);
  }
  const rivet=new T.CylinderGeometry(.075,.10,.08,6).rotateZ(-Math.PI/2);
  for(let j=0;j<12;j++){
    const angle=j*Math.PI/6;
    const stud=new T.Mesh(rivet,steel);
    stud.position.set(1.13*Math.cos(angle),0,1.13*Math.sin(angle));
    stud.rotation.y=-angle;
    group.add(stud);
  }
  return group;
}

export function portalFrame(stone:T.Material, trim:T.Material) {
  const group=new T.Group();
  for(let j=0;j<24;j++){
    const angle=j*Math.PI/12;
    const key=j%6===0;
    const shape=new RoundedBoxGeometry(key ? .385 : .306, key ? .53 : .39, key ? .56 : .4,1,.035);
    const pos=shape.attributes.position;
    for(let i=0;i<pos.count;i++){
      const radius=1.27+pos.getY(i);
      pos.setX(i,pos.getX(i)*radius/1.27);
      const uv=shape.attributes.uv;
      uv.setXY(i,uv.getX(i)*.36+j*.235,uv.getY(i)*.45+j*.13);
    }
    shape.computeVertexNormals();
    const block=new T.Mesh(shape,stone);
    block.position.set(-Math.sin(angle)*1.27,Math.cos(angle)*1.27,0);
    block.rotation.z=angle;
    group.add(block);
    if(key) {
      const jewel=new T.Mesh(new T.OctahedronGeometry(.15),trim);
      jewel.position.copy(block.position);
      jewel.position.z=.29;
      group.add(jewel);
    }
  }
  for(const z of [-.19,.19]){
    const rim=new T.Mesh(new T.TorusGeometry(1.093,.037,6,48),trim);
    rim.position.z=z;
    group.add(rim);
  }
  return group;
}

export function ramPlate(depth:number, length:number, metal:T.Material) {
  const g=new T.Group();
  const plate=new T.Mesh(new RoundedBoxGeometry(.18,1.7,depth,1,.055),metal);
  plate.position.x=-1.02;
  g.add(plate);
  // The passing player mostly sees the sides. Bind the timber with forged hoops
  // and diagonal braces using the same material batch as the striking face.
  const hoop=new RoundedBoxGeometry(.16,1.56,depth-.135,1,.028);
  const pin=new T.CylinderGeometry(.055,.067,.05,6).rotateX(Math.PI/2);
  const bays=Math.max(1,Math.round(length/2.1));
  const span=(length-.48)/bays;
  const brace=new RoundedBoxGeometry(Math.hypot(span,1.16),.105,.04,1,.012);
  for(let i=0;i<=bays;i++){
    const x=-.76+i*span;
    const band=new T.Mesh(hoop,metal);
    band.position.x=x;
    g.add(band);
    for(const side of [-1,1]){
      for(const y of [-.6,.6]){
        const stud=new T.Mesh(pin,metal);
        stud.position.set(x,y,side*(depth/2-.055));
        g.add(stud);
      }
      if(i===bays) continue;
      const strut=new T.Mesh(brace,metal);
      strut.position.set(x+span/2,0,side*(depth/2-.088));
      strut.rotation.z=(i%2?-1:1)*Math.atan2(1.16,span);
      g.add(strut);
    }
  }
  const spike=new T.ConeGeometry(.117,.35,8).rotateZ(Math.PI/2);
  const seat=new T.CylinderGeometry(.16,.19,.085,8).rotateZ(Math.PI/2);
  for(let i=0;i<6;i++) {
    const y=(i%2-.5)*.88, z=(Math.floor(i/2)-1)*(depth-.8)/2;
    const point=new T.Mesh(spike,metal),socket=new T.Mesh(seat,metal);
    point.position.set(-1.25,y,z);
    socket.position.set(-1.13,y,z);
    g.add(point,socket);
  }
  return g;
}

// A forged crescent with a honed edge and a strapped socket. All pendulums
// share the two batches, including the front and back rivets.
export function crescent(steel:T.Material){
  const blade=new T.Shape();
  blade.moveTo(-1.6,.1);
  blade.quadraticCurveTo(0,-1.15,1.6,.1);
  blade.quadraticCurveTo(0,-.45,-1.6,.1);
  const body=new T.ExtrudeGeometry(blade,{depth:.095,bevelThickness:.016,bevelSize:.014,bevelSegments:2,curveSegments:26}).translate(0,0,-.0475);
  const metal=new T.Mesh(body,steel);
  const fittings:T.BufferGeometry[]=[];
  function add(geo:T.BufferGeometry,color:number){
    const g=geo.index?geo.toNonIndexed():geo;
    const c=new T.Color(color),colors=new Float32Array(g.attributes.position.count*3);
    for(let i=0;i<colors.length;i+=3)c.toArray(colors,i);
    g.setAttribute('color',new T.BufferAttribute(colors,3));
    fittings.push(g);
  }
  const iron=0x43332a,brass=0xc78b47;
  add(new RoundedBoxGeometry(.34,.59,.22,2,.044).translate(0,-.047,0),iron);
  add(new T.TorusGeometry(.141,.042,7,18).translate(0,.29,0),brass);
  for(const sign of [-1,1]){
    const edge=new T.Shape();
    edge.moveTo(-1.58,.086);
    edge.quadraticCurveTo(0,-1.148,1.58,.086);
    edge.quadraticCurveTo(0,-.991,-1.58,.086);
    const bevel=new T.ShapeGeometry(edge,26);
    if(sign<0)bevel.rotateY(Math.PI);
    add(bevel.translate(0,0,sign*.066),0xc2cbcd);
    add(new T.CylinderGeometry(.131,.14,.045,12).rotateX(Math.PI/2).translate(0,-.12,sign*.12),brass);
    add(new T.CylinderGeometry(.076,.076,.065,6).rotateX(Math.PI/2).translate(0,-.12,sign*.144),iron);
    for(let i=-3;i<=3;i++)if(i){
      const x=i*.34;
      add(new T.SphereGeometry(.036,8,5).translate(x,-.307+.159*x*x,sign*.066),brass);
    }
  }
  const detail=new T.Mesh(mergeGeometries(fittings)!,new T.MeshStandardMaterial({
    vertexColors:true,metalness:.65,roughness:.36,envMapIntensity:1.55
  }));
  const assembly=new T.Group();
  metal.castShadow=true;
  assembly.add(metal,detail);
  return assembly;
}
