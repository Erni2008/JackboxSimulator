'use strict';
/*
 * PHONE STAGE: the lobby every player sees between modes, rebuilt as a lit stage. Your own character stands full
 * body on a pedestal under a spotlight, breathes, follows the tilt of the phone (or the finger) and jumps when tapped;
 * the other guests line up below and pop in as they arrive; a live status line says what happens next.
 * Presentation only: reads the controller's `state`, never sends anything. Loaded after arena-pro.js.
 */
(function(){
  const $=id=>document.getElementById(id),body=document.body;
  const calm=matchMedia('(prefers-reduced-motion: reduce)').matches,low=(navigator.hardwareConcurrency||8)<=4;
  const FULL=id=>`/portraits/full/${id}.png`,FACE=id=>`/portraits/${id}.webp`;
  const NAMES={skeleton:['Скелет','Skeleton'],dracula:['Дракула','Dracula'],pumpkin:['Тыква','Pumpkin'],voodoo:['Вуду','Voodoo'],ghost:['Призрак','Ghost'],zombie:['Зомби','Zombie'],plague_doctor:['Чумной доктор','Plague Doctor'],puppeteer:['Кукольник','Puppeteer']};
  const T=(ru,en)=>typeof faT==='function'?faT(ru,en):en;
  const waiting=$('waiting-screen');if(!waiting)return;
  body.classList.add('ps-on');

  // ---------- lobby markup ----------
  const stage=document.createElement('div');stage.className='ps-lobby';stage.id='ps-lobby';
  stage.innerHTML=`<div class="ps-atmo" aria-hidden="true"><i class="ps-fog a"></i><i class="ps-fog b"></i><i class="ps-candle l"></i><i class="ps-candle r"></i></div><img class="ps-logo" src="/ui/join/logo.png" alt="Final Answer">
    <div class="ps-top"><span class="ps-room"><small></small><b></b></span><i class="ps-sep"></i><span class="ps-count"><b>0</b><small>/ 8</small></span>
      <button id="lobby-exit" hidden type="button" data-native-button aria-haspopup="dialog">
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 4H4v16h6M10 12h11m-5-5 5 5-5 5"/></svg>
      </button></div>
    <div class="ps-hero" role="button" tabindex="0">
      <i class="ps-moon"></i><div class="ps-dust"></div>
      <div class="ps-swing"><div class="ps-cagebox"><i class="ps-chain"></i>
        <div class="ps-layer ps-back"></div><i class="ps-floorglow"></i><img class="ps-body" alt="" draggable="false"><div class="ps-layer ps-front"></div>
        <div class="ps-plate"><b></b></div></div></div>
      <div class="ps-embers"></div><div class="ps-burst"></div>
    </div>
    <p class="ps-role"></p>
    <div class="ps-statusbox"><p class="ps-status"><i class="ps-flame"><svg viewBox="0 0 12 18" aria-hidden="true"><defs><radialGradient id="psfl" cx="50%" cy="72%" r="60%"><stop offset="0" stop-color="#fff6d0"/><stop offset=".35" stop-color="#ffd06a"/><stop offset=".7" stop-color="#ff8a2a"/><stop offset="1" stop-color="#e2450f"/></radialGradient></defs><path d="M6 .5C7.6 4 11 6.6 11 11.2A5 5 0 0 1 1 11.2C1 8.6 2.6 7.2 3.4 5.6c.3 1.6 1 2.4 1.8 2.8C4.9 5.6 5.4 3 6 .5z" fill="url(#psfl)"/></svg></i><span></span></p><p class="ps-hint"></p></div>
    <p class="ps-rostertitle" role="status"><span></span></p>
    <ul class="ps-roster"></ul>`;
  waiting.prepend(stage);
  $('lobby-exit').onclick=()=>$('leave').click();
  const hero=stage.querySelector('.ps-hero'),img=stage.querySelector('.ps-body'),roster=stage.querySelector('.ps-roster');
  const embers=stage.querySelector('.ps-embers'),burst=stage.querySelector('.ps-burst');
  if(!calm)for(let i=0;i<(low?8:16);i++){const e=document.createElement('i');e.style.left=(8+Math.random()*84)+'%';e.style.animationDuration=(4+Math.random()*5)+'s';e.style.animationDelay=(-Math.random()*8)+'s';e.style.setProperty('--dx',(Math.random()*40-20).toFixed(0)+'px');embers.append(e);}

  // ---------- the 3D cage: 12 rendered yaw frames (the lobby's own Cage3D), turned in step with the swing ----------
  const layers=[...stage.querySelectorAll('.ps-layer')],FR=12;let lastFrame=-1;
  const dust=stage.querySelector('.ps-dust');
  if(!calm)for(let i=0;i<(low?10:22);i++){const d=document.createElement('i');d.style.left=(20+Math.random()*60)+'%';d.style.top=(Math.random()*90)+'%';
    d.style.animationDuration=(7+Math.random()*9)+'s';d.style.animationDelay=(-Math.random()*12)+'s';d.style.setProperty('--s',(.5+Math.random()*1.2).toFixed(2));dust.append(d);}
  function turn(t){const yaw=calm?0:Math.sin(t/1000*Math.PI*2/6)+Math.sin(t/1000*1.7)*.15+gx*.6;const f=Math.max(0,Math.min(FR-1,Math.round((yaw+1)/2*(FR-1))));
    if(f!==lastFrame){lastFrame=f;const x=(f/(FR-1)*100).toFixed(3)+'% 0';for(const l of layers)l.style.backgroundPosition=x;}}
  if(calm)turn(0);
  // ---------- tilt: device orientation, else the finger ----------
  let tx=0,ty=0,gx=0,gy=0;
  const setTarget=(x,y)=>{tx=Math.max(-1,Math.min(1,x));ty=Math.max(-1,Math.min(1,y));};
  addEventListener('deviceorientation',e=>{if(e.gamma==null)return;setTarget(e.gamma/25,(e.beta-45)/30);},{passive:true});
  hero.addEventListener('pointermove',e=>{const r=hero.getBoundingClientRect();setTarget((e.clientX-r.left)/r.width*2-1,(e.clientY-r.top)/r.height*2-1);},{passive:true});
  hero.addEventListener('pointerleave',()=>setTarget(0,0));
  // one light loop: only while the lobby is on screen and the tab is visible; it touches the DOM only when the cage's
  // yaw frame changes (no per-frame style writes)
  const quiet=()=>calm||body.dataset.reducedMotion==='true'||body.dataset.effects==='false';
  let running=false;
  const loop=()=>{if(quiet()){turn(0);running=false;return;}if(body.dataset.view!=='waiting'||document.hidden){running=false;return;}
    gx+=(tx-gx)*.08;gy+=(ty-gy)*.08;turn(performance.now());requestAnimationFrame(loop);};
  const wake=()=>{if(quiet()||running||body.dataset.view!=='waiting'||document.hidden)return;running=true;requestAnimationFrame(loop);};
  document.addEventListener('visibilitychange',wake);

  // ---------- tap: the character jumps, sparks fly ----------
  const poke=()=>{stage.classList.add('poked');hero.classList.remove('jump');void hero.offsetWidth;hero.classList.add('jump');
    try{navigator.vibrate?.(18);}catch{} try{FA_SFX.tap();}catch{}
    if(quiet())return;burst.replaceChildren();for(let k=0;k<14;k++){const s=document.createElement('i');const a=Math.random()*Math.PI*2,v=50+Math.random()*90;
      s.style.setProperty('--dx',(Math.cos(a)*v).toFixed(0)+'px');s.style.setProperty('--dy',(Math.sin(a)*v-60).toFixed(0)+'px');burst.append(s);}};
  hero.addEventListener('click',poke);hero.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();if(!e.repeat)poke();}});

  // ---------- paint from the controller state ----------
  let last='',lastChar='',lastRoom='';
  const seats=new Map();
  const hint=stage.querySelector('.ps-hint');
  hint.setAttribute('role','status');
  let hintTimer,defaultHint='';
  function inspectGuest(event){
    const guest=event.target.closest('.ps-guest:not(.empty)');
    if(!guest||stage.classList.contains('starting'))return;
    if(event.type==='keydown'){
      if(event.key!=='Enter'&&event.key!==' ')return;
      event.preventDefault();
    }
    clearTimeout(hintTimer);
    hint.textContent=guest.title;
    hintTimer=setTimeout(()=>{hint.textContent=defaultHint;},4000);
  }
  roster.addEventListener('click',inspectGuest);
  roster.addEventListener('keydown',inspectGuest);
  function paint(){
    if(typeof state==='undefined'||!state||body.dataset.view!=='waiting')return;
    const guests=(state.players||[]).filter(p=>!p.host),self=guests.find(p=>p.id===state.selfId);
    const ch=self?.characterId||'';
    if(ch&&ch!==lastChar){const first=!lastChar;lastChar=ch;img.src=FULL(ch);hero.classList.remove('arrive','drop');void hero.offsetWidth;hero.classList.add(first?'drop':'arrive');}
    const key=JSON.stringify([state.phase,state.language,state.code,state.selfId,state.maxPlayers,state.intro?1:0,state.hostConnected,guests.map(p=>[p.id,p.name,p.characterId,p.connectionStatus])]);
    if(key===last)return;last=key;
    const exit=$('lobby-exit');
    exit.hidden=state.phase!=='LOBBY'||!!state.intro;
    exit.title=T('Выйти из комнаты','Leave room');
    exit.setAttribute('aria-label',exit.title);
    stage.querySelector('.ps-room small').textContent=T('КОМНАТА','ROOM');stage.querySelector('.ps-room b').textContent=state.code||'';
    stage.querySelector('.ps-count b').textContent=guests.length;stage.querySelector('.ps-count small').textContent='/ '+(state.maxPlayers||8);
    hero.setAttribute('aria-label',T('Встряхнуть клетку','Shake the cage'));
    const nm=self?.name||'';const pb=stage.querySelector('.ps-plate b');pb.textContent=nm;pb.style.fontSize=nm.length>12?'clamp(12px,3.2vw,15px)':nm.length>8?'clamp(13px,3.8vw,17px)':'';
    stage.querySelector('.ps-role').textContent=ch&&NAMES[ch]?T(NAMES[ch][0],NAMES[ch][1]):'';
    const online=guests.filter(p=>p.connectionStatus==='ONLINE').length;
    const free=Math.max(0,(state.maxPlayers||8)-guests.length);
    const heading=T('На связи ','Online ')+online+'/'+guests.length+
      (free?T(' · Свободно ',' · Free ')+free:'');
    const title=stage.querySelector('.ps-rostertitle span');
    if(title.textContent!==heading)title.textContent=heading;
    const starting=!!state.intro||state.phase==='STARTING';
    const status=starting?T('Шоу начинается','The show is starting'):state.hostConnected===false?T('Ведущий переподключается','The host is reconnecting'):T('Ждём ведущего','Waiting for the host');
    stage.querySelector('.ps-status span').textContent=status;
    stage.classList.toggle('starting',starting);
    stage.classList.toggle('offline',state.hostConnected===false&&!starting);
    clearTimeout(hintTimer);
    hint.textContent=defaultHint=starting?T('Смотри на главный экран','Watch the main screen'):T('Нажми на клетку, чтобы встряхнуть её','Tap the cage to rattle it');

    // Keep portrait nodes and animation state when only connectivity changes.
    if(lastRoom!==state.code){seats.clear();roster.replaceChildren();lastRoom=state.code;}
    const order=[...guests].sort((a,b)=>(b.id===state.selfId)-(a.id===state.selfId));
    const present=new Set(order.map(p=>p.id));
    for(const [id,node] of seats)if(!present.has(id)){node.remove();seats.delete(id);}
    order.forEach((p,index)=>{
      let li=seats.get(p.id);
      if(!li){
        li=document.createElement('li');
        li.className='ps-guest new';
        const img=document.createElement('img');img.alt='';
        li.append(img,document.createElement('span'));
        seats.set(p.id,li);
      }
      const mine=p.id===state.selfId,away=p.connectionStatus!=='ONLINE';
      li.setAttribute('role','button');li.tabIndex=starting?-1:0;
      li.setAttribute('aria-disabled',String(starting));
      li.classList.toggle('me',mine);
      li.classList.toggle('away',away);
      const face=li.firstElementChild,label=li.lastElementChild;
      if(face.getAttribute('src')!==FACE(p.characterId))face.src=FACE(p.characterId);
      const name=mine?T('ВЫ','YOU'):p.name;
      if(label.textContent!==name)label.textContent=name;
      li.title=p.name+' · '+(away?T('Нет связи','Offline'):T('На связи','Online'));
      li.setAttribute('aria-label',li.title);
      if(roster.children[index]!==li)roster.insertBefore(li,roster.children[index]||null);
    });
    const total=order.length+Math.min(free,(4-order.length%4)%4||(order.length?0:4));
    while(roster.children.length>total)roster.lastElementChild.remove();
    for(let i=order.length;i<total;i++){
      let empty=roster.children[i];
      if(!empty){
        empty=document.createElement('li');empty.className='ps-guest empty';
        empty.append(document.createElement('i'),document.createElement('span'));
        roster.append(empty);
      }
      empty.lastElementChild.textContent=T('свободно','free');
    }
  }
  function refresh(){paint();wake();}
  waiting.addEventListener('lobbyupdate',refresh);
  refresh();
})();
