import * as T from 'three';

// Approximate sky visibility by projecting the bind-pose point cloud onto
// small depth buffers. Store the result in the existing vertex shade channel.
export function bakeOcclusion(g:T.BufferGeometry,colors:Uint8Array){
  const pos=g.attributes.position.array,norm=g.attributes.normal.array;
  const count=g.attributes.position.count;
  const size=64,depth=new Float32Array(size*size);
  const bins=new Uint16Array(count),dist=new Float32Array(count);
  const block=new Float32Array(count),weight=new Float32Array(count);
  for(let k=0;k<18;k++){
    const a=2.39996323*k,y=1-2*(k+.5)/18,r=Math.sqrt(1-y*y);
    const c=Math.cos(a),s=Math.sin(a),x=c*r,z=s*r;
    depth.fill(-Infinity);
    for(let i=0,j=0;i<count;i++,j+=3){
      const px=pos[j],py=pos[j+1]-.78,pz=pos[j+2];
      const u=Math.floor(32+29*(s*px-c*pz));
      const v=Math.floor(32+29*(r*py-y*(c*px+s*pz)));
      const b=bins[i]=u+v*size;
      const d=dist[i]=px*x+py*y+pz*z;
      if(d>depth[b])depth[b]=d;
    }
    for(let i=0,j=0;i<count;i++,j+=3){
      const w=norm[j]*x+norm[j+1]*y+norm[j+2]*z;
      if(w<=0)continue;
      const gap=depth[bins[i]]-dist[i];
      weight[i]+=w;
      if(gap>.044)block[i]+=w*Math.min(1,(gap-.044)*24)/(1+gap*1.6);
    }
  }
  for(let i=0;i<count;i++)block[i]/=Math.max(.001,weight[i]);
  // One adjacency pass softens sparse samples on broad triangles.
  const index=g.index;
  dist.fill(0);weight.fill(0);
  if(index)for(let i=0;i<index.count;i+=3){
    const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2);
    const sum=block[a]+block[b]+block[c];
    dist[a]+=sum;dist[b]+=sum;dist[c]+=sum;
    weight[a]+=3;weight[b]+=3;weight[c]+=3;
  }
  for(let i=0;i<count;i++){
    const shade=.3*block[i]+.7*dist[i]/Math.max(1,weight[i]);
    colors[i*3]=Math.round(colors[i*3]*(1-.77*shade));
  }
}
