import * as T from 'three';

// Retarget both the rest pose and all TRS clips. Leave the leg pivots and
// global root motion intact so foot contact and obstacle timings are unchanged.
const adjusted=new WeakSet<T.AnimationClip>();
export function tailor(root:T.Object3D,name:string,clips:T.AnimationClip[]){
  if(name==='ghost')return;
  const head=root.getObjectByName('head'), spine=root.getObjectByName('spine');
  if(!head||!spine)return;
  const factor=name==='plague_doctor'?.82:name==='pumpkin'?.78:name==='voodoo'?.79:.73;
  const rise=name==='voodoo'?.031:(1-factor)*.62;
  head.scale.multiplyScalar(factor);
  spine.position.y+=rise*.52;
  head.position.y+=rise*.48;
  for(const clip of clips){
    if(adjusted.has(clip))continue;
    adjusted.add(clip);
    for(const track of clip.tracks){
      // GLTFLoader can share output accessors between tracks and clips.
      if(!['head.scale','head.position','spine.position'].includes(track.name))continue;
      track.values=track.values.slice();
      if(track.name==='head.scale'){
        for(let i=0;i<track.values.length;i++)track.values[i]*=factor;
      }else if(track.name==='head.position'||track.name==='spine.position'){
        const offset=rise*(track.name==='head.position'?.48:.52);
        for(let i=1;i<track.values.length;i+=3)track.values[i]+=offset;
      }
    }
  }
  root.updateMatrixWorld(true);
}
