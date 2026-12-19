'use strict';
/**
 * THE FORGOTTEN ROOM phone controller.
 *
 * The server owns phases, timers, the room and the answer key. While players memorise, the phone only points at the
 * shared screen. When answers open it shows the changed room (the same art as the host) as a wide, swipeable stage.
 * A tap drops a mark on the place meant — the object under the finger, else the nearest place within a generous reach,
 * including the empty spot where something vanished. Tapping a mark again removes it; at most five marks at once.
 * A changed place scores a point, any other place nothing (decided on the server). Nothing about right or wrong here.
 */
function createForgottenRoomController({getState,isAuthenticated,send,makeId,now,explain}){
  const el=id=>document.getElementById(id);
  const mini=()=>getState()?.forgottenRoom;
  const selfId=()=>getState()?.selfId;
  const T={get DISAPPEARED(){return faT('Исчез', 'Gone')},get MOVED(){return faT('Переместился', 'Moved')},get ROTATED(){return faT('Повернулся / упал', 'Turned / fell')},get CHANGED(){return faT('Изменился', 'Changed')},get APPEARED(){return faT('Появился', 'Appeared')},get TOGGLED(){return faT('Зажёгся / погас', 'Lit / went out')}};
  const HINT={get DISAPPEARED(){return faT('Здесь что-то стояло', 'Something stood here')},get MOVED(){return faT('Переехал сюда или отсюда', 'Moved here or away')},get ROTATED(){return faT('Отвернулся или упал на бок', 'Turned away or fell on its side')},get CHANGED(){return faT('Выглядит иначе', 'Looks different')},get APPEARED(){return faT('Раньше его не было', 'It wasn\'t here before')},get TOGGLED(){return faT('Свет включился или выключился', 'The light turned on or off')}};
  const W=1920,H=1080;
  // hit zones, in room units (1920-wide): objects get a padded box; otherwise the nearest place within reach wins
  const OBJECT_PAD=.22,PLACE_REACH=150;

  let session='',answers=[],selected=null,sending=null,error='',stageKey='',raf=0,lastSecond=-1;
  const ratio=new Map();
  const view=el('room-view'),track=el('room-track');
  let centre=.45;
  function showPosition(){
    const width=view.scrollWidth;
    if(!width)return;
    const visible=view.clientWidth/width;
    track.hidden=visible>=1;
    if(track.hidden)return;
    const offset=Math.max(0,Math.min(1-visible,view.scrollLeft/width));
    centre=offset+visible/2;
    track.firstElementChild.style.transform='translateX('+(100*offset)+'%) scaleX('+visible+')';
  }
  function frameRoom(){
    if(!view.clientWidth)return;
    view.scrollLeft=centre*view.scrollWidth-view.clientWidth/2;
    showPosition();
  }
  view.addEventListener('scroll',showPosition,{passive:true});
  if(window.ResizeObserver)new ResizeObserver(frameRoom).observe(view);
  else window.addEventListener('resize',frameRoom);

  function reset(){document.body.classList.remove('fr-full');session='';answers=[];selected=null;sending=null;error='';stageKey='';cancelAnimationFrame(raf);raf=0;}
  function suspend(){cancelAnimationFrame(raf);raf=0;}

  // ---------- geometry shared with the host renderer ----------
  function height(size,surface,y){
    const base={TALL:540,LARGE:150,SMALL:72}[size]??108;
    const cap={SHELF:86,DESK:128,WINDOWSILL:112,WALL:118,SEAT:116,TABLE:172,FLOOR:size==='TALL'?580:205,HANG:230}[surface]??150;
    return Math.min(base*(.78+.42*y),cap);
  }
  let roomBase='';
  function art(o){return o.id==='painting'?`/forgotten-room/rooms/${roomBase}_painting_v${o.variant||0}.webp`:`/forgotten-room/objects/${o.id}.webp`;}
  function bg(m){const name=(m.background||'').split('/').pop().replace(/\.(jpg|png)$/,'');roomBase=name;return `/forgotten-room/rooms/${name}.webp`;}
  /** Box of an object in room units {x0,y0,x1,y1} (y down), matching the host's placement. */
  function box(o,place){
    const x=place.x*W,yb=place.y*H;
    if(place.surface==='FRAME')return {x0:x-142,x1:x+142,y0:yb-139,y1:yb+139};
    let h=height(o.size,place.surface,place.y),w=h*(ratio.get(art(o))||.8);const maxW=(o.size==='LARGE'||o.size==='TALL')?260:170;if(w>maxW){h*=maxW/w;w=maxW;}
    if(place.surface==='HANG')return {x0:x-w/2,x1:x+w/2,y0:yb,y1:yb+h};
    if(o.turn==='TOPPLE'&&o.rotated)return {x0:x-h/2,x1:x+h/2,y0:yb-w,y1:yb,w,h,lying:true};
    return {x0:x-w/2,x1:x+w/2,y0:yb-h,y1:yb};
  }
  /**
   * What the finger meant. A tap on an object's own picture picks it. Otherwise every place competes by distance —
   * an occupied place from its object's centre, an empty one from its dot — within a generous reach, so a tap a little
   * beside a small object, or on the spot where something vanished, still lands where the player meant.
   */
  function resolve(m,ux,uy){
    const places=new Map(m.places.map(p=>[p.id,p]));const occupied=new Map();let hit=null,hitArea=1e12;
    for(const o of m.objects||[]){const p=places.get(o.slot);if(!p)continue;const b=box(o,p);occupied.set(p.id,b);
      if(ux>=b.x0&&ux<=b.x1&&uy>=b.y0&&uy<=b.y1){const area=(b.x1-b.x0)*(b.y1-b.y0);if(area<hitArea){hitArea=area;hit=p.id;}}}
    if(hit)return hit;
    let near=null,best=1e9;
    for(const p of m.places){const b=occupied.get(p.id);let cx,cy,reach;
      if(b){cx=(b.x0+b.x1)/2;cy=(b.y0+b.y1)/2;reach=Math.max(PLACE_REACH,Math.hypot(b.x1-b.x0,b.y1-b.y0)*.5*(1+OBJECT_PAD));}
      else{cx=p.x*W;cy=p.y*H+(p.surface==='HANG'?60:-40);reach=PLACE_REACH;}
      const d=Math.hypot(cx-ux,cy-uy);if(d<=reach&&d/reach<best){best=d/reach;near=p.id;}}
    return near;
  }
  function optionsFor(m,slot){
    const o=(m.objects||[]).find(o=>o.slot===slot);
    if(!o)return ['DISAPPEARED','MOVED'];
    const out=['MOVED','APPEARED'];if(o.rotatable)out.push('ROTATED');if((o.variants||1)>1)out.push('CHANGED');if(o.light&&o.toggles)out.push('TOGGLED');return out;
  }
  const placeOf=(m,slot)=>m.places.find(p=>p.id===slot);
  const objectAt=(m,slot)=>(m.objects||[]).find(o=>o.slot===slot);
  const nameAt=(m,slot)=>objectAt(m,slot)?.name||faT('Пустое место', 'Empty spot');

  // ---------- rendering ----------
  function render(){
    const root=getState(),m=mini();if(!m)return;
    if(m.sessionId!==session){reset();session=m.sessionId;}
    const scr=el('room-screen'),me=(m.seats||[]).includes(selfId());
    scr.dataset.phase=m.phase;
    const answering=m.phase==='ANSWER_PHASE'&&me&&!m.myAnswers;
    // the room is also on the phone while it can be studied (read-only), so everyone can look closely
    const viewing=false; // studying happens on the host's shared screen only
    scr.dataset.mode=answering?'answer':viewing?'view':'watch';
    el('room-watch').hidden=answering||viewing;el('room-play').hidden=!(answering||viewing);
    if(!answering&&!viewing){document.body.classList.remove('fr-full');watch(m,me);cancelAnimationFrame(raf);raf=0;return;}
    el('room-title').textContent=m.phase==='OBSERVATION'?faT('Запоминай всё', 'Remember everything'):m.phase==='CHANGED_ROOM'?faT('Свет вернулся…', 'The light is back…'):faT('Что изменилось?', 'What changed?');
    if(!answering){selected=null;}
    document.body.classList.toggle('fr-full',answering);
    buildStage(m);paintStage(m);paintList(m);if(!raf)tick();
  }
  function watch(m,me){
    const t={INTRO:[faT('Забытая комната', 'The Forgotten Room'),faT('Смотри на общий экран', 'Look at the shared screen')],OBSERVATION:[faT('Запоминай всё', 'Remember everything'),faT('Смотри на общий экран', 'Look at the shared screen')],BLACKOUT:[faT('Тьма', 'Darkness'),'…'],
      CHANGED_ROOM:[faT('Свет вернулся', 'The light is back'),faT('Что-то изменилось', 'Something changed')],ANSWER_PHASE:me?[faT('Ответ отправлен', 'Answer sent'),faT('Смотри на общий экран', 'Look at the shared screen')]:[faT('Ты наблюдаешь', 'You\'re watching'),faT('Смотри на общий экран', 'Look at the shared screen')],
      REVEAL:[faT('Ответ отправлен', 'Answer sent'),faT('Смотри на общий экран', 'Look at the shared screen')],RESULTS:[faT('Ответ отправлен', 'Answer sent'),faT('Смотри на общий экран', 'Look at the shared screen')]}[m.phase]||[faT('Забытая комната', 'The Forgotten Room'),faT('Смотри на общий экран', 'Look at the shared screen')];
    if((m.phase==='REVEAL'||m.phase==='RESULTS')&&!m.myAnswers&&me)t[0]=faT('Время вышло', 'Time\'s up');
    el('room-watch-title').textContent=t[0];el('room-watch-note').textContent=t[1];
  }
  function buildStage(m){
    const key=m.sessionId+':'+m.background+':'+(m.objects||[]).map(o=>o.id+o.slot+o.rotated+o.variant+o.lit).join(',');if(key===stageKey)return;stageKey=key;
    const stage=el('room-stage');stage.replaceChildren();
    const back=document.createElement('img');back.className='room-bg';back.alt='';back.decoding='async';back.src=bg(m);stage.append(back);
    for(const p of m.places){const d=document.createElement('span');d.className='room-place';d.dataset.slot=p.id;
      d.style.left=(p.x*100)+'%';d.style.top=((p.y+(p.surface==='HANG'?.03:-.02))*100)+'%';stage.append(d);}
    const places=new Map(m.places.map(p=>[p.id,p]));
    for(const o of m.objects||[]){const p=places.get(o.slot);if(!p)continue;
      const i=document.createElement('img');i.className='room-obj';i.alt=o.name;i.decoding='async';i.draggable=false;i.dataset.slot=o.slot;
      if(o.light&&o.lit)i.classList.add('lit');
      i.onload=()=>{ratio.set(i.getAttribute('src'),i.naturalWidth/i.naturalHeight);place(i,o,p);};i.src=art(o);place(i,o,p);stage.append(i);}
    // start centred on the room's busiest middle
    centre=.45;requestAnimationFrame(frameRoom);
  }
  /** Same pose as the host: FLIP faces the other way, TOPPLE lies on its side (the image keeps its upright size, turned 90°). */
  function place(i,o,p){const b=box(o,p);
    if(b.lying){const cx=(b.x0+b.x1)/2,cy=(b.y0+b.y1)/2;i.style.width=(b.w/W*100)+'%';i.style.height=(b.h/H*100)+'%';
      i.style.left=((cx-b.w/2)/W*100)+'%';i.style.top=((cy-b.h/2)/H*100)+'%';i.style.transform='rotate(90deg)';return;}
    i.style.left=(b.x0/W*100)+'%';i.style.top=(b.y0/H*100)+'%';i.style.width=((b.x1-b.x0)/W*100)+'%';i.style.height=((b.y1-b.y0)/H*100)+'%';
    i.style.transform=o.turn==='FLIP'&&o.rotated?'scaleX(-1)':'';}
  function paintStage(m){
    const stage=el('room-stage');
    stage.querySelectorAll('.room-place').forEach(d=>{const s=d.dataset.slot;const n=answers.findIndex(a=>a.slot===s);
      d.dataset.n=n>=0?String(n+1):'';d.classList.toggle('chosen',n>=0);d.classList.toggle('sel',n>=0);});
    stage.querySelectorAll('.room-obj').forEach(i=>i.classList.toggle('sel',answers.some(a=>a.slot===i.dataset.slot)));
    el('room-sheet').hidden=true;
  }
  function paintList(m){
    el('room-count').textContent=`${answers.length} / ${m.guessLimit}`;el('room-count').parentElement.dataset.full=String(answers.length>=m.guessLimit);
    const list=el('room-list');list.replaceChildren();
    answers.forEach((a,i)=>{const c=document.createElement('button');c.type='button';c.className='room-chip';c.dataset.nativeButton='';c.dataset.slot=a.slot;
      const p=placeOf(m,a.slot);c.innerHTML=faT(`<b>${i+1}</b><span>${nameAt(m,a.slot)}<small>${p?.label||''}</small></span><i aria-label="Убрать">✕</i>`, `<b>${i+1}</b><span>${nameAt(m,a.slot)}<small>${p?.label||''}</small></span><i aria-label="Remove">✕</i>`);list.append(c);});
    if(!answers.length){const e=document.createElement('p');e.className='room-empty';e.textContent=faT('Нажимай на места, где что-то изменилось. До 5 меток; нажми на метку ещё раз, чтобы снять', 'Tap the spots where something changed. Up to 5 marks; tap a mark again to remove it');list.append(e);}
    const go=el('room-send');go.disabled=!!sending||!isAuthenticated();go.textContent=sending?faT('Отправляю…', 'Sending…'):answers.length?faT('Отправить метки', 'Send marks'):faT('Отправить без меток', 'Send without marks');
    el('room-error').textContent=error;el('room-error').hidden=!error;
  }
  function tick(){
    const m=mini();if(!m||!['ANSWER_PHASE','OBSERVATION','CHANGED_ROOM'].includes(m.phase)){raf=0;return;}
    const left=Math.max(0,(m.phaseEndsAt-now())/1000),total=Math.max(1,(m.phaseEndsAt-m.phaseStartedAt)/1000),sec=Math.ceil(left);
    const ring=el('room-ring'),fraction=Math.min(1,left/total).toFixed(2);
    if(ring.style.getPropertyValue('--f')!==fraction)ring.style.setProperty('--f',fraction);
    if(sec!==lastSecond){
      ring.dataset.urgent=String(sec<=5);el('room-sec').textContent=String(sec);lastSecond=sec;if(sec<=5&&sec>0)try{navigator.vibrate?.(18);}catch{}}
    raf=requestAnimationFrame(tick);
  }

  // ---------- input ----------
  let toastTimer=0;
  function toast(text){const t=el('room-toast');t.textContent=text;t.hidden=false;t.classList.remove('show');void t.offsetWidth;t.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>{t.hidden=true;},2200);}
  function goFull(){try{const d=document.documentElement;if(!document.fullscreenElement&&d.requestFullscreen)d.requestFullscreen({navigationUI:'hide'}).catch(()=>{});}catch{}}
  el('room-stage').addEventListener('click',e=>{
    goFull();const m=mini();if(!m||m.phase!=='ANSWER_PHASE'||m.myAnswers||sending)return;const r=el('room-stage').getBoundingClientRect();
    const slot=resolve(m,(e.clientX-r.left)/r.width*W,(e.clientY-r.top)/r.height*H);
    const nudge=()=>{el('room-stage').classList.remove('miss');void el('room-stage').offsetWidth;el('room-stage').classList.add('miss');try{navigator.vibrate?.([30,30,30]);}catch{}};
    if(!slot){nudge();return;}
    const i=answers.findIndex(a=>a.slot===slot);
    if(i>=0){answers.splice(i,1);try{navigator.vibrate?.(8);}catch{}}
    else if(answers.length>=m.guessLimit){nudge();toast(faT('Максимум ', 'Maximum ')+m.guessLimit+faT(' меток — нажми на свою метку, чтобы снять', ' marks — tap your mark to remove it'));return;}
    else{answers.push({slot});try{navigator.vibrate?.(14);}catch{}}
    error='';paintStage(m);paintList(m);
  });
  el('room-list').addEventListener('click',e=>{const c=e.target.closest('.room-chip');if(!c)return;const m=mini();
    if(e.target.closest('i')){answers=answers.filter(a=>a.slot!==c.dataset.slot);}else{const p=placeOf(m,c.dataset.slot);const v=el('room-view');if(p)v.scrollTo({left:v.scrollWidth*p.x-v.clientWidth/2,behavior:'smooth'});}
    paintStage(m);paintList(m);});
  el('room-send').addEventListener('click',()=>{const m=mini();if(!m||sending||!isAuthenticated())return;
    sending=makeId();send('ROOM_SUBMIT',{roomCode:getState().code,sessionId:m.sessionId,answers:answers.map(a=>({slot:a.slot}))},sending);paintList(m);try{navigator.vibrate?.([20,40,30]);}catch{}});

  function event(ev){
    if(!sending)return;
    if(ev.requestId===sending&&(ev.type==='ERROR')){error=explain(ev.payload?.code)||faT('Не получилось отправить. Ещё раз?', 'Couldn\'t send. Try again?');sending=null;const m=mini();if(m)paintList(m);}
    if(mini()?.myAnswers){sending=null;}
  }
  return {render,reset,suspend,event};
}
