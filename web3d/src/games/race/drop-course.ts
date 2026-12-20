// Shaft coordinates: x right, y down on screen, depth away from the camera.
export const SPACING = 16, COUNT = 12, END = SPACING * (COUNT + 1);
export class DropGate {
  x:number; y:number; angle=0;
  readonly sector:number;
  readonly depth:number;
  readonly half:number;
  constructor(readonly index:number,readonly cx:number,readonly cy:number,readonly phase:number){
    this.x=cx; this.y=cy;
    this.sector=Math.floor(index/4);
    this.depth=(index+1)*SPACING;
    this.half=2.35-index*.065;
  }

  // Drive the mechanism by travel, not the wall clock. Both the spectator
  // and a player retrying a checkpoint see the same path on every device.
  pose(depth:number){
    if(!this.sector)return;
    const u=Math.max(0,Math.min(1,1-(this.depth-depth)/SPACING));
    const a=this.phase+u*Math.PI;
    if(this.sector===1){
      this.x=this.cx+(this.index%2?0:1.32*Math.sin(a));
      this.y=this.cy+(this.index%2?1.32*Math.sin(a):0);
    }else{
      this.x=this.cx+.76*Math.cos(a);
      this.y=this.cy+.76*Math.sin(a);
      this.angle=(this.index%2?1:-1)*a*.6;
    }
  }

  fits(x:number,y:number){
    const dx=x-this.x,dy=y-this.y,r=this.half-.32;
    if(!this.sector)return dx*dx+dy*dy<=r*r;
    const c=Math.cos(this.angle),s=Math.sin(this.angle);
    return Math.max(Math.abs(dx*c+dy*s),Math.abs(dy*c-dx*s))<=r;
  }
}

export class DropCourse {
  x = 0; y = 0; depth = 0; cleared = 0; misses = 0; pause = 0;
  gates: DropGate[] = [];
  streak=0; best=0;
  // Only count the current route. Retrying a sector cannot farm extra gates.
  private centered = new Set<number>();
  get perfect(){return this.centered.size;}
  constructor(seed:number) {
    let angle = seed % 360 * Math.PI / 180;
    for (let i=0;i<COUNT;i++) {
      seed = (Math.imul(seed,1664525)+1013904223)>>>0;
      angle += (seed & 0x80000000 ? 1 : -1) * (1.25 + (seed >>> 8) % 110 / 100);
      const radius = i<4 ? 2.45+i*.14 : i<8 ? 2.45 : 2.7;
      const gate=new DropGate(i,Math.cos(angle)*radius,Math.sin(angle)*radius,seed/4294967296*Math.PI*2);
      gate.pose(0);
      this.gates.push(gate);
    }
  }
  get checkpoint(){return Math.min(2,Math.floor(this.cleared/4));}
  step(dt:number,dx:number,dy:number){
    if(this.depth>=END)return;
    const gain=dt*9.5/Math.max(1,Math.hypot(dx,dy));
    this.x=Math.max(-5.5,Math.min(5.5,this.x+gain*dx));
    this.y=Math.max(-5.5,Math.min(5.5,this.y+gain*dy));
    if(this.pause>0){this.pause=Math.max(0,this.pause-dt);return;}
    this.depth=Math.min(END,this.depth+dt*(10+this.checkpoint*2));
    const gate=this.gates[this.cleared];
    if(!gate)return;
    gate.pose(this.depth);
    if(this.depth<gate.depth)return;
    if(gate.fits(this.x,this.y)){
      if(Math.hypot(this.x-gate.x,this.y-gate.y)<=gate.half*.44){
        this.centered.add(this.cleared);
        this.streak++;
        this.best=Math.max(this.best,this.streak);
      }else this.streak=0;
      this.cleared++;
      return;
    }
    this.misses++;
    this.cleared=this.checkpoint*4;
    this.streak=0;
    for(const id of this.centered)if(id>=this.cleared)this.centered.delete(id);
    this.depth=this.cleared*SPACING;
    this.x=this.y=0;
    this.gates[this.cleared].pose(this.depth);
    this.pause=.65;
  }
}
