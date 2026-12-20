import * as T from 'three';

const remapped=new WeakSet<T.BufferGeometry>();
const animated=new WeakSet<T.AnimationClip>();

// Divide the existing limb influences between the original bone and a hinge.
// Keep four influences per vertex, including across UV seams.
function redistribute(g:T.BufferGeometry, hinges:Map<number,[number,number]>) {
  if(remapped.has(g))return;
  remapped.add(g);
  const {skinIndex:ids,skinWeight:w,position:p}=g.attributes;
  for(let i=0;i<p.count;i++){
    const influences:[number,number][]=[];
    for(let j=0;j<4;j++){
      const weight=w.getComponent(i,j);
      if(!weight)continue;
      const parent=ids.getComponent(i,j),joint=hinges.get(parent);
      const bend=joint?1-T.MathUtils.smoothstep(p.getY(i),joint[1]-.082,joint[1]+.082):0;
      if(joint&&bend>0)influences.push([joint[0],weight*bend]);
      if(bend<1)influences.push([parent,weight*(1-bend)]);
    }
    influences.sort((a,b)=>b[1]-a[1]||a[0]-b[0]);
    let total=0;
    for(let j=0;j<4;j++)total+=influences[j]?.[1]??0;
    if(!total)continue;
    for(let j=0;j<4;j++){
      ids.setComponent(i,j,influences[j]?.[0]??0);
      w.setComponent(i,j,(influences[j]?.[1]??0)/total);
    }
  }
}

export function articulate(root:T.Object3D,skin:T.SkinnedMesh,name:string,clips:T.AnimationClip[]){
  if(name==='ghost')return;
  root.updateMatrixWorld(true);
  const bones=skin.skeleton.bones.slice(), inverses=skin.skeleton.boneInverses.slice();
  const hinges=new Map<number,[number,number]>();
  const run=clips.find(clip=>clip.name==='run');
  if(!run)return;
  const times=Array.from({length:33},(_,i)=>run.duration*i/32);
  const x=new T.Vector3(1,0,0);
  for(const side of ['L','R'])for(const limb of ['leg','arm']){
    const parent=bones.findIndex(b=>b.name===limb+side);
    if(parent<0)continue;
    const base=bones[parent],leg=limb==='leg',joint=new T.Bone();
    joint.name=(leg?'knee':'elbow')+side;
    const pivot=leg?.235:.585;
    const bind=inverses[parent].clone().invert();
    const axis=x.clone().transformDirection(inverses[parent]);
    joint.position.set(leg?bind.elements[12]:(side==='L'?1:-1)*.308,pivot,0).applyMatrix4(inverses[parent]);
    base.add(joint);
    hinges.set(parent,[bones.length,pivot]);
    bones.push(joint);
    inverses.push(bind.multiply(new T.Matrix4().makeTranslation(joint.position.x,joint.position.y,joint.position.z)).invert());
    if(animated.has(run))continue;
    const curve:number[]=[],thigh:number[]=[];
    const rest=new T.Quaternion().setFromRotationMatrix(bind);
    const q=new T.Quaternion();
    for(let i=0;i<times.length;i++){
      const phase=i*Math.PI/16+(side==='L'?0:Math.PI);
      const recovery=Math.max(0,Math.sin(phase+.42));
      const bend=leg?.105+1.02*recovery*recovery:-(.37+.18*Math.cos(phase-.4));
      q.setFromAxisAngle(axis,bend).toArray(curve,i*4);
      if(leg){
        const angle=.656*Math.cos(phase)-.26*recovery-.07;
        q.setFromAxisAngle(x,angle).multiply(rest).toArray(thigh,i*4);
      }
    }
    const jump=clips.find(clip=>clip.name==='jump');
    if(jump){
      const tuck:number[]=[];
      const peak=leg?(side==='L'?.86:.61):-.45;
      for(const bend of [0,peak*.5,peak,peak*.46,peak*.28]){
        tuck.push(...q.setFromAxisAngle(axis,bend).toArray());
      }
      jump.tracks.push(new T.QuaternionKeyframeTrack(joint.name+'.quaternion',
        [0,.16,.45,.82,1].map(t=>t*jump.duration),tuck));
    }
    run.tracks.push(new T.QuaternionKeyframeTrack(joint.name+'.quaternion',times,curve));
    const k=run.tracks.findIndex(t=>t.name===base.name+'.quaternion');
    if(leg&&k>=0)run.tracks[k]=new T.QuaternionKeyframeTrack(base.name+'.quaternion',times,thigh);
  }
  redistribute(skin.geometry,hinges);
  skin.bind(new T.Skeleton(bones,inverses),skin.bindMatrix);
  if(animated.has(run))return;
  animated.add(run);
  // Counter-rotate the shoulders, keeping the gaze steady during the stride.
  const spine=run.tracks.findIndex(t=>t.name==='spine.quaternion');
  if(spine>=0){
    const turns:number[]=[],q=new T.Quaternion(),e=new T.Euler();
    for(let i=0;i<times.length;i++){
      const phase=i*Math.PI/16;
      q.setFromEuler(e.set(.106+.023*Math.cos(2*phase),.117*Math.cos(phase),.04*Math.sin(phase))).toArray(turns,i*4);
    }
    run.tracks[spine]=new T.QuaternionKeyframeTrack('spine.quaternion',times,turns);
  }
  const hips=run.tracks.findIndex(t=>t.name==='hips.position');
  if(hips>=0){
    const path=times.flatMap((_,i)=>{
      const phase=i*Math.PI/16;
      return [.014*Math.sin(phase),.489+.035*Math.cos(2*phase),0];
    });
    const track=new T.VectorKeyframeTrack('hips.position',times,path);
    run.tracks[hips]=track;
    fitFootfall(root,skin,run,track);
  }
}

// Bake contact into the visual clip once, before the game's mixer binds it.
// Sample the original low mesh so neither phones nor the race loop pay for IK.
function fitFootfall(root:T.Object3D,skin:T.SkinnedMesh,run:T.AnimationClip,track:T.VectorKeyframeTrack){
  const pos=skin.geometry.attributes.position,feet:number[]=[];
  for(let i=0;i<pos.count;i++)if(pos.getY(i)<.19)feet.push(i);
  if(!feet.length)return;
  const mixer=new T.AnimationMixer(root);
  mixer.clipAction(run).play();
  const point=new T.Vector3(),count=track.times.length-1,delta:number[]=[];
  for(let i=0;i<count;i++){
    mixer.setTime(track.times[i]);
    root.updateMatrixWorld(true);
    let lowest=Infinity;
    for(const j of feet)lowest=Math.min(lowest,skin.getVertexPosition(j,point).y);
    const flight=Math.max(0,Math.cos(4*Math.PI*i/count));
    delta.push(T.MathUtils.clamp(.005+.062*flight*flight-lowest,-.09,.135));
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
  for(let i=0;i<=count;i++){
    const a=delta[(i+count-1)%count],b=delta[i%count],c=delta[(i+1)%count];
    track.values[i*3+1]+=.15*(a+c)+.7*b;
  }
}
