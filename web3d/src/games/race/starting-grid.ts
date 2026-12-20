import * as T from 'three';

type Slot = {x:number; z:number};

// Draw once in track coordinates. Looking down the track, positive X is on the left.
export function startingGrid(slots: Slot[], player: Slot, accent: string) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=1024;
  const g=canvas.getContext('2d')!;
  g.translate(512,512);
  g.scale(102.4,102.4);
  const gold='#e8b870';
  const goldShade='#9b673b';
  function ring(radius:number,stroke:string,width:number){
    g.beginPath();g.arc(0,0,radius,0,Math.PI*2);g.strokeStyle=stroke;g.lineWidth=width;g.stroke();
  }
  function chevron(y:number,width:number,color:string){
    g.beginPath();g.moveTo(-width,y+.26);g.lineTo(0,y);g.lineTo(width,y+.26);
    g.strokeStyle=color;g.lineWidth=.066;g.stroke();
  }
  const fabric=g.createLinearGradient(-5,0,5,0);
  fabric.addColorStop(0,'#100d17');fabric.addColorStop(.5,accent);fabric.addColorStop(1,'#100d17');
  g.fillStyle=fabric;g.fillRect(-5,-5,10,10);
  g.lineWidth=.009;
  for(let i=-500;i<500;i+=2){
    g.strokeStyle=i%4?'#ffffff0d':'#00000022';
    g.beginPath();g.moveTo(-5,i/100);g.lineTo(5,i/100);g.stroke();
  }
  for(const side of [-1,1]){
    g.save();g.scale(side,1);
    g.fillStyle=goldShade;g.fillRect(4.4,-5,.055,10);
    g.fillStyle=gold;g.fillRect(4.86,-5,.035,10);
    for(let i=0;i<15;i++){
      g.save();g.translate(4.65,-4.65+i*.66);g.rotate(Math.PI/4);
      g.fillRect(-.078,-.078,.156,.156);g.restore();
    }
    g.restore();
  }
  for(const slot of slots){
    const mine=slot===player;
    g.save();g.translate(-slot.x,-slot.z);
    g.fillStyle=mine?'#892932':'#181420';g.beginPath();g.arc(0,0,.92,0,Math.PI*2);g.fill();
    ring(.92,mine?'#ffe4a0':goldShade,mine ? .059 : .026);
    ring(.79,mine?gold:'#694b3b',.018);
    for(let i=0;i<16;i++){
      g.rotate(Math.PI/8);
      g.fillStyle=i%4===0?gold:goldShade;
      g.fillRect(-.012,.81,.024,i%4===0?.092:.046);
    }
    g.restore();
  }
  for(let i=0;i<24;i++)for(let j=0;j<2;j++){
    g.fillStyle=(i+j)%2?'#f7dab0':'#130f16';
    g.fillRect(-4.32+i*.36,-.36+j*.36,.36,.36);
  }
  g.fillStyle='#ffdea2';
  g.font='bold .77px Georgia, serif';g.textAlign='center';g.textBaseline='middle';
  g.fillText('FINAL ANSWER',0,-1.34,6.6);
  for(const x of [-2.4,0,2.4]){
    g.save();g.translate(x,0);
    for(let i=0;i<3;i++)chevron(-2.7-i*.55,.57,i===2?gold:goldShade);
    g.restore();
  }
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  const mat=new T.MeshStandardMaterial({map,roughness:.93,emissiveMap:map,emissive:0x746963,emissiveIntensity:.75});
  const grid=new T.Mesh(new T.PlaneGeometry(10,10).rotateX(-Math.PI/2).rotateY(Math.PI),mat);
  grid.position.y=.016;grid.receiveShadow=true;
  return grid;
}
