import * as T from 'three';

// One curved midpoint per edge. Average the projection onto the two endpoint
// tangent planes. UV seams retain separate indices but share a geometric point.
export function refine(source:T.BufferGeometry){
  const index=source.index, a=source.attributes;
  if(!index || !a.skinWeight || !a.color) return source;
  const count=a.position.count, ids=new Map<string,number>(), weld:number[]=[];
  const smooth:T.Vector3[]=[];
  const p=new T.Vector3(), q=new T.Vector3(), d=new T.Vector3();
  for(let i=0;i<count;i++){
    p.fromBufferAttribute(a.position,i);
    const key=p.toArray().map(x=>Math.round(x*1e5)).join(',');
    const id=ids.get(key)??i;
    ids.set(key,id);weld.push(id);
    (smooth[id]??=new T.Vector3()).add(q.fromBufferAttribute(a.normal,i));
  }
  smooth.forEach(n=>n.normalize());
  const edges=new Map<number,number>(),faces:number[]=[];
  const pos=Array.from(a.position.array), normals=Array.from(a.normal.array);
  const uvs=Array.from(a.uv.array), colors=Array.from(a.color.array);
  const weights:number[]=[], joints:number[]=[];
  for(let i=0;i<count;i++) for(let k=0;k<4;k++){
    weights.push(a.skinWeight.getComponent(i,k));joints.push(a.skinIndex.getComponent(i,k));
  }
  const influences=new Float32Array(256);
  function split(i:number,j:number){
    const key=Math.min(i,j)*count+Math.max(i,j);
    const cached=edges.get(key);
    if(cached!==undefined)return cached;
    const id=pos.length/3;edges.set(key,id);
    p.fromBufferAttribute(a.position,i);q.fromBufferAttribute(a.position,j);
    const n=smooth[weld[i]],m=smooth[weld[j]];
    d.subVectors(q,p);
    const k=.19*T.MathUtils.smoothstep(n.dot(m),.18,.85);
    p.lerp(q,.5).addScaledVector(n,-k*n.dot(d)).addScaledVector(m,k*m.dot(d));
    pos.push(p.x,p.y,p.z);
    q.fromBufferAttribute(a.normal,i).add(d.fromBufferAttribute(a.normal,j)).normalize();
    normals.push(q.x,q.y,q.z);
    for(let c=0;c<2;c++)uvs.push((uvs[i*2+c]+uvs[j*2+c])*.5);
    for(let c=0;c<3;c++)colors.push((colors[i*3+c]+colors[j*3+c])*.5);
    const bones:number[]=[];
    for(const v of [i,j])for(let c=0;c<4;c++){
      const b=joints[4*v+c],w=weights[4*v+c];
      if(w>0){if(!influences[b])bones.push(b);influences[b]+=w;}
    }
    bones.sort((x,y)=>influences[y]-influences[x]||x-y);
    let sum=0;
    for(let c=0;c<4;c++)sum+=influences[bones[c]]||0;
    for(let c=0;c<4;c++){joints.push(bones[c]??0);weights.push((influences[bones[c]]||0)/sum);}
    for(const b of bones)influences[b]=0;
    return id;
  }
  for(let i=0;i<index.count;i+=3){
    const x=index.getX(i),y=index.getX(i+1),z=index.getX(i+2);
    const u=split(x,y),v=split(y,z),w=split(z,x);
    faces.push(x,u,w,u,y,v,w,v,z,u,v,w);
  }
  const g=new T.BufferGeometry();
  g.setIndex(faces);
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));
  g.setAttribute('color',new T.Uint8BufferAttribute(colors,3,true));
  g.setAttribute('skinIndex',new T.Uint16BufferAttribute(joints,4));
  g.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
  g.computeBoundingSphere();
  return g;
}
