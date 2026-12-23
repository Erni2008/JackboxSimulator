const $=id=>document.getElementById(id);
const positions=[[86,327],[100,421],[169,482],[256,506],[344,506],[431,482],[500,421],[514,327]];
const teeth=positions.map(([x,y],i)=>{
  const tooth=document.createElement('button');
  tooth.setAttribute('aria-label','Зуб '+(i+1));
  tooth.style.left=x/6+'%';
  tooth.style.top=y/6.1+'%';
  tooth.onclick=event=>{
    if(!event.detail||!$('game').classList.contains('real'))return press(i);
    // A touch in overlapping hit areas belongs to the nearest visible tooth.
    const distance=button=>{
      const r=button.getBoundingClientRect();
      return Math.hypot(event.clientX-r.left-r.width/2,event.clientY-r.top-r.height/2);
    };
    let best=i;
    teeth.forEach((candidate,j)=>{if(!candidate.disabled&&distance(candidate)<distance(teeth[best]))best=j});
    press(best);
  };
  $('teeth').append(tooth);
  if(i) $('meter').append(document.createElement('i'));
  return tooth;
});
const keys=teeth.map((tooth,i)=>{
  const key=document.createElement('button');
  key.textContent=tooth.dataset.number=String(i+1);
  key.setAttribute('aria-label','Нажать зуб '+(i+1));
  key.onclick=()=>press(i);
  for(const control of [key,tooth]){
    const highlight=()=>tooth.classList.toggle('aim',!tooth.disabled&&!$('teeth').inert);
    const clear=()=>tooth.classList.remove('aim');
    control.onpointerenter=control.onfocus=highlight;
    control.onpointerleave=control.onpointercancel=control.onblur=clear;
  }
  $('keys').append(key);
  return key;
});
document.addEventListener('keydown',event=>{
  if(event.repeat||event.ctrlKey||event.metaKey||event.altKey||document.querySelector('dialog[open]')||
    event.target.closest('input,textarea,[contenteditable]')||!/^[1-8]$/.test(event.key))return;
  press(Number(event.key)-1);
});
const characters=['skeleton','dracula','pumpkin','ghost','plague_doctor','voodoo','puppeteer','zombie'];
const portrait=seat=>'/portraits/'+seat.characterId+'.webp';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let model,api,connection,state,network=false,busy=false,match='',lastMove=0,offset=0;
let pending=-1;
let players=1,round=1,seats=[],alive=[],turn=0,used=[],trap,record=0;
try{record=Number(localStorage.getItem('fa-croc-best'))||0}catch{}
function lock(value){
  if(value&&!$('teeth').inert)teeth.forEach(t=>t.classList.remove('aim'));
  $('keys').inert=$('teeth').inert=value;
  $('reset').disabled=$('options').disabled=$('host').disabled=value&&!network;
}
function board(pressed,n){
  $('round').textContent=n;
  $('left').textContent='Безопасно · '+pressed.length+'/7';
  [...$('meter').children].forEach((el,i)=>el.classList.toggle('done',i<pressed.length));
  teeth.forEach((tooth,i)=>keys[i].disabled=tooth.disabled=pressed.includes(i));
}
function showOrder(active){
  const list=network?state.croc.seats:seats;
  const order=$('order');
  order.hidden=list.length<2;
  if(order.hidden)return;
  const survivors=network?state.croc.alive:alive.map(p=>p.id);
  if(order.childElementCount!==list.length||list.some((p,i)=>order.children[i].dataset.seat!==String(p.id))){
    order.replaceChildren(...list.map(p=>{
      const slot=document.createElement('li'),icon=new Image(),name=document.createElement('span');
      slot.dataset.seat=p.id;icon.src=portrait(p);icon.alt='';name.textContent=p.name;
      slot.append(icon,name);return slot;
    }));
  }
  list.forEach((p,i)=>{
    const slot=order.children[i],out=p.id!==active&&!survivors.includes(p.id);
    slot.classList.toggle('out',out);
    slot.classList.toggle('now',p.id===active);
    slot.setAttribute('aria-label',p.name+(out?' выбыл':p.id===active?' ходит':''));
  });
}
function showSeat(seat,label){
  showOrder(seat.id);
  const icon=new Image(),name=document.createElement('span');
  icon.src=portrait(seat);icon.alt='';
  name.textContent=label;
  $('turn').replaceChildren(icon,name);
  model?.prepare(seat.characterId);
}
function idle(){
  $('game').classList.remove('reach','bite','danger');
  $('burst').textContent='';
  keys.forEach(key=>key.classList.remove('chosen'));
  $('fallen').hidden=true;
}
let trip=0;
function approach(list,living,seat,reset=false,instant=false){
  const revision=++trip;
  const duration=model?.arrange(list.map(p=>p.characterId),living.map(p=>p.characterId),seat.characterId,reset,instant)||0;
  $('game').classList.toggle('moving',duration>0);
  if(!duration)return;
  $('keys').inert=$('teeth').inert=true;
  const guide=$('guide').textContent;
  $('guide').textContent='Крокодил едет к игроку · '+seat.name;
  setTimeout(()=>{
    if(revision!==trip)return;
    $('game').classList.remove('moving');
    $('guide').textContent=guide;
    if(network)clock();else if(!busy)lock(false);
  },duration+34);
}
function localTurn(reset=false){
  idle();board(used,round);
  $('record').textContent=players===1?'РЕКОРД '+record:'В ИГРЕ '+alive.length;
  $('guide').textContent=players===1?'Выбери семь безопасных нижних зубов. Один из восьми захлопнет пасть.':'Нажимайте нижние зубы по очереди. Укус — выбывание.';
  showSeat(alive[turn],players===1?'Выбери зуб':alive[turn].name);
  busy=false;lock(false);
  approach(seats,alive,alive[turn],reset);
}
function newRound(reset=false){
  used=[];trap=Math.floor(Math.random()*8);
  localTurn(reset);
}
function local(n){
  players=n;round=1;turn=0;
  seats=Array.from({length:n},(_,i)=>({id:i,name:'Игрок '+(i+1),characterId:characters[i]}));
  alive=seats.slice();
  $('options').textContent='Игроки · '+n+' ▾';
  newRound(true);
}
async function animate(actor,i,bite,before,n,automatic=false){
  trip++;$('game').classList.remove('moving');
  busy=true;lock(true);idle();board(before,n);
  showSeat(actor,actor.name);
  $('game').classList.add('reach');
  keys[i].classList.add('chosen');
  $('guide').textContent=(automatic?'Время вышло. Автоход · ':'')+actor.name+' нажимает зуб № '+(i+1);
  $('hand').style.left=teeth[i].style.left;$('hand').style.top=teeth[i].style.top;
  if(!model?.loaded(actor.characterId))await Promise.race([model?.prepare(actor.characterId),wait(450)]);
  model?.reach(i,actor.characterId);
  await wait(495);
  if(bite)$('game').classList.add('danger');
  keys[i].disabled=teeth[i].disabled=true;
  if(!bite){
    board([...before,i],n);
    await wait(625);
    return;
  }
  await wait(130);
  $('game').classList.add('bite');
  $('burst').textContent='УКУС';
  $('guide').textContent='Зуб № '+(i+1)+' оказался ловушкой';
  await wait(575);
  const fallen=$('fallen'),img=fallen.querySelector('img');
  img.src=portrait(actor);
  img.hidden=$('game').classList.contains('real')&&!!model?.showingActor();
  fallen.querySelector('span').textContent=actor.name+' · ВЫБЫВАЕТ';
  fallen.hidden=false;
  const slot=[...$('order').children].find(item=>item.dataset.seat===String(actor.id));
  if(slot){slot.classList.remove('now');slot.classList.add('out');slot.setAttribute('aria-label',actor.name+' выбыл')}
  await wait(1450);
  fallen.hidden=true;
}
function result(title,detail,lost){
  $('result').classList.toggle('lost',lost);
  $('outcome').textContent='РАУНД '+$('round').textContent;
  $('title').textContent=title;
  $('detail').textContent=detail;
  $('turn').textContent='Матч завершён';
  if(!$('result').open)$('result').showModal();
}
async function press(i){
  if(busy||$('game').classList.contains('moving')||teeth[i].disabled||$('teeth').inert)return;
  if(network){
    const game=state.croc;
    if(!game||state.selfId!==game.turn)return;
    lock(true);
    pending=game.seq;
    if(!connection.send('CROC_PRESS',{sessionId:state.webGameId,seq:String(game.seq),tooth:String(i)}))pending=-1;
    return;
  }
  const actor=alive[turn],bite=i===trap;
  await animate(actor,i,bite,used,round);
  if(!bite){
    used.push(i);
    if(players===1&&used.length>record){
      record=used.length;
      try{localStorage.setItem('fa-croc-best',String(record))}catch{}
    }
    if(players===1&&used.length===7)return result('Идеальная серия','Все семь безопасных зубов найдены. Ловушка — № '+(trap+1)+'.',false);
    turn=(turn+1)%alive.length;
    localTurn();return;
  }
  if(players===1)return result('Укус','Безопасных нажатий — '+used.length+'. Опасный зуб — № '+(trap+1)+' слева.',true);
  alive.splice(turn,1);turn%=alive.length;
  if(alive.length===1)return result('Победитель · '+alive[0].name,actor.name+' выбывает. Зуб № '+(i+1)+' закрыл пасть.',true);
  round++;newRound();
}
$('result').oncancel=e=>e.preventDefault();
$('again').onclick=()=>{
  $('result').close();
  if(network){connection.send('CLOSE_WEB_GAME',{});return}
  local(players);
};
$('change').onclick=$('options').onclick=()=>$('settings').showModal();
for(let n=1;n<=6;n++){
  const button=document.createElement('button');
  button.textContent=n;button.value=n;$('choices').append(button);
}
$('settings').onclose=()=>{
  const count=Number($('settings').returnValue);
  $('settings').returnValue='';
  if(count>=1&&count<=6){$('result').close();local(count)}
};
$('reset').onclick=()=>local(players);
$('game').onpointermove=e=>{
  if($('game').classList.contains('real'))return;
  const box=$('game').getBoundingClientRect();
  $('game').style.setProperty('--x',((e.clientX-box.left)/box.width-.5)*24+'px');
  $('game').style.setProperty('--y',((e.clientY-box.top)/box.height-.5)*15+'px');
};

