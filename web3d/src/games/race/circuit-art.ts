import {patina} from './patina';
import * as T from 'three';
import type {Circuit} from './trials';

// All four sections share a metal batch and an unlit signal batch.
export function circuitArt(scene:T.Scene,c:Circuit){
  const cube=new T.BoxGeometry();
  const frame=new T.InstancedMesh(cube,new T.MeshStandardMaterial({roughness:.43,metalness:.59}),180);
  const light=new T.InstancedMesh(cube,new T.MeshBasicMaterial({toneMapped:false}),160);
  const pose=new T.Object3D(),color=new T.Color();
  const iron=0x594541,gold=0xd0934d,fire=0xff4c20,amber=0xffbc47,safe=0x72ffe5;
  for(const b of [frame,light]){
    b.frustumCulled=false;
    b.instanceMatrix.setUsage(T.DynamicDrawUsage);
    scene.add(b);
  }
  function box(b:T.InstancedMesh,x:number,y:number,z:number,w:number,h:number,d:number,tint:number,tilt=0){
    pose.position.set(x,y+c.floor,z);pose.scale.set(w,h,d);pose.rotation.z=tilt;pose.updateMatrix();
    b.setMatrixAt(b.count,pose.matrix);b.setColorAt(b.count++,color.setHex(tint));
  }
  // The emissive core marks collision height even when the flames flicker.
  const clock={value:0};
  const flame=(c.kind==='sigils'||c.kind==='surge')?new T.InstancedMesh(
    new T.PlaneGeometry(1,1),new T.ShaderMaterial({
      uniforms:{clock,noiseMap:{value:patina()}},side:T.DoubleSide,
      transparent:true,blending:T.AdditiveBlending,depthWrite:false,
      vertexShader:`
        varying vec2 vUv;
        void main(){
          vUv=uv;
          gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
        }`,
      fragmentShader:`
        uniform float clock;
        uniform sampler2D noiseMap;
        varying vec2 vUv;
        void main(){
          vec2 uv=vec2(vUv.x*1.6,vUv.y*.26);
          float drift=texture2D(noiseMap,uv-vec2(clock*.05,clock*.44)).r;
          vec3 n=texture2D(noiseMap,uv+vec2(.09*drift,clock*-.31)).rgb;
          float y=vUv.y;
          float heat=1.-smoothstep(.0,.93,y+.64*(.5-n.r)+.19*(.5-n.g));
          float edge=smoothstep(.0,.04,min(vUv.x,1.-vUv.x));
          gl_FragColor=vec4(mix(vec3(1.,.04,.003),vec3(1.,.86,.24),heat*heat),heat*edge*(1.-y)*1.25);
        }`
    }),16):undefined;
  if(flame){flame.frustumCulled=false;flame.material.forceSinglePass=true;scene.add(flame);}
  function blaze(x:number,z:number,width:number){
    if(!flame)return;
    pose.position.set(x,c.floor+.64,z);pose.scale.set(width,1.27,1);pose.rotation.z=0;
    pose.updateMatrix();flame.setMatrixAt(flame.count++,pose.matrix);
  }
  function draw(time:number){
    clock.value=time;
    if(flame)flame.count=0;
    frame.count=light.count=0;
    for(let i=0;i<4;i++){
      const z=c.lines[i],x=c.gaps[i],phase=c.phase[i];
      if(c.kind==='surge'){

        box(light,0,.24,z,9,.17,.23,fire);
        box(light,0,.33,z-.03,9,.048,.29,0xffe798);
        blaze(0,z,9.1);
        for(const s of [-1,1]){
          box(frame,s*4.4,.33,z,.28,.66,.55,iron);
          box(light,s*4.4,.6,z,.31,.095,.57,amber);
        }
      }else if(c.kind==='veil'){
        box(frame,0,3.05,z,9.42,.24,.46,iron);
        for(const s of [-1,1]){
          const edge=x+s*1.63,end=s*4.52,w=Math.abs(end-edge);
          box(frame,s*4.57,1.52,z,.23,3.04,.44,gold);
          for(const y of [.26,2.65])box(frame,(end+edge)/2,y,z,w,.16,.28,iron);
          for(let j=0;j<9;j++)box(frame,edge+(end-edge)*j/9,1.48,z,.076,2.88,.125,iron);
          box(frame,edge,1.51,z,.19,2.96,.29,gold);
          box(light,edge,1.52,z-.16,.062,2.88,.052,safe);
          box(light,x+s*.21,2.69,z-.21,.5,.085,.065,safe,s*.61);
        }
        box(light,x,.03,z,2.75,.034,.14,safe);
      }else if(c.kind==='vault'){
        const high=i%2===1,y=high?2.16:.42;
        for(const s of [-1,1]){
          box(frame,s*4.48,1.48,z,.31,2.96,.45,iron);
          for(const h of [.22,y,2.87])box(frame,s*4.48,h,z,.42,.18,.55,gold);
        }
        box(frame,0,y,z,8.85,.49,.48,0x762832);
        for(const dy of [-.22,.22])box(frame,0,y+dy,z,8.9,.072,.53,gold);
        for(let j=-3;j<=3;j++)for(const s of [-1,1]){
          box(light,j*1.19+s*.145,y,z-.256,.37,.075,.05,high?safe:amber,s*(high?.63:-.63));
        }
      }else{
        for(const lane of [-3,0,3]){
          const pass=lane===x,hot=!pass&&phase>.57;
          const tint=pass?safe:hot?fire:phase>.34?amber:0x9a6777;
          box(frame,lane,.012,z,2.92,.025,2.96,pass?0x185451:0x382331);
          for(const s of [-1,1]){
            box(light,lane+s*1.38,.035,z,.048,.028,2.82,tint);
            box(light,lane,.035,z+s*1.38,2.82,.028,.05,tint);
            box(light,lane+s*.31,.042,z,.095,.04,1.42,tint);
          }
          box(light,lane,.044,z,1.17,.036,.103,tint);
          if(hot){blaze(lane,z-.65,2.88);blaze(lane,z+.65,2.88);}
        }
      }
    }
    if(flame)flame.instanceMatrix.needsUpdate=true;
    for(const b of [frame,light]){
      b.instanceMatrix.needsUpdate=true;
      b.instanceColor!.needsUpdate=true;
    }
  }
  draw(0);
  return c.kind==='vault'?()=>{}:draw;
}
