'use strict';
// Local feedback only. Never infer a verdict or send game input from a visual effect.
(()=>{
  if(!Element.prototype.animate)return;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const lite=(navigator.hardwareConcurrency||8)<=4;
  const active=new Set();
  const themes={
    cards:['#ffe4a0','foil'],cursed:['#ffac59','splinter'],fsec:['#ff683c','pulse'],
    question:['#ffd786','foil'],impostor:['#edc486','ink'],final:['#dd7356','ink'],
    suspicion:['#dd7356','ink'],breach:['#67ffe3','digital'],rm:['#ffcb71','foil'],
    tod:['#fc8561','splinter'],room:['#ffd888','pulse']
  };
  const enabled=()=>!reduced.matches&&document.body.dataset.reducedMotion!=='true'
    &&document.body.dataset.effects!=='false'&&!document.hidden;
  function remove(layer){
    if(!active.delete(layer))return;
    layer.remove();
  }
  function clean(){
    for(const layer of active)if(!enabled()||layer.screen.hidden||!layer.screen.isConnected)remove(layer);
  }
  const changes=new MutationObserver(clean);
  changes.observe(document.body,{attributes:true,attributeFilter:['data-reduced-motion','data-effects','data-view']});
  document.querySelectorAll('.screen').forEach(screen=>changes.observe(screen,{attributes:true,attributeFilter:['hidden']}));
  document.addEventListener('visibilitychange',clean);
  reduced.addEventListener?.('change',clean);

  function part(parent,css,frames,duration){
    const node=document.createElement('i');
    node.style.cssText='position:absolute;display:block;pointer-events:none;'+css;
    parent.append(node);
    node.animate(frames,{duration,easing:'cubic-bezier(.16,.68,.26,1)',fill:'forwards'});
  }
  function burst(button,screen,theme){
    const rect=button.getBoundingClientRect();
    if(!rect.width||!rect.height)return;
    const [color,kind]=theme;
    if(active.size>=(lite?1:3))remove(active.values().next().value);
    const layer=document.createElement('div');
    layer.screen=screen;
    layer.setAttribute('aria-hidden','true');
    layer.className='fa-action-glint';
    const cx=rect.left+rect.width/2,cy=rect.top+rect.height/2;
    // Keep the composited layer local even on high-density desktop displays.
    const left=Math.max(0,Math.min(cx-138,rect.left));
    const top=Math.max(0,Math.min(cy-138,rect.top));
    const right=Math.min(innerWidth,Math.max(cx+138,rect.right));
    const bottom=Math.min(innerHeight,Math.max(cy+138,rect.bottom));
    if(right<=left||bottom<=top)return;
    const x=cx-left,y=cy-top;
    const radius=Math.min(62,rect.height*.62,rect.width*.48);
    layer.style.cssText='position:fixed;left:'+left+'px;top:'+top+'px;width:'+(right-left)+'px;height:'+(bottom-top)+'px;overflow:hidden;pointer-events:none;z-index:10000;contain:strict;color:'+color;
    document.body.append(layer);active.add(layer);
    const origin='left:'+x+'px;top:'+y+'px;';
    if(kind==='foil'){
      const clip=document.createElement('div');
      clip.style.cssText='position:absolute;overflow:hidden;border-radius:7px;left:'+(rect.left-left)+'px;top:'+(rect.top-top)+'px;width:'+rect.width+'px;height:'+rect.height+'px';
      layer.append(clip);
      part(clip,'inset:0;background:linear-gradient(112deg,transparent 28%,#ffe8ab26 44%,#fff5ce80 49%,transparent 59%)',
        [{transform:'translateX(-90%)',opacity:0},{opacity:1,offset:.24},{transform:'translateX(90%)',opacity:0}],440);
    }else{
      const shape=kind==='digital'?'2px':kind==='ink'?'46% 52% 47% 54%':'50%';
      const size=radius*2;
      part(layer,origin+'width:'+size+'px;height:'+size+'px;border-radius:'+shape+';border:2px solid;box-shadow:0 0 9px currentColor,inset 0 0 5px currentColor',
        [{transform:'translate(-50%,-50%) scale(.48)',opacity:.9},{transform:'translate(-50%,-50%) scale(1.65)',opacity:0}],380);
    }
    const count=lite?3:kind==='splinter'?10:6;
    for(let i=0;i<count;i++){
      const angle=(i+.35)*Math.PI*2/count;
      const length=radius*(1.22+(i%3)*.33);
      const dx=Math.cos(angle),dy=Math.sin(angle);
      const pose=(r,s)=>'translate('+dx*r+'px,'+dy*r+'px) rotate('+(kind==='digital'?0:angle)+'rad) scale('+s+')';
      part(layer,origin+'width:'+(kind==='ink'?4:kind==='splinter'?11:7)+'px;height:2px;border-radius:2px;background:currentColor;box-shadow:0 0 4px currentColor',
        [{transform:pose(radius*.72,.4),opacity:0},{opacity:.95,offset:.15},{transform:pose(length,.1),opacity:0}],320+(i%3)*60);
    }
    const fade=layer.animate([{opacity:1},{opacity:1,offset:.6},{opacity:0}],460);
    fade.onfinish=fade.oncancel=()=>remove(layer);
  }
  function react(event){
    if(!enabled()||event.button>0||(event.type==='pointerdown'&&event.isPrimary===false))return;
    const button=event.target.closest?.('button:enabled');
    const screen=button?.closest('.screen:not([hidden])');
    if(!screen||button.getAttribute('aria-disabled')==='true')return;
    const theme=themes[screen.id.replace(/-screen$/,'')];
    if(!theme)return;
    if(screen.id==='fsec-screen'&&event.type==='click')return;
    if(screen.id!=='fsec-screen'&&event.type!=='click')return;
    if(event.type==='keydown'&&(event.repeat||!['Enter',' '].includes(event.key)))return;
    burst(button,screen,theme);
  }
  for(const name of ['click','pointerdown','keydown'])document.addEventListener(name,react,{capture:true,passive:true});
})();
