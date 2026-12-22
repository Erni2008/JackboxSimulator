'use strict';
/*
 * PHONE JOIN — the website's first screen, built to the art direction mock-up: candle-lit gothic room behind,
 * the FINAL ANSWER copper logo with its red ribbon, one ornate copper-framed panel (room code in six cells, the
 * nickname with a counter) and the red copper JOIN plate hanging from the bottom of the frame.
 * The controller's own inputs are moved into this layout, so app.js keeps all the joining logic.
 */
(function(){
  const $=id=>document.getElementById(id),body=document.body,screen=$('join-screen'),form=$('join-form');if(!screen||!form)return;
  const T=(ru,en)=>typeof faT==='function'?faT(ru,en):en;
  const code=$('room-code'),nick=$('nickname'),pass=$('password'),btn=$('join-button'),err=$('join-error');
  const A='/ui/join/';body.classList.add('pj-on');
  const max=+nick.getAttribute('maxlength')||16;

  const root=document.createElement('div');root.id='pj';root.className='pj';
  root.innerHTML=`<div class="pj-bg" aria-hidden="true"><div class="pj-scene">
      <i class="pj-l moon"></i><i class="pj-l wall a"></i><i class="pj-l wall b"></i><i class="pj-l lamp"></i><i class="pj-l can a"></i><i class="pj-l can b"></i><i class="pj-l can c"></i><i class="pj-l sand"></i>
      <i class="pj-fog f1"></i><i class="pj-fog f2"></i></div><i class="pj-shade"></i></div>
    <header class="pj-brand">
      <p class="pj-kicker">${T('Игровое шоу на выживание','A survival game show')}</p>
      <img class="pj-logo" src="${A}logo.png" alt="Final Answer">
      <p class="pj-sub"><i></i><b>${T('Войди в игру','Join the game')}</b><i></i></p>
    </header>
    <div class="pj-panel">
      <img class="pj-c tl" src="${A}corner_tl.png" alt=""><img class="pj-c tr" src="${A}corner_tr.png" alt=""><img class="pj-c bl" src="${A}corner_bl.png" alt=""><img class="pj-c br" src="${A}corner_br.png" alt="">
      <img class="pj-crest" src="${A}crest.png" alt="">
      <label class="pj-label" for="room-code"><img src="${A}ticket.png" alt="">${T('Код комнаты','Room code')}</label>
      <div class="pj-code"><div class="pj-cells" aria-hidden="true">${'<span></span>'.repeat(6)}</div></div>
      <div class="pj-div" aria-hidden="true"><i></i><img src="${A}skull.png" alt=""><i></i></div>
      <label class="pj-label" for="nickname"><img src="${A}user.png" alt="">${T('Твой ник','Your nickname')}</label>
      <div class="pj-name"><span class="pj-count">0/${max}</span></div>
      <button type="button" class="pj-pass-toggle" aria-controls="pj-pass" aria-expanded="false" data-native-button>${T('Есть пароль?','Have a password?')}</button>
      <div class="pj-pass" id="pj-pass" hidden></div>
      <div class="pj-err"></div>
    </div>
    <div class="pj-go"></div>
    <a class="pj-croc" href="/crocodile/">${T('Крокодил · играть без комнаты','Crocodile · play locally (RU)')}</a>`;
  screen.prepend(root);
  root.querySelector('.pj-code').append(code);root.querySelector('.pj-name').prepend(nick);root.querySelector('.pj-pass').append(pass);
  root.querySelector('.pj-err').append(err);root.querySelector('.pj-go').append(btn);btn.setAttribute('form','join-form');
  btn.innerHTML=`<span class="pj-arrow l"></span><b>${T('Войти','Join')}</b><span class="pj-arrow r"></span>`;
  nick.placeholder=T('Как тебя называть?','What should we call you?');pass.placeholder=T('Пароль комнаты','Room password');
  code.setAttribute('aria-label',T('Код комнаты','Room code'));
  root.addEventListener('keydown',e=>{if(!e.isComposing&&e.key==='Enter'&&(e.target===code||e.target===nick||e.target===pass)){e.preventDefault();form.requestSubmit?.();}});
  const passBox=root.querySelector('.pj-pass'),toggle=root.querySelector('.pj-pass-toggle');
  pass.setAttribute('aria-label',pass.placeholder);
  for(const field of [code,nick,pass]){
    field.setAttribute('form',form.id);
    field.setAttribute('aria-describedby',err.id);
  }
  toggle.onclick=()=>{
    if(btn.disabled)return;
    passBox.hidden=!passBox.hidden;
    toggle.setAttribute('aria-expanded',String(!passBox.hidden));
    toggle.textContent=passBox.hidden?T('Есть пароль?','Have a password?'):T('Скрыть поле пароля','Hide password field');
    if(!passBox.hidden)pass.focus();
  };
  // The visual viewport shrinks independently of CSS viewport units on iOS.
  function fit(){
    if(body.dataset.view!=='join')return;
    const h=window.visualViewport?.height||innerHeight;
    root.classList.toggle('compact',h<475);
    root.style.setProperty('--join-height',h+'px');
  }
  window.visualViewport?.addEventListener('resize',fit);
  window.addEventListener('resize',fit);
  new MutationObserver(fit).observe(body,{attributes:true,attributeFilter:['data-view']});
  fit();

  // the six cells mirror the real input, which lies invisibly over them (typing, paste and autofill just work)
  const cells=[...root.querySelectorAll('.pj-cells span')],count=root.querySelector('.pj-count');let prev='';
  const valid=/^[A-HJ-NP-Z2-9]{6}$/;
  const sync=()=>{
    const v=code.value.toUpperCase(),focus=document.activeElement===code;
    const start=code.selectionStart??v.length,end=code.selectionEnd??start;
    cells.forEach((c,i)=>{
      if(v[i]!==prev[i]){
        c.textContent=v[i]||'';
        c.classList.toggle('on',!!v[i]);
        c.classList.toggle('bad',!!v[i]&&!/^[A-HJ-NP-Z2-9]$/.test(v[i]));
        c.classList.remove('pop');
        if(v[i])c.classList.add('pop');
      }
      c.classList.toggle('cur',focus&&(start===end?i===Math.min(start,5):i>=start&&i<end));
    });
    prev=v;
    const length=nick.value.length+'/'+max;
    if(count.textContent!==length)count.textContent=length;
    root.classList.toggle('complete',valid.test(v));
    root.classList.toggle('ready',valid.test(v)&&nick.value.trim().length>0);
  };
  root.addEventListener('animationend',e=>{if(e.animationName==='pj-pop')e.target.classList.remove('pop');});
  for(const event of ['input','focus','blur','keyup','change','click','select']){
    code.addEventListener(event,sync);nick.addEventListener(event,sync);
  }
  document.addEventListener('selectionchange',()=>{if(document.activeElement===code)sync();});
  code.addEventListener('input',()=>{
    if(valid.test(code.value)&&!nick.value)setTimeout(()=>{
      if(document.activeElement===code&&valid.test(code.value)&&code.selectionStart===6&&!nick.value)nick.focus();
    },120);
  });
  window.addEventListener('pageshow',sync);
  btn.setAttribute('aria-live','polite');
  sync();
  new MutationObserver(()=>{if(err.textContent){const p=root.querySelector('.pj-panel');p.classList.remove('shake');void p.offsetWidth;p.classList.add('shake');}}).observe(err,{childList:true,characterData:true,subtree:true});
})();
