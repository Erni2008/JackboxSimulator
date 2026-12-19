'use strict';
/** Painted player machine: the readout follows the controller's accessible text. */
(()=>{
  const digits=document.getElementById('fsec-digits'),canvas=document.getElementById('fsec-segments');
  if(!digits||!canvas)return;
  const ctx=canvas.getContext('2d');if(!ctx)return;
  const masks={'0':63,'1':6,'2':91,'3':79,'4':102,'5':109,'6':125,'7':7,'8':127,'9':111,'-':64,'–':64};
  // a,b,c,d,e,f,g: beveled seven-segment bars.
  const bars=[[[12,0],[68,0],[76,7],[68,14],[12,14],[4,7]],[[70,16],[78,8],[84,16],[84,64],[77,72],[70,64]],[[70,84],[77,76],[84,84],[84,132],[78,140],[70,132]],[[12,134],[68,134],[76,141],[68,148],[12,148],[4,141]],[[0,84],[7,76],[14,84],[14,132],[6,140],[0,132]],[[0,16],[6,8],[14,16],[14,64],[7,72],[0,64]],[[12,67],[68,67],[76,74],[68,81],[12,81],[4,74]]];
  // The narrowest gap between adjacent digits is 20 logical pixels.
  // Reserve half on each side so clearing one cell never erases its neighbour.
  const glyphs=new Map();
  let density=0,previous='',previousUnit='',wasCount=false;

  function glyph(mask){
    if(glyphs.has(mask))return glyphs.get(mask);
    const tile=document.createElement('canvas');
    tile.width=104*density;tile.height=204*density;
    const pen=tile.getContext('2d');
    pen.setTransform(density,0,0,density,10*density,27*density);
    const light=pen.createLinearGradient(0,0,0,148);
    light.addColorStop(0,'#ffb37c');
    light.addColorStop(.24,'#ff5e35');
    light.addColorStop(.67,'#ff3821');
    light.addColorStop(1,'#ff6035');
    for(let bit=0;bit<7;bit++){
      const on=!!(mask&(1<<bit));
      pen.beginPath();
      bars[bit].forEach(([x,y],j)=>j?pen.lineTo(x,y):pen.moveTo(x,y));
      pen.closePath();
      pen.fillStyle=on?light:'#1a0d0b';
      pen.shadowColor='#ff2e0c';
      pen.shadowBlur=on?8*density:0;
      pen.fill();
      pen.shadowBlur=0;
      pen.strokeStyle=on?'#ffd3a68c':'#693d302b';
      pen.lineWidth=.9;
      pen.stroke();
      if(on){
        // A thin filament inside the coloured lens keeps small digits crisp.
        const [x,y]=bars[bit][0], [u,v]=bars[bit][3];
        const cx=(x+u)/2,cy=(y+v)/2;
        pen.fillStyle='#ffddb34d';
        if(bit===0||bit===3||bit===6)pen.fillRect(cx-28,cy-1.5,56,3);
        else pen.fillRect(cx-1.5,cy-24,3,48);
      }
    }
    glyphs.set(mask,tile);
    return tile;
  }

  function draw(){
    const count=digits.dataset.kind==='count';
    const value=digits.textContent.replace(/[,.]/g,'');
    const unit=faT('с','s');
    const full=!previous||count!==wasCount||unit!==previousUnit;
    if(full)ctx.clearRect(0,0,744,204);
    for(let i=0;i<(count?1:4);i++){
      if(!full&&previous[i]===value[i])continue;
      const x=count?320:141+i*104+(i>1?22:0);
      if(!full)ctx.clearRect(x,0,104,204);
      ctx.drawImage(glyph(masks[value[i]]||0),x,0,104,204);
    }
    if(full&&!count){
      ctx.fillStyle='#ff5533';
      ctx.beginPath();ctx.arc(359,170,6,0,Math.PI*2);ctx.fill();
      ctx.font='27px Georgia';ctx.fillStyle='#db5b41';ctx.fillText(unit,617,160);
    }
    previous=value;wasCount=count;previousUnit=unit;
  }

  function resize(){
    const pixels=canvas.clientWidth*(window.devicePixelRatio||1);
    const next=Math.max(1,Math.min(3,Math.ceil(pixels/744)));
    if(next===density)return;
    density=next;
    canvas.width=744*density;canvas.height=204*density;
    ctx.setTransform(density,0,0,density,0,0);
    glyphs.clear();previous='';draw();
  }
  resize();
  if(window.ResizeObserver)new ResizeObserver(resize).observe(canvas);
  else window.addEventListener('resize',resize);
  canvas.parentElement.classList.add('has-segments');
  new MutationObserver(draw).observe(digits,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['data-kind']});draw();
})();
