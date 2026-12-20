import * as T from 'three';

function skull(){
  // Cross sections from upper jaw to crown. Concentrate vertices around the orbits.
  const rings=[
    [-.15,.077,.041,.093],[-.129,.09,.048,.095],[-.12,.084,.04,.092],
    [-.094,.098,.063,.085],[-.066,.136,.117,.032],[-.04,.154,.144,.012],
    [-.014,.156,.154,.006],[.019,.164,.158,.005],[.049,.168,.162,.003],
    [.067,.167,.168,0],[.12,.149,.143,-.01],[.164,.098,.099,-.016],[.188,0,0,-.015]
  ];
  const half=[.16,.33,.51,.72,.95,1.27,1.67,2.14,2.65];
  const angles=[-Math.PI,...half.map(a=>-a).reverse(),0,...half];
  const xyz:number[]=[],rgb:number[]=[],indices:number[]=[];
  const stride=angles.length;
  for(const [row,[y,rx,rz,offset]] of rings.entries()){
    for(const [col,a] of angles.entries()){
      const x=Math.sin(a)*rx;
      const orbit=((Math.abs(x)-.073)/.055)**2+((y-.005)/.052)**2;
      const eye=Math.abs(a)<1 ? 1-T.MathUtils.smoothstep(orbit,.28,1.31) : 0;
      const nose=a===0 && row>=3 && row<=5 ? 1 : 0;
      const seam=row===2 || (row<2 && col%2===0 && Math.abs(a)<1);
      const shade=(.85+.11*Math.sin(col*84+row*19))*(1-.98*eye)*(1-.97*nose)*(seam?.36:1);
      xyz.push(x,y,offset+rz*Math.cos(a)-eye*.069-nose*.045);
      rgb.push(shade,shade*.82,shade*.55);
      const i=row*stride+col,j=row*stride+(col+1)%stride;
      if(row<rings.length-1) indices.push(i,j,i+stride,j,j+stride,i+stride);
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function ossuary(points:T.Vector3[]){
  const group=new T.Group(),geo=skull();
  const bone=new T.MeshStandardMaterial({vertexColors:true,roughness:.84});
  const sections=new Map<number,T.Vector3[]>();
  for(const p of points){
    const key=Math.floor(p.z/36);
    if(!sections.has(key)) sections.set(key,[]);
    sections.get(key)!.push(p);
  }
  const pose=new T.Object3D();
  for(const section of sections.values()){
    const batch=new T.InstancedMesh(geo,bone,section.length);
    section.forEach((p,i)=>{
      const tilt=Math.sin(p.z*31+p.y*7);
      pose.position.copy(p);
      pose.rotation.set(.08*tilt,-Math.sign(p.x)*2.22+.24*tilt,.11*Math.cos(i*13.8),'YXZ');
      pose.scale.setScalar(.97+.065*tilt);
      pose.updateMatrix();
      batch.setMatrixAt(i,pose.matrix);
    });
    batch.computeBoundingSphere();
    group.add(batch);
  }
  return group;
}
