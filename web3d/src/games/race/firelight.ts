import * as T from 'three';

type Wick={at:T.Vector3; power:number; phase:number};

// Hold one light on either side of the path. Only relocate a light after
// fading it out, so passing a row of lamps never sweeps light across a wall.
export class Firelight {
  private sides=[-1,1].map(()=>({
    lamps:[] as Wick[], active:undefined as Wick|undefined,
    light:new T.PointLight(0xffaa61,0,9,2)
  }));
  add(p:T.Vector3,power:number){
    this.sides[p.x<0?0:1].lamps.push({at:p.clone(),power,phase:p.x*2+p.z*1.7});
  }
  mount(scene:T.Scene){
    for(const side of this.sides)if(side.lamps.length)scene.add(side.light);
  }
  update(focus:T.Vector3,time:number,dt:number){
    for(const side of this.sides){
      const {light,active}=side;
      let best:Wick|undefined,score=0;
      for(const wick of side.lamps){
        const dz=wick.at.z-focus.z;
        if(Math.abs(dz)>16)continue;
        const dx=wick.at.x-focus.x,dy=wick.at.y-focus.y-1;
        const rank=wick.power*(wick===active?1.32:1)/(5+dx*dx+dy*dy+dz*dz);
        if(rank>score){best=wick;score=rank;}
      }
      if(active!==best){
        light.intensity*=Math.exp(-dt*24);
        if(light.intensity>.09)continue;
        side.active=best;
        light.intensity=0;
        if(best)light.position.copy(best.at);
      }
      if(best){
        const f=time*7+best.phase;
        const target=best.power*(1+.038*Math.sin(f)+.025*Math.sin(f*2.37));
        light.intensity+=(target-light.intensity)*(1-Math.exp(-dt*12));
      }
    }
  }
}
