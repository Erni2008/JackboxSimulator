// Shaft coordinates: x right, y down on screen, depth away from the camera.
export const SPACING = 16, COUNT = 12, END = SPACING * (COUNT + 1);
export class DropCourse {
  x = 0; y = 0; depth = 0; cleared = 0; misses = 0; pause = 0;
  gates: {x:number; y:number; half:number; depth:number}[] = [];
  constructor(seed:number) {
    let angle = seed % 360 * Math.PI / 180;
    for (let i=0;i<COUNT;i++) {
      seed = (Math.imul(seed,1664525)+1013904223)>>>0;
      angle += (seed & 0x80000000 ? 1 : -1) * (1.25 + (seed >>> 8) % 110 / 100);
      const radius = 2.4 + i * .085;
      this.gates.push({x:Math.cos(angle)*radius,y:Math.sin(angle)*radius,half:2.35-i*.065,depth:(i+1)*SPACING});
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
    if(!gate||this.depth<gate.depth)return;
    if(Math.max(Math.abs(this.x-gate.x),Math.abs(this.y-gate.y))<=gate.half-.32){
      this.cleared++;
      return;
    }
    this.misses++;
    this.cleared=this.checkpoint*4;
    this.depth=this.cleared*SPACING;
    this.x=this.y=0;
    this.pause=.65;
  }
}
