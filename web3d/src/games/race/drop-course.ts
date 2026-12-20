// Shaft coordinates: x right, y down on screen, depth away from the camera.
export const SPACING = 16, COUNT = 12, END = SPACING * (COUNT + 1);
export const GRAVITY=15, TERMINAL=34, POOL=2.24;
type Point={x:number,y:number};
type Face=Point&{limit:number};
export type Block={x:number,y:number,d:number,w:number,h:number,l:number,outline?:Point[],faces?:Face[]};
export const HALF=.3, HEIGHT=1.7;
const EPS=1e-8;

// Fracture the perimeter, then take its convex hull. Keep four axial
// extrema so the broad-phase bounds remain exact for the swept body.
export function carve(b:Block,seed:number){
  const samples:Point[]=[];
  for(let i=0;i<24;i++){
    const angle=i*Math.PI/12;
    const r=i%6===0?1:.64+.43*(.5+.5*Math.sin(seed*17+i*37.47));
    samples.push({x:Math.cos(angle)*r*b.w/2,y:Math.sin(angle)*r*b.h/2});
  }
  samples.sort((a,b)=>a.x-b.x||a.y-b.y);
  function chain(list:Point[]){
    const result:Point[]=[];
    for(const p of list){
      while(result.length>1){
        const a=result[result.length-2],q=result[result.length-1];
        if((q.x-a.x)*(p.y-a.y)-(q.y-a.y)*(p.x-a.x)>EPS)break;
        result.pop();
      }
      result.push(p);
    }
    result.pop();
    return result;
  }
  const points=chain(samples).concat(chain(samples.reverse()));
  b.outline=points;
  b.faces=points.map((p,i)=>{
    const q=points[(i+1)%points.length],len=Math.hypot(q.x-p.x,q.y-p.y);
    const x=(q.y-p.y)/len,y=(p.x-q.x)/len;
    return {x,y,limit:x*p.x+y*p.y};
  });
}
export function hits(b:Block,x:number,y:number){
  const u=x-b.x,v=y-b.y;
  return Math.abs(u)<b.w/2+HALF-EPS&&Math.abs(v)<b.h/2+HALF-EPS&&
    (!b.faces||b.faces.every(f=>u*f.x+v*f.y<f.limit+HALF*(Math.abs(f.x)+Math.abs(f.y))-EPS));
}
export function inPool(x:number,y:number){
  return Math.hypot(Math.abs(x)+HALF,Math.abs(y)+HALF)<=POOL+EPS;
}

// Each section has a suggested line for precision bonuses. Any open space is legal.
export class DropGate {
  get sector(){return Math.floor(this.index/4);}
  get depth(){return (this.index+1)*SPACING;}
  readonly blocks:Block[]=[];
  constructor(readonly index:number,readonly x:number,readonly y:number,seed:number,readonly level=0){
    const sign=(x||y)<0?-1:1;
    const add=(u:number,v:number,offset:number,w:number,h:number,l:number)=>{
      const rock=x?{x:u*sign,y:v,d:this.depth-offset,w,h,l}:
        {x:v,y:u*sign,d:this.depth-offset,w:h,h:w,l};
      carve(rock,seed%997+this.blocks.length*23);
      this.blocks.push(rock);
    };
    const flip=seed&1?1:-1;
    // Vary the silhouettes and heights of the four outer islands.
    for(const a of [-1,1])for(const b of [-1,1])
      add(a*4.45,b*4.45,10+(a*flip+b)*1.4,2.6+a*.5,2.6+b*.5,1.3+(seed%3)*.65);
    const pattern=this.level===1?[0,0,1][index%3]:this.level===2?[1,2,1,0][index%4]:
      this.level===3?[2,0,2,1][index%4]:this.sector;
    if(pattern===1){
      // A broken staircase leaves several lanes around the central stack.
      for(let j=-4;j<=4;j++){
        add(-Math.abs(j)*.8,j*flip,2+Math.abs(j)*.9,1.65,1,1.5);
      }
      add(4.85,0,8,2.3,12,1);
      add(-5,0,5,2,12,1);
      return;
    }
    if(pattern===2){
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
  constructor(seed:number, readonly practice=false,readonly level=0) {
    let side=seed%4;
    for(let i=0;i<COUNT;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      if(level!==1||i%2===0)side=(side+(level===2||seed>>>31?1:3))&3;
      const r=2.35+(seed%5)*.11;
      this.gates.push(new DropGate(i,[r,0,-r,0][side],[0,r,0,-r][side],seed,level));
    }
  }
  speed=0;
  vx=0; vy=0;
  // Sweep feet against convex prisms expanded by the body. After a wall contact,
  // keep the remaining tangential displacement and search for the next face.
  private sweep(dx:number,dy:number,dz:number){
    for(let pass=0;pass<5;pass++){
      let first=1,axis=0,nx=0,ny=0;
      for(let i=Math.max(0,this.cleared-1);i<=this.cleared&&i<COUNT;i++){
        for(const b of this.gates[i].blocks){
          const top=b.d-b.l/2,bottom=b.d+b.l/2+HEIGHT;
          if(this.depth+dz<top||this.depth>=bottom)continue;
          const x=this.x-b.x,y=this.y-b.y,w=b.w/2+HALF,h=b.h/2+HALF;
          if((!dx&&Math.abs(x)>=w-EPS)||(!dy&&Math.abs(y)>=h-EPS))continue;
          const tx=dx?(-Math.sign(dx)*w-x)/dx:-Infinity;
          const ty=dy?(-Math.sign(dy)*h-y)/dy:-Infinity;
          const tz=(top-this.depth)/dz;
          let enter=Math.max(tx,ty,tz);
          if(enter>first)continue;
          let exit=Math.min(dx?(Math.sign(dx)*w-x)/dx:Infinity,
            dy?(Math.sign(dy)*h-y)/dy:Infinity,(bottom-this.depth)/dz);
          let normalX=0,normalY=0;
          if(b.faces)for(const f of b.faces){
            const distance=f.limit+HALF*(Math.abs(f.x)+Math.abs(f.y))-x*f.x-y*f.y;
            const rate=dx*f.x+dy*f.y;
            if(Math.abs(rate)<EPS){
              if(distance<=EPS){exit=-Infinity;break;}
            }else if(rate>0)exit=Math.min(exit,distance/rate);
            else if(distance/rate>enter){
              enter=distance/rate;normalX=f.x;normalY=f.y;
            }
          }
          if(enter>first)continue;
          if(exit<=Math.max(0,enter)+EPS)continue;
          const face=enter < -EPS||tz===enter?3:normalX||normalY?4:tx>=ty?1:2;
          if(enter<first||face===3||!axis){first=Math.max(0,enter);axis=face;nx=normalX;ny=normalY;}
        }
      }
      this.x+=dx*first;this.y+=dy*first;this.depth+=dz*first;
      if(axis===3){this.crash();return false;}
      if(!axis||first===1)return true;
      dx*=1-first;dy*=1-first;dz*=1-first;
      if(axis===1){dx=0;this.vx=0;}
      else if(axis===2){dy=0;this.vy=0;}
      else {
        const inward=dx*nx+dy*ny,speed=this.vx*nx+this.vy*ny;
        dx-=nx*inward;dy-=ny*inward;
        this.vx-=nx*speed;this.vy-=ny*speed;
      }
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
