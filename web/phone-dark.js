'use strict';
/*
 * PHONE WATCH: the moment the answer clock runs out the phone hands the show back to the shared screen, party-game
 * style: your character in full on a copper pedestal (bobbing, jumps when tapped), a big WATCH THE SCREEN with a
 * bouncing screen icon, the answer you locked in, copper rays turning behind. Nothing says right or wrong: the
 * reveal belongs to the shared screen. Presentation only: reads the controller's `state`.
 */
(function(){
  const T=(ru,en)=>typeof faT==='function'?faT(ru,en):en;
  const NAMES={skeleton:['Скелет','Skeleton'],dracula:['Дракула','Dracula'],pumpkin:['Тыква','Pumpkin'],voodoo:['Вуду','Voodoo'],ghost:['Призрак','Ghost'],zombie:['Зомби','Zombie'],plague_doctor:['Чумной доктор','Plague Doctor'],puppeteer:['Кукольник','Puppeteer']};
  const d=document.createElement('div');d.id='pd';d.className='pd';d.setAttribute('aria-live','polite');d.hidden=true;
  d.innerHTML=`<div class="pd-back" aria-hidden="true"><i class="pd-rays"></i><i class="pd-vig"></i></div>
    <div class="pd-head"><span class="pd-tv"><i></i></span><b class="pd-title"></b><small class="pd-round"></small></div>
    <div class="pd-hero" role="button" tabindex="0"><i class="pd-spot"></i><img class="pd-body" alt="" draggable="false"><i class="pd-ped"></i></div>
    <div class="pd-plate"><small></small><b></b></div>
    <div class="pd-ans"><small></small><b></b></div>
    <p class="pd-wait"><span></span><i></i><i></i><i></i></p>`;
  document.body.append(d);
  const hero=d.querySelector('.pd-hero'),img=d.querySelector('.pd-body');
  const poke=()=>{hero.classList.remove('jump');void hero.offsetWidth;hero.classList.add('jump');try{navigator.vibrate?.(15);}catch{}try{FA_SFX.tap();}catch{}};
  hero.addEventListener('click',poke);hero.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();if(!e.repeat)poke();}});
  let active='',last='';
  function hide(){
    if(!active)return;
    d.hidden=true;
    d.classList.remove('run');
    document.body.classList.remove('pd-on');
    active=last='';
  }
  function sync(s,view){
    if(!s?.question||!['question','result','ghost'].includes(view)||
      !['REVEALING','RESULTS'].includes(s.phase)){hide();return;}
    const me=s.players.find(p=>p.id===s.selfId);
    const ch=me?.characterId||'skeleton';
    const result=s.results?.find(r=>r.playerId===s.selfId);
    // A reconnect can land directly in REVEALING with no earlier receipt in the DOM.
    const index=result?result.selectedAnswer:(s.hasSubmittedAnswer?s.currentAnswer:-1);
    const answer=Number.isInteger(index)?s.question.answers?.[index]:undefined;
    const known=typeof answer==='string';
    const key=JSON.stringify([s.roomId,s.gameId,s.questionNumber,s.question.id,s.selfId]);
    const ghost=me?.lifeState==='GHOST'||me?.isGhost===true||me?.isAlive===false;
    const signature=JSON.stringify([key,s.language,s.questionCount,ch,me?.name,ghost,index,answer]);
    if(last===signature)return;
    last=signature;
    const src='/portraits/full/'+ch+'.png';
    if(img.getAttribute('src')!==src){
      img.onerror=()=>{img.onerror=null;img.src='/ui/join/skull.png';};
      img.src=src;
    }
    hero.setAttribute('aria-label',T('Прыжок персонажа','Make your character jump'));
    d.classList.toggle('ghost',ghost);
    d.classList.toggle('none',!known);
    d.querySelector('.pd-round').textContent=T('Вопрос ','Question ')+s.questionNumber+' / '+s.questionCount;
    d.querySelector('.pd-title').textContent=T('Смотри на экран!','Watch the screen!');
    d.querySelector('.pd-plate small').textContent=NAMES[ch]?T(...NAMES[ch]):'';
    d.querySelector('.pd-plate b').textContent=me?.name||'';
    d.querySelector('.pd-ans small').textContent=known?T('Твой ответ','Your answer'):T('Ответа нет','No answer');
    d.querySelector('.pd-ans b').textContent=known?String(index+1).padStart(2,'0')+' · '+answer:'—';
    d.querySelector('.pd-wait span').textContent=T('Ведущий раскрывает ответ','The host reveals the answer');
    if(active===key)return;
    active=key;
    d.hidden=false;d.scrollTop=0;
    hero.classList.remove('jump');
    d.classList.remove('run');void d.offsetWidth;d.classList.add('run');
    document.body.classList.add('pd-on');
    try{navigator.vibrate?.([25,50,25]);}catch{}
  }
  window.FA_WATCH={sync,hide};
})();
