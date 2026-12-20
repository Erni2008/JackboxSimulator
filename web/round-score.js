'use strict';
/**
 * ROUND RESULTS on the player's phone: after every mode the server publishes modeSummary (points each player earned
 * in it, running totals). This shows the player's own line: place, "+points" counting up, total. Once per summary.
 */
(function(){
  const NAMES={race:['ПРОКЛЯТЫЙ ЗАБЕГ','CURSED RUN'],cage:['АДСКАЯ КЛЕТКА','HELL CAGE'],boxes:['ПРОКЛЯТЫЕ КОРОБКИ','CURSED BOXES'],
    cards:['ПРОКЛЯТЫЕ КАРТЫ','CURSED CARDS'],'final-second':['ПОСЛЕДНЯЯ СЕКУНДА','FINAL SECOND'],'rare-minds':['RARE MINDS','RARE MINDS'],impostor:['САМОЗВАНЕЦ','THE IMPOSTOR'],
    questions:['ВОПРОСЫ','QUESTIONS'],breach:['SYSTEM BREACH','SYSTEM BREACH'],forgotten:['ЗАБЫТАЯ КОМНАТА','THE FORGOTTEN ROOM']};
  const KEY='fa.roundScore.seen';
  const seen=()=>{try{return JSON.parse(sessionStorage.getItem(KEY)||'[]');}catch{return [];}};
  const mark=id=>{try{sessionStorage.setItem(KEY,JSON.stringify(seen().concat(id).slice(-20)));}catch{}};
  const shownNow=new Set();
  const fmt=n=>Math.max(0,Math.round(n)).toLocaleString('en-US').replace(/,/g,'\u202f');
  let dismiss=null;
  function show(sum,selfId){
    const rows=sum.rows||[];const i=rows.findIndex(r=>r.playerId===selfId);if(i<0)return;const me=rows[i];
    let place=1;for(const r of rows)if(r.earned>me.earned)place++;
    window.FA_MODE_RULES?.dismiss();
    dismiss?.();
    const overall=1+rows.filter(r=>r.total>me.total).length;
    const calm=matchMedia('(prefers-reduced-motion: reduce)').matches||
      document.body.dataset.reducedMotion==='true'||document.body.dataset.effects==='false';
    const n=NAMES[sum.mode],earned=Math.max(0,me.earned|0),before=Math.max(0,me.total-earned);
    const tier=earned<=0?'zero':place===1?'gold':place===2?'silver':place===3?'bronze':'plain';
    const o=document.createElement('div');o.className='round-score tier-'+tier;o.setAttribute('role','status');o.classList.toggle('rs-calm',calm);
    o.innerHTML=`<div class="rs-rays"></div><div class="rs-card"><img class="cu-c tl" src="/ui/join/corner_tl.png" alt=""><img class="cu-c tr" src="/ui/join/corner_tr.png" alt=""><img class="cu-c bl" src="/ui/join/corner_bl.png" alt=""><img class="cu-c br" src="/ui/join/corner_br.png" alt=""><img class="cu-crest" src="/ui/join/crest.png" alt="">
      <p class="rs-eyebrow">${faT('ИТОГИ РАУНДА','ROUND RESULTS')}</p>${n?`<p class="rs-mode">${faT(n[0],n[1])}</p>`:''}
      <div class="rs-identity">
        <div class="rs-portrait" hidden></div>
        <div class="rs-medal"><b>${place}</b><small>${faT('МЕСТО','PLACE')}</small></div>
      </div>
      <p class="rs-player"></p>
      ${place===1&&earned>0?`<p class="rs-winner">${faT('ПОБЕДИТЕЛЬ РАУНДА','ROUND WINNER')}</p>`:''}
      <div class="rs-ledger">
      <p class="rs-amount"><span>${earned>0?'+':''}0</span><small>${faT('ОЧКОВ','POINTS')}</small></p>
      <div class="rs-transfer" aria-hidden="true"><i></i></div>
      <div class="rs-total"><small>${faT('ВСЕГО','TOTAL')}</small><b>${fmt(before)}</b></div>
      <p class="rs-overall">${faT('ОБЩЕЕ МЕСТО','OVERALL RANK')} <strong>${overall} / ${rows.length}</strong></p>
      </div><button class="rs-close" type="button" data-native-button>
        <span>${faT('Закрыть','Close')}</span>
        <svg aria-hidden="true" viewBox="0 0 32 32"><circle cx="16" cy="16" r="13"/><circle class="rs-time" cx="16" cy="16" r="13" pathLength="1"/><path d="M12 12L20 20M20 12L12 20"/></svg>
      </button></div><div class="rs-sparks"></div>`;
    o.querySelector('.rs-player').textContent=me.name||'';
    const portrait=o.querySelector('.rs-portrait');
    if(/^(dracula|ghost|plague_doctor|pumpkin|puppeteer|skeleton|voodoo|zombie)$/.test(me.characterId)){
      const face=new Image();
      face.alt='';
      face.onload=()=>{portrait.hidden=false;};
      face.src='/portraits/'+me.characterId+'.webp';
      portrait.append(face);
    }
    o.classList.toggle('rs-large',earned>99999);
    o.classList.toggle('rs-long',me.total>999999);
    const previous=document.activeElement;
    document.body.append(o);
    const button=o.querySelector('.rs-close');
    button.focus({preventScroll:true});
    const span=o.querySelector('.rs-amount span'),tot=o.querySelector('.rs-total b'),amount=o.querySelector('.rs-amount'),sparks=o.querySelector('.rs-sparks');
    const t0=performance.now();
    let frame,landed=false,lastPoints=-1,lastTotal=-1;
    const paint=(points,total)=>{
      if(points!==lastPoints){span.textContent=(earned>0?'+':'')+fmt(points);lastPoints=points;}
      if(total!==lastTotal){tot.textContent=fmt(total);lastTotal=total;}
    };
    const run=t=>{
      if(!o.isConnected)return;
      const elapsed=t-t0;
      const k=Math.min(1,Math.max(0,(elapsed-650)/1100));
      const r=Math.min(1,Math.max(0,(elapsed-2100)/700));
      paint(Math.round(earned*k*k*(3-2*k)),Math.round(before+(me.total-before)*(1-(1-r)**3)));
      if(k===1&&!landed&&earned>0){
        landed=true;
        amount.classList.add('pop');
        o.classList.add('rs-deposit');
        burst(sparks,(navigator.hardwareConcurrency||8)<=4?8:tier==='gold'?24:14);
        navigator.vibrate?.(tier==='gold'?[40,40,80]:[30]);
        try{tier==='gold'?FA_SFX.souls():FA_SFX.tap();}catch{}
      }
      if(r<1)frame=requestAnimationFrame(run);
      else{
        if(earned>0)tot.parentElement.classList.add('flash');
        o.setAttribute('aria-busy','false');
      }
    };
    if(calm)paint(earned,me.total);
    else{o.setAttribute('aria-busy','true');frame=requestAnimationFrame(run);}
    const remove=()=>{
      if(dismiss===replace)dismiss=null;
      o.remove();
    };
    const close=(instant=false)=>{
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      document.removeEventListener('keydown',escape,true);
      if(o.contains(document.activeElement)&&previous?.isConnected)previous.focus({preventScroll:true});
      if(instant||calm)remove();
      else if(!o.classList.contains('out')){
        o.classList.add('out');
        setTimeout(remove,360);
      }
    };
    const escape=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}};
    const timeout=setTimeout(()=>close(),9000);
    const replace=()=>close(true);
    dismiss=replace;
    document.addEventListener('keydown',escape,true);
    o.addEventListener('click',()=>close(),{once:true});
  }
  function burst(host,count){
    for(let k=0;k<count;k++){const p=document.createElement('i');const a=Math.random()*Math.PI*2,v=70+Math.random()*130;
      p.style.setProperty('--dx',(Math.cos(a)*v).toFixed(0)+'px');p.style.setProperty('--dy',(Math.sin(a)*v-40).toFixed(0)+'px');
      p.style.setProperty('--s',(.6+Math.random()*.9).toFixed(2));p.style.animationDelay=(Math.random()*.08).toFixed(2)+'s';host.append(p);}
    setTimeout(()=>host.replaceChildren(),1600);
  }
  window.FA_ROUND_SCORE={dismiss:()=>dismiss?.(),event(e){
    const p=e&&e.payload;const sum=p&&p.modeSummary;if(!sum||!sum.id||p.host||p.webGame)return;
    if(shownNow.has(sum.id)||seen().includes(sum.id))return;
    // a phone that joins later must not get an old round's results
    if(p.serverTime&&sum.at&&p.serverTime-sum.at>120000)return;
    shownNow.add(sum.id);mark(sum.id);show(sum,p.selfId);
  }};
})();
