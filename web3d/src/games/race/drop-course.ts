// Shaft coordinates: x right, y down on screen, depth away from the camera.
export const SPACING = 16, COUNT = 12, END = SPACING * (COUNT + 1);
export const GRAVITY=15, TERMINAL=34, POOL=1.95;
export type Block={x:number,y:number,d:number,w:number,h:number,l:number};
export const HALF=.3, HEIGHT=1.7;
const EPS=1e-8;
export function hits(b:Block,x:number,y:number){
  return Math.abs(x-b.x)<b.w/2+HALF-EPS&&Math.abs(y-b.y)<b.h/2+HALF-EPS;
}
export function inPool(x:number,y:number){
  return Math.max(Math.abs(x),Math.abs(y))<=POOL-HALF+EPS;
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
  vx=0; vy=0;
  // Sweep feet against boxes expanded by the body. After a wall contact,
  // keep the remaining tangential displacement and search for the next face.
  private sweep(dx:number,dy:number,dz:number){
    for(let pass=0;pass<3;pass++){
      let first=1,axis=0;
      for(let i=Math.max(0,this.cleared-1);i<=this.cleared&&i<COUNT;i++){
        for(const b of this.gates[i].blocks){
          const top=b.d-b.l/2,bottom=b.d+b.l/2+HEIGHT;
          if(this.depth+dz<top||this.depth>=bottom)continue;
          const x=this.x-b.x,y=this.y-b.y,w=b.w/2+HALF,h=b.h/2+HALF;
          if((!dx&&Math.abs(x)>=w-EPS)||(!dy&&Math.abs(y)>=h-EPS))continue;
          const tx=dx?(-Math.sign(dx)*w-x)/dx:-Infinity;
          const ty=dy?(-Math.sign(dy)*h-y)/dy:-Infinity;
          const tz=(top-this.depth)/dz;
          const enter=Math.max(tx,ty,tz);
          if(enter>first)continue;
          const exit=Math.min(dx?(Math.sign(dx)*w-x)/dx:Infinity,
            dy?(Math.sign(dy)*h-y)/dy:Infinity,(bottom-this.depth)/dz);
          if(exit<=Math.max(0,enter)+EPS)continue;
          const face=enter < -EPS||tz===enter?3:tx>=ty?1:2;
          if(enter<first||face===3||!axis){first=Math.max(0,enter);axis=face;}
        }
      }
      this.x+=dx*first;this.y+=dy*first;this.depth+=dz*first;
      if(axis===3){this.crash();return false;}
      if(!axis||first===1)return true;
      dx*=1-first;dy*=1-first;dz*=1-first;
      if(axis===1){dx=0;this.vx=0;}
      else {dy=0;this.vy=0;}
    }
    return true;
  }
  get checkpoint(){return Math.min(2,Math.floor(this.cleared/4));}
  step(dt:number,dx:number,dy:number){
    if(this.depth>=END)return;
    if(dt<=0)return;
    if(this.pause>0){this.pause=Math.max(0,this.pause-dt);return;}
    const gain=11.5/Math.max(1,Math.hypot(dx,dy));
    const reverse=this.vx*dx+this.vy*dy<0;
    const rate=reverse?55:dx||dy?32:25;
    const response=-Math.expm1(-rate*dt);
    const ax=gain*dx-this.vx,ay=gain*dy-this.vy;
    const mx=gain*dx*dt-ax*response/rate,my=gain*dy*dt-ay*response/rate;
    this.vx+=ax*response;this.vy+=ay*response;
    const accelerating=Math.min(dt,(TERMINAL-this.speed)/GRAVITY);
    const travel=this.speed*accelerating+.5*GRAVITY*accelerating**2+TERMINAL*(dt-accelerating);
    this.speed=Math.min(TERMINAL,this.speed+GRAVITY*dt);
    const dz=Math.min(END-this.depth,travel);
    if(!this.sweep(mx*dz/travel,my*dz/travel,dz))return;
    if(Math.abs(this.x)>5.5){this.x=Math.sign(this.x)*5.5;this.vx=0;}
    if(Math.abs(this.y)>5.5){this.y=Math.sign(this.y)*5.5;this.vy=0;}
    const gate=this.gates[this.cleared];
    if(!gate){
      if(this.depth>=END-EPS){
        this.depth=END;
        if(!inPool(this.x,this.y))this.crash();
      }
      return;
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
    this.speed=this.vx=this.vy=0;
    this.misses++;
    this.cleared=this.practice?this.checkpoint*4:0;
    this.streak=0;
    for(const id of this.centered)if(id>=this.cleared)this.centered.delete(id);
    this.depth=this.cleared*SPACING;
    this.x=this.y=0;

    this.pause=.38;
  }
}
