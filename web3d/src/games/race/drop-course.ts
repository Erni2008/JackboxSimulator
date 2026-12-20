// Shaft coordinates: x right, y down on screen, depth away from the camera.
export const SPACING = 16, COUNT = 12, END = SPACING * (COUNT + 1);
export const GRAVITY=15, TERMINAL=34, POOL=1.95;
export type Block={x:number,y:number,d:number,w:number,h:number,l:number};
export function hits(b:Block,x:number,y:number){
  const dx=Math.max(0,Math.abs(b.x-x)-b.w/2);
  const dy=Math.max(0,Math.abs(b.y-y)-b.h/2);
  return dx*dx+dy*dy<.32*.32;
}

// Each section has a suggested line for precision bonuses. Any open space is legal.
export class DropGate {
  get sector(){return Math.floor(this.index/4);}
  get depth(){return (this.index+1)*SPACING;}
  readonly blocks:Block[]=[];
  constructor(readonly index:number,readonly x:number,readonly y:number,seed:number){
    const sign=(x||y)<0?-1:1;
    const add=(u:number,v:number,offset:number,w:number,h:number,l:number)=>{
      this.blocks.push(x?{x:u*sign,y:v,d:this.depth-offset,w,h,l}:
        {x:v,y:u*sign,d:this.depth-offset,w:h,h:w,l});
    };
    const flip=seed&1?1:-1;
    // Vary the silhouettes and heights of the four outer islands.
    for(const a of [-1,1])for(const b of [-1,1])
      add(a*4.45,b*4.45,10+(a*flip+b)*1.4,2.6+a*.5,2.6+b*.5,1.3+(seed%3)*.65);
    if(this.sector===1){
      // A broken staircase leaves several lanes around the central stack.
      for(let j=-4;j<=4;j++){
        add(-Math.abs(j)*.8,j*flip,2+Math.abs(j)*.9,1.65,1,1.5);
      }
      add(4.85,0,8,2.3,12,1);
      add(-5,0,5,2,12,1);
      return;
    }
    if(this.sector===2){
      // Split pillars and two offset shelves above the reservoir.
      for(const a of [-1,1]){
        add(0,a*3.8,4,1.5,4.4,2);
        add(4.75,a*2.7,7,2.5,2,3);
        add(-4.75,a*2.7,7,2.5,2,3);
      }
      add(-1.6,0,2,5.2,3.2,2);
      add(4.9,0,1.5,2.2,5,1);
      return;
    }
    if(index%2){
      for(let j=-3;j<=3;j++)add(-Math.abs(j)*.45,j*1.6,2+Math.abs(j),1.6,1.6,1.5);
      add(4.9,0,6,2.2,6,2);
      return;
    }
    add(-3.55,flip*1.6,7,4.9,1.6,1.2);
    add(4.95,-flip*1.8,6,2.1,3.6,2);
    add(0,0,1.3,1.35+this.sector*.24,12,1.25);
    add(-3.5,-flip*3,2.6,5,6,1.2);
    add(4.9,flip*3,2,2.2,6,1.4);
  }
  threat(depth:number){
    let next=this.depth;
    for(const b of this.blocks)if(b.d+b.l/2>=depth)next=Math.min(next,Math.max(depth,b.d-b.l/2));
    return next;
  }
  fits(x:number,y:number,depth:number){
    return !this.blocks.some(b=>b.d+b.l/2>=depth&&hits(b,x,y));
  }
}

export class DropCourse {
  x = 0; y = 0; depth = 0; cleared = 0; misses = 0; pause = 0;
  gates: DropGate[] = [];
  streak=0; best=0;
  // Only count the current route. Retrying a sector cannot farm extra gates.
  private centered = new Set<number>();
  get perfect(){return this.centered.size;}
  constructor(seed:number, readonly practice=false) {
    let side=seed%4;
    for(let i=0;i<COUNT;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      side=(side+(seed>>>31?1:3))&3;
      const r=2.35+(seed%5)*.11;
      this.gates.push(new DropGate(i,[r,0,-r,0][side],[0,r,0,-r][side],seed));
    }
  }
  speed=0;
  get checkpoint(){return Math.min(2,Math.floor(this.cleared/4));}
  step(dt:number,dx:number,dy:number){
    if(this.depth>=END)return;
    const oldX=this.x,oldY=this.y;
    const gain=dt*11.5/Math.max(1,Math.hypot(dx,dy));
    this.x=Math.max(-5.5,Math.min(5.5,this.x+gain*dx));
    this.y=Math.max(-5.5,Math.min(5.5,this.y+gain*dy));
    if(this.pause>0){this.pause=Math.max(0,this.pause-dt);return;}
    const previous=this.depth;
    const accelerating=Math.min(dt,(TERMINAL-this.speed)/GRAVITY);
    const travel=this.speed*accelerating+.5*GRAVITY*accelerating**2+TERMINAL*(dt-accelerating);
    this.speed=Math.min(TERMINAL,this.speed+GRAVITY*dt);
    this.depth=Math.min(END,previous+travel);
    const gate=this.gates[this.cleared];
    if(!gate){
      if(this.depth===END&&Math.max(Math.abs(this.x),Math.abs(this.y))>POOL-.32)this.crash();
      return;
    }
    for(const b of gate.blocks){
      const top=b.d-b.l/2;
      if(previous>b.d+b.l/2||this.depth<top)continue;
      if(previous<=top){
        // Sample the crossing, even if the player leaves the edge by the end of the tick.
        const u=(top-previous)/(this.depth-previous);
        if(hits(b,oldX+(this.x-oldX)*u,oldY+(this.y-oldY)*u)){
          this.crash();return;
        }
      }
      if(!hits(b,this.x,this.y))continue;
      if(hits(b,oldX,oldY)){this.crash();return;}
      if(!hits(b,oldX,this.y))this.x=oldX;
      else if(!hits(b,this.x,oldY))this.y=oldY;
      else {this.x=oldX;this.y=oldY;}
    }
    if(this.depth<gate.depth)return;
    if(Math.hypot(this.x-gate.x,this.y-gate.y)<=1){
      this.centered.add(this.cleared);
      this.streak++;
      this.best=Math.max(this.best,this.streak);
    }else this.streak=0;
    this.cleared++;
  }
  private crash(){
    this.speed=0;
    this.misses++;
    this.cleared=this.practice?this.checkpoint*4:0;
    this.streak=0;
    for(const id of this.centered)if(id>=this.cleared)this.centered.delete(id);
    this.depth=this.cleared*SPACING;
    this.x=this.y=0;

    this.pause=.38;
  }
}