// Network clients only request a tooth. The server owns the trap, turn and elimination order.
const params=new URLSearchParams(location.search);
const screenPage=params.has('screen');
const hostPage=params.has('host')||screenPage;
const hostKey='croc-host';
function back(){
  connection?.dispose();
  if(hostPage)sessionStorage.removeItem(hostKey);
  location.replace(hostPage?'./':'/');
}
function lobby(s){
  $('result').close();idle();match='';lastMove=0;
  if(!hostPage)return back();
  $('code').textContent=s.code;
  $('play').textContent='Начать матч';
  const online=s.players.filter(p=>p.connectionStatus==='ONLINE');
  $('roster').replaceChildren(...online.map(p=>{
    const item=document.createElement('span');item.textContent=p.name;return item;
  }));
  $('play').disabled=online.length<2;
  if(!$('lobby').open)$('lobby').showModal();
}
function clock(){
  const g=state?.croc;
  if(!g||busy||g.alive.length<2||!connection?.ready)return;
  const now=Date.now()+offset;
  $('record').textContent=now<g.ready?'ПЕРЕХОД':'ХОД '+Math.max(0,Math.ceil((g.deadline-now)/1000))+' с';
  lock($('game').classList.contains('moving')||pending===g.seq||g.turn!==state.selfId||now<g.ready||now>=g.deadline);
}
async function sync(){
  if(busy||!state)return;
  const g=state.croc;
  if(!g)return lobby(state);
  $('lobby').close();
  const seat=id=>g.seats.find(p=>p.id===id);
  const fresh=match!==state.webGameId;
  if(fresh){
    match=state.webGameId;lastMove=0;pending=-1;
    $('reset').hidden=!hostPage;$('reset').textContent='В лобби';
    $('again').hidden=!hostPage;$('again').textContent='В лобби';
    $('change').hidden=true;
  }
  if(g.seq>lastMove){
    lastMove=g.seq;
    const m=g.move;
    if(state.serverTime-m.at<(m.bite?2650:1100)){
      if(fresh)model?.arrange(g.seats.map(p=>p.characterId),[...g.alive,m.actor].map(id=>seat(id).characterId),seat(m.actor).characterId,true,true);
      await animate(seat(m.actor),m.tooth,m.bite,m.before,m.round,m.automatic);
      busy=false;return sync();
    }
  }
  if(g.alive.length===1){
    lock(true);board(g.move.before,g.round);
    return result('Победитель · '+seat(g.turn).name,seat(g.move.actor).name+' выбывает. '+(hostPage?'Победа приносит '+g.points[g.turn]+' очков.':g.points[state.selfId]?'Ваш результат +'+g.points[state.selfId]:'Матч завершён.'),true);
  }
  if($('game').classList.contains('moving')&&!fresh)return;
  idle();board(g.used,g.round);
  showSeat(seat(g.turn),state.selfId===g.turn?'Ваш ход':seat(g.turn).name);
  $('guide').textContent='В игре '+g.alive.length+' из '+g.seats.length+' · '+(state.host?'Ход с телефона':!g.alive.includes(state.selfId)?'Вы наблюдаете':state.selfId===g.turn?'Выберите нижний зуб':'Дождитесь своего хода');
  approach(g.seats,g.alive.map(seat),seat(g.turn),fresh,Date.now()+offset>g.ready-1000);
  clock();
}
function connect(cred){
  trip++;network=true;lock(true);
  $('options').hidden=$('host').hidden=$('reset').hidden=true;
  $('reset').onclick=()=>connection.send('CLOSE_WEB_GAME',{});
  $('play').onclick=()=>connection.send('OPEN_WEB_GAME',{game:'crocodile',sessionId:state.lobbyId});
  $('cancel').onclick=async()=>{
    try{await api.formPost('/rooms/'+cred.code+'/leave',{token:cred.token})}finally{back()}
  };
  $('lobby').oncancel=e=>e.preventDefault();
  connection=new api.RoomConnection(cred);
  connection.onstate=s=>{state=s;offset=s.serverTime-Date.now();sync()};
  connection.onerror=code=>{
    pending=-1;
    if(['ROOM_NOT_FOUND','SESSION_ENDED','INVALID_TOKEN','HOST_CLOSED_ROOM'].includes(code))return back();
    $('guide').textContent=code;
    connection.send('SYNC',{});
  };
  connection.onstatus=status=>{
    if(!connection.ready){pending=-1;lock(true);$('turn').textContent=status;$('play').disabled=true}
  };
  connection.connect();setInterval(clock,200);
}
$('host').onclick=async()=>{
  $('host').disabled=true;
  try{
    const s=await api.formPost('/rooms',{name:'Крокодил',maxPlayers:'8'});
    sessionStorage.setItem(hostKey,JSON.stringify({code:s.code,token:s.hostSession||s.token}));
    location.assign('?host=1');
  }catch{
    $('guide').textContent='Для комнаты откройте игру через сервер FINAL ANSWER.';
    $('host').disabled=false;
  }
};
lock(true);
try{
  api=await import('./model.js?v=table2');
  model=api.mount($('game'),teeth);
}catch(e){console.warn('2D fallback',e)}
$('game').removeAttribute('aria-busy');
// The desktop app owns the host socket. Use its private screen endpoint instead.
function monitor(){
  const code=params.get('room');
  const key='croc-screen-'+code;
  const token=new URLSearchParams(location.hash.slice(1)).get('token')||sessionStorage.getItem(key);
  history.replaceState(null,'',location.pathname+location.search);
  if(!token)return back();
  sessionStorage.setItem(key,token);
  trip++;network=true;lock(true);
  $('options').hidden=$('host').hidden=$('reset').hidden=true;
  $('cancel').textContent='Закрыть экран';
  $('cancel').onclick=()=>{sessionStorage.removeItem(key);window.close();location.replace('./')};
  $('lobby').oncancel=e=>e.preventDefault();
  let pending='',stopped=false;
  function request(action){pending=action;$('play').disabled=true}
  connection={ready:true,send:()=>request('close')};
  $('play').onclick=()=>request('start');
  $('reset').onclick=()=>request('close');
  async function poll(){
    const action=pending;
    pending='';
    try{
      const response=await fetch('/rooms/'+encodeURIComponent(code)+'/crocodile',{
        method:'POST',headers:{'X-Host-Token':token},
        body:new URLSearchParams({action,session:action==='start'?state?.lobbyId||'':state?.webGameId||''})
      });
      if(response.status===403||response.status===404){
        stopped=true;$('lobby').close();$('turn').textContent='Комната закрыта';return;
      }
      if(!response.ok)throw new Error('Нет связи с комнатой');
      const s=await response.json();
      state=s;offset=s.serverTime-Date.now();
      if(!s.croc||s.webGameId!==match||s.croc.seq!==lastMove)sync();
    }catch(e){$('turn').textContent='Переподключение…'}
    if(!stopped)setTimeout(poll,560);
  }
  poll();setInterval(clock,200);
}
if(screenPage)monitor();
else if(hostPage||params.has('net')){
  const cred=JSON.parse(sessionStorage.getItem(hostPage?hostKey:'finalanswer-session')||'null');
  if(cred&&api)connect(cred);else back();
}else local(1);
