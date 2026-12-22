'use strict';
const $=id=>document.getElementById(id);
const screens=['join','waiting','question','result','finished','disconnected','suspicion','impostor','final','cursed','ghost','blackout','lastcommand','cards','room','fsec','breach','rm','tod'];
const messages={get ROOM_NOT_FOUND(){return faT('КОМНАТА НЕ НАЙДЕНА — проверьте шестизначный код.', 'ROOM NOT FOUND — check the six-character code.')},get ROOM_IS_FULL(){return faT('КОМНАТА ЗАПОЛНЕНА.', 'ROOM IS FULL.')},get CHARACTER_IN_USE(){return faT('Этот персонаж уже у другого игрока. Выберите другого.', 'That character belongs to another player. Choose a different character.')},get PLAYER_OFFLINE(){return faT('Один из игроков отключился. Переподключитесь перед стартом.', 'A player is disconnected. Reconnect before starting.')},get NOT_ENOUGH_PLAYERS(){return faT('Нужен хотя бы один подключённый игрок.', 'At least one connected player is required.')},get GAME_ALREADY_STARTED(){return faT('ИГРА УЖЕ ИДЁТ. Вернуться могут только её участники.', 'GAME ALREADY STARTED. Only returning guests can rejoin.')},INVALID_NICKNAME:'INVALID NICKNAME — use 1–24 characters.',get NICKNAME_IN_USE(){return faT('Это имя уже занято.', 'That nickname is already taken.')},get INVALID_PASSWORD(){return faT('НЕВЕРНЫЙ ПАРОЛЬ.', 'INVALID PASSWORD.')},get RATE_LIMITED(){return faT('Слишком много попыток. Подождите немного и попробуйте снова.', 'Too many attempts. Wait a moment and try again.')},get SESSION_ENDED(){return faT('Сессия завершена. Войдите в комнату заново.', 'Your session has ended. Join a room again.')},get HOST_DISCONNECTED(){return faT('Ведущий отключился.', 'The host disconnected.')},get HOST_CLOSED_ROOM(){return faT('Ведущий закрыл комнату.', 'The host closed this room.')},get SERVER_SHUTDOWN(){return faT('Сервер перезапускается. Войдите снова чуть позже.', 'The server is restarting. Please join again shortly.')},get ANSWER_TOO_LATE(){return faT('ВРЕМЯ ВЫШЛО — ответ пришёл после окончания отсчёта.', "TIME’S UP — your answer arrived after the deadline.")},get ANSWER_ALREADY_SUBMITTED(){return faT('ОТВЕТ ОТПРАВЛЕН — засчитывается первый ответ.', 'ANSWER SUBMITTED — your first answer is final.')},get ANSWERING_NOT_STARTED(){return faT('Дождитесь, пока ведущий зачитает вопрос.', 'Wait for the host to finish presenting the question.')},get CONNECTION_LOST(){return faT('СВЯЗЬ ПОТЕРЯНА — возвращаем вас на место…', 'CONNECTION LOST — reconnecting to your seat…')},get SESSION_REPLACED(){return faT('Эта сессия открыта в другой вкладке. Чтобы играть ещё одним гостем, войдите отдельно.', 'This session was opened in another tab. Join separately to play as another guest.')}};
const explanation=code=>messages[code]||String(code||faT('Ошибка соединения. Попробуйте ещё раз.', 'Connection error. Please try again.')).replaceAll('_',' ');
let credentials=null,ws=null,state=null,authenticated=false,generation=0,retries=0,retryTimer=null,heartbeat=null,pending=null,pendingTimer=null,currentScreen='',questionKey='',serverTime=0,receivedAt=0,stopped=false,reconnectAt=0;
const pings=new Map();
let submissionId=null,verificationId=null;
function clearSubmission(){
  clearTimeout(pendingTimer);
  pending=null;
  submissionId=verificationId=null;
}
function dropSocket(){
  const socket=ws;
  lost(generation);
  socket?.close();
}
const impostorPhoneAudio=createImpostorPhoneAudio();
const heartbeatWatch=createResponseWatchdog({onTimeout:()=>{
  if(!authenticated||stopped||document.hidden)return;
  dropSocket();
}});
function ping(){
  if(!authenticated)return;
  const requestId=id();pings.clear();pings.set(requestId,performance.now());
  send('PING',{},requestId);if(!document.hidden)heartbeatWatch.arm(requestId);
}
function signalPhase(phase,delay=0){
  const screen=$('disconnected-screen');
  screen.dataset.signal=phase;
  $('signal-title').textContent=phase==='connecting'?faT('Подключение','Connecting'):
    phase==='waiting'?faT('Связь прервалась','Signal lost'):faT('Нет соединения','No connection');
  screen.style.setProperty('--signal-delay',delay+'ms');
  updateReconnect();
}
function updateReconnect(){
  if(currentScreen!=='disconnected')return;
  const seconds=Math.max(0,Math.ceil((reconnectAt-performance.now())/1000));
  const label=seconds?faT(`Повтор через ${seconds} с`,`Retry in ${seconds}s`):'';
  const countdown=$('reconnect-countdown');
  if(countdown.textContent!==label)countdown.textContent=label;
}
const systemBreach=createSystemBreachController({getState:()=>state,isAuthenticated:()=>authenticated,send,makeId:id,now});
const lastCommand=createLastCommandController({getState:()=>state,isAuthenticated:()=>authenticated,send});
const cursed=createCursedBoxesController({getState:()=>state,isAuthenticated:()=>authenticated,send,makeId:id,explain:explanation});
const rareMinds=createRareMindsController({getState:()=>state,isAuthenticated:()=>authenticated,send,makeId:id,now:()=>now()});
const thinkOrDie=createThinkOrDieController({getState:()=>state,isAuthenticated:()=>authenticated,send,makeId:id,now:()=>now()});
const finalSecond=createFinalSecondController({getState:()=>state,isAuthenticated:()=>authenticated,send,makeId:id,now:()=>now()});
const forgotten=createForgottenRoomController({getState:()=>state,isAuthenticated:()=>authenticated,send,makeId:id,now:()=>now(),explain:explanation});
const cards=createCursedCardsController({getState:()=>state,isAuthenticated:()=>authenticated,send,makeId:id,now:()=>now(),explain:explanation});
const finalVoting=createFinalVotingController({getState:()=>state,isAuthenticated:()=>authenticated,send,now,makeId:id});
const impostor=createImpostorController({getState:()=>state,isAuthenticated:()=>authenticated,send,now,makeId:id});
const suspicion=createSuspicionController({getState:()=>state,isAuthenticated:()=>authenticated,send,now,explain:code=>explanation(code),makeId:id});
Object.defineProperties(messages,Object.getOwnPropertyDescriptors({get SUSPICION_TOO_LATE(){return faT('Время на подозрение вышло.', 'The suspicion deadline has passed.')},get SUSPICION_CLOSED(){return faT('Подозрения запечатаны.', 'Suspicions are sealed.')},get INVALID_SUSPECT(){return faT('Выберите активного участника.', 'Choose an active participant.')},get SELF_SUSPICION(){return faT('Нельзя подозревать себя.', 'You cannot suspect yourself.')},get NOT_ELIGIBLE(){return faT('В этой фазе вы не участвуете.', 'You are not eligible in this phase.')},get STALE_SUSPICION(){return faT('Раунд подозрений окончен.', 'This suspicion round has ended.')},get WRONG_ROOM(){return faT('Этот запрос относится к другой комнате.', 'This request belongs to another room.')},get INVALID_SUSPICION(){return faT('Неверный выбор. Переподключитесь и попробуйте снова.', 'Invalid selection. Please reconnect and try again.')}}));
try{credentials=JSON.parse(sessionStorage.getItem('finalanswer-session')||'null');}catch{credentials=null;}
// host plays from the streaming PC: the desktop game opens /#seat=<base64url json> with a seat it already joined
{const m=/^#seat=([A-Za-z0-9_-]+)$/.exec(location.hash);if(m){try{const seat=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1].replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))));if(seat.code&&seat.token)credentials={code:String(seat.code),token:String(seat.token),name:String(seat.name||'')};}catch{}history.replaceState(null,'',location.pathname);try{sessionStorage.setItem('finalanswer-session',JSON.stringify(credentials));}catch{}}}
function id(){return Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16)).join('');}
function show(name){
  if(!['question','result','ghost'].includes(name))window.FA_WATCH?.hide();
  if(currentScreen===name)return;
  if($('exit-dialog').open)$('exit-dialog').close();
  if(currentScreen==='question'){clearSubmission();document.body.dataset.urgent='false';}
  // Overlays are attached to the body, outside the screens that show() hides.
  window.FA_MODE_RULES?.dismiss();
  if(name!=='waiting')window.FA_ROUND_SCORE?.dismiss();
  if(currentScreen==='lastcommand')lastCommand.suspend();if(currentScreen==='impostor')impostor.hide();if(currentScreen==='cursed')cursed.suspend();if(currentScreen==='cards')cards.suspend();if(currentScreen==='room')forgotten.suspend();if(currentScreen==='fsec')finalSecond.suspend();if(currentScreen==='rm')rareMinds.suspend();if(currentScreen==='tod')thinkOrDie.suspend();currentScreen=name;document.body.dataset.view=name;if(!['cursed','impostor','suspicion','final'].includes(name))renderControllerPresentation(null);document.body.dataset.controller=name==='cursed'?'cursed':'';screens.forEach(s=>$(s+'-screen').hidden=s!==name);window.scrollTo(0,0);}
function status(text,offline=false){$('connection').textContent=text;$('connection').classList.toggle('offline',offline);}
function save(){try{if(credentials)sessionStorage.setItem('finalanswer-session',JSON.stringify(credentials));else sessionStorage.removeItem('finalanswer-session');}catch{status(faT('Хранилище недоступно — не закрывайте эту вкладку.', 'Storage unavailable — keep this tab open.'),true);}}
function send(type,payload={},requestId=id()){if(ws?.readyState===WebSocket.OPEN)ws.send(JSON.stringify({type,requestId,payload}));return requestId;}
function now(){return serverTime+performance.now()-receivedAt;}
function sessionFields(){return {roomCode:credentials.code,gameId:state.gameId,questionId:state.question.id};}
function stop(){systemBreach.reset();lastCommand.suspend();impostorPhoneAudio.suspend();reconnectAt=0;cursed.reset();cards.reset();forgotten.reset();finalSecond.reset();rareMinds.reset();thinkOrDie.reset();suspicion.reset();impostor.reset();finalVoting.reset();stopped=true;generation++;authenticated=false;clearTimeout(retryTimer);clearSubmission();clearInterval(heartbeat);heartbeatWatch.clear();if(ws){ws.close();ws=null;}}
function end(code){stop();credentials=null;save();state=null;pending=null;$('session-footer').hidden=true;show('join');$('join-error').textContent=explanation(code);status(faT('СОЕДИНЕНИЕ ЗАВЕРШЕНО', 'THE CONNECTION HAS ENDED'),true);}
function lost(version){if(version!==generation||stopped)return;lastCommand.suspend();impostorPhoneAudio.suspend();cursed.suspend();suspicion.reset();impostor.suspend();finalVoting.reset();authenticated=false;generation++;clearInterval(heartbeat);heartbeatWatch.clear();clearSubmission();status(faT('СВЯЗЬ ПОТЕРЯНА', 'CONNECTION LOST'),true);show('disconnected');$('retry').hidden=false;
  reconnectAt=0;
  if(!navigator.onLine){waitForNetwork();return;}
  if(++retries>12){signalPhase('manual');$('disconnect-message').textContent=faT('Не удалось переподключиться. Ваше место сохранено на эту сессию — попробуйте снова, когда вернётся связь.', 'We could not reconnect. Your seat is reserved for this session; try again when the connection returns.');return;}
  const delay=Math.min(15000,500*2**Math.min(retries-1,5))+Math.random()*200;
  reconnectAt=performance.now()+delay;signalPhase('waiting',delay);
  $('disconnect-message').textContent=faT('Сигнал пропал. Возвращаем вас на место…', 'The signal dropped. Reconnecting to your seat…');
  retryTimer=setTimeout(connect,delay);
}
function waitForNetwork(){
  clearTimeout(retryTimer);
  reconnectAt=0;
  signalPhase('manual');
  $('retry').hidden=false;
  $('disconnect-message').textContent=faT('Нет сети. Вернём вас в игру, как только связь восстановится.', 'You’re offline. We’ll reconnect when your network returns.');
}
function connect(){if(!credentials)return;reconnectAt=0;updateReconnect();stopped=false;clearTimeout(retryTimer);clearInterval(heartbeat);heartbeatWatch.clear();const version=++generation;if(ws){ws.onclose=null;ws.close();}authenticated=false;
  status(faT('ПОДКЛЮЧАЕМСЯ К ШОУ', 'CONNECTING TO THE SHOW'),true);show('disconnected');signalPhase('connecting');$('disconnect-message').textContent=faT('Восстанавливаем ваше место…', 'Restoring your seat…');
  if(!navigator.onLine){waitForNetwork();return;}
  const socket=new WebSocket(`${location.protocol==='https:'?'wss':'ws'}://${location.host}/ws`);ws=socket;
  const authTimeout=setTimeout(()=>{if(version===generation&&!authenticated)dropSocket();},10000);
  socket.onopen=()=>{if(version!==generation){socket.close();return;}send('AUTH',{roomCode:credentials.code,token:credentials.token});};
  socket.onmessage=e=>{if(version!==generation)return;try{handle(JSON.parse(e.data));}catch{status(faT('Не удалось прочитать ответ сервера. Переподключаемся…', 'Could not read a server update. Reconnecting…'),true);socket.close();}};
  socket.onclose=e=>{clearTimeout(authTimeout);if(version!==generation)return;if(e.code===4001){end('SESSION_REPLACED');return;}if(e.code===4002){end(e.reason);return;}lost(version);};
  socket.onerror=()=>{socket.close();};
}
function handle(event){const payload=event.payload||{};heartbeatWatch.acknowledge(event.requestId);
  systemBreach.event(event);
  if(event.type==='SYSTEM_BREACH_ACTION_REJECTED'){if(authenticated)send('SYNC');return;}
  cursed.event(event);cards.event(event);forgotten.event(event);finalSecond.event(event);rareMinds.event(event);thinkOrDie.event(event);suspicion.event(event);impostor.event(event);finalVoting.event(event);
  if(event.type==='THINK_OR_DIE_REJECTED'){if(authenticated&&!['RATE_LIMITED','TOD_TOO_FAST'].includes(event.payload?.code))send('SYNC');return;}
  if(event.type==='RARE_MINDS_REJECTED'){if(authenticated&&event.payload?.code!=='RATE_LIMITED')send('SYNC');return;}
  if(event.type==='CURSED_ACTION_REJECTED'){if(authenticated)send('SYNC');return;}
  if(event.type==='FINAL_VOTE_REJECTED'){if(authenticated)send('SYNC');return;}
  if(event.type==='CLUE_REJECTED'){if(authenticated)send('SYNC');return;}
  if(event.type==='SUSPICION_REJECTED'){suspicion.render();if(authenticated)send('SYNC');return;}
  if(event.type==='ROOM_CLOSED'){end(payload.reason);return;}
  if(event.type==='ERROR'||event.type==='ANSWER_REJECTED'){
    const code=payload.code;
    if(['SESSION_ENDED','ROOM_NOT_FOUND','AUTH_REQUIRED'].includes(code)){end(code);return;}
    if(event.type==='ANSWER_REJECTED'&&event.requestId&&event.requestId!==submissionId)return;
    if(currentScreen==='breach'){systemBreach.render();if(authenticated&&code!=='RATE_LIMITED')send('SYNC');return;}
    if(currentScreen==='lastcommand'){lastCommand.render();if(authenticated&&code!=='RATE_LIMITED')send('SYNC');return;}
    if(currentScreen==='cursed'){cursed.render();if(authenticated)send('SYNC');return;}
    if(currentScreen==='cards'){cards.event(event);if(authenticated)send('SYNC');return;}
    if(currentScreen==='fsec'){finalSecond.event(event);finalSecond.render();if(authenticated)send('SYNC');return;}
    if(currentScreen==='room'){forgotten.event(event);forgotten.render();if(authenticated)send('SYNC');return;}
    if(currentScreen==='suspicion'){suspicion.render();return;}
    if(currentScreen==='final'){finalVoting.render();return;}
    if(currentScreen==='impostor'){impostor.render();return;}
    if((submissionId&&event.requestId===submissionId)||event.type==='ANSWER_REJECTED'){
      if(pending!==null&&(code==='ANSWER_ALREADY_SUBMITTED'||code==='ANSWER_TOO_LATE')){
        clearTimeout(pendingTimer);
        verifySubmission();
      }else{
        clearSubmission();
        updateClock();
        updateButtons();
        if(code!=='RATE_LIMITED')send('SYNC');
      }
      $('question-screen').dataset.error='true';
      $('answer-status').textContent=explanation(code);
      return;
    }
    if(pending===null)status(explanation(code),true);
    return;
  }
  if(event.type==='AUTHENTICATED'){
    authenticated=true;retries=0;pending=null;status(faT('ПОДКЛЮЧЕНО · ВАШЕ МЕСТО ЗА ВАМИ', 'CONNECTED · YOUR SEAT IS SECURE'));
    clearInterval(heartbeat);heartbeatWatch.clear();heartbeat=setInterval(ping,10000);
  }
  if(!payload.roomId)return;
  if(state&&payload.revision<state.revision)return;
  const returningFromWeb=!!state?.webGame&&!payload.webGame;
  const previousMatch=state?.impostor?.sessionId;
  const oldPhase=state?.impostor?.phase;
  state=payload; if(payload.language==='ru'||payload.language==='en'){try{sessionStorage.setItem('finalanswer-lang',payload.language);localStorage.setItem('finalanswer-lang',payload.language);}catch{}}
  impostorPhoneAudio.sync(state,event.type);
  const settings=state.impostorSettings;
  document.body.dataset.reducedMotion=String(!!settings?.reducedMotion);
  document.body.dataset.effects=String(settings?.visualEffectsEnabled!==false);
  document.body.dataset.sound=String(settings?.soundEnabled!==false);
  if(settings)$('room-configuration').textContent=faT(`${settings.roundCount} раунда · Слово: ${settings.clueSeconds} с · Обсуждение: ${settings.discussionSeconds} с · Голосование: ${settings.votingSeconds} с`, `${settings.roundCount} rounds · Word: ${settings.clueSeconds} s · Discussion: ${settings.discussionSeconds} s · Voting: ${settings.votingSeconds} s`);
  if(event.type==='AUTHENTICATED')document.body.dataset.cinematic='false';
  else if(oldPhase!==state.impostor?.phase)document.body.dataset.cinematic='true';
  if(previousMatch && (previousMatch!==state.impostor?.sessionId || state.impostor?.phase==='REPLAY_PREPARATION')){
    impostor.reset();suspicion.reset();finalVoting.reset();$('impostor-role').textContent='';$('impostor-role-note').textContent='';$('final-announcement').textContent='';$('final-results').replaceChildren();
  }
  serverTime=state.serverTime;receivedAt=performance.now();
  if(pings.has(event.requestId)){serverTime+=Math.min(1000,(receivedAt-pings.get(event.requestId))/2);pings.delete(event.requestId);}
  if(state.hasSubmittedAnswer||state.phase!=='ANSWERING'||
     (verificationId&&event.type==='STATE'&&event.requestId===verificationId))clearSubmission();
  if(authenticated){
    render();
    window.FA_WATCH?.sync(state,currentScreen);
    if(currentScreen==='waiting')$('waiting-screen').dispatchEvent(new Event('lobbyupdate'));
    // Only accepted snapshots may bring up a card. A previous summary can
    // remain in every snapshot well into the next game.
    if(currentScreen==='blackout'||currentScreen==='disconnected'||currentScreen==='join')return;
    if(currentScreen==='question'&&state.phase==='ANSWERING'){
      window.FA_MODE_RULES?.dismiss();
      window.FA_ROUND_SCORE?.dismiss();
      return;
    }
    if(state.phase==='STARTING'||state.intro){
      if($('exit-dialog').open)$('exit-dialog').close();
      window.FA_ROUND_SCORE?.dismiss();
    }
    const starting=window.FA_MODE_RULES?.event(event);
    const lobbyReturn=(event.type==='AUTHENTICATED'||returningFromWeb)&&
      currentScreen==='waiting'&&state.phase==='LOBBY'&&!state.intro;
    if(!starting&&(event.type==='MODE_SUMMARY'||lobbyReturn)){
      window.FA_ROUND_SCORE?.event(event);
    }
  }
}
let soulsHud=null;
function render(){
  try{(soulsHud||=createSoulsHud({send})).sync(state);}catch(e){}
  if(state?.webGameId&&state.webGame==='crocodile'){location.replace('/crocodile/?net=1');return;}
  if(state?.webGameId&&state.webGame==='race'){let seen=null;try{seen=sessionStorage.getItem('finalanswer-web-game');}catch{}if(seen!==state.webGameId){try{sessionStorage.setItem('finalanswer-web-game',state.webGameId);}catch{}location.href='/race/?net=1';return;}}
  if(state?.webGameId&&state.webGame==='broken-elevator'){let seen=null;try{seen=sessionStorage.getItem('finalanswer-web-game');}catch{}if(seen!==state.webGameId){try{sessionStorage.setItem('finalanswer-web-game',state.webGameId);}catch{}location.href='/broken-elevator-manual/';return;}}
  renderControllerPresentation(state);
  $('session-footer').hidden=false;$('session-code').textContent=`ROOM ${state.code}`;
  const self=state.players.find(p=>p.id===state.selfId);
  if(state.systemBreach){show('breach');systemBreach.render();return;}
  if(state.lastCommand){show('lastcommand');lastCommand.render();return;}
  if(state.cursedBoxes){show('cursed');cursed.render();return;}
  if(state.rareMinds){show('rm');rareMinds.render();return;}
  if(state.thinkOrDie){show('tod');thinkOrDie.render();return;}
  if(state.finalSecond){show('fsec');finalSecond.render();return;}
  if(state.forgottenRoom){show('room');forgotten.render();return;}
  if(state.cursedCards){show('cards');cards.render();return;}
  if(state.impostor&&state.impostor.phase!=='READY'&&state.impostor.phase!=='REPLAY_PREPARATION'){
    const phase=state.impostor.phase;
    if(state.impostor.finalPhaseStartedAt){if(impostorPhoneBlackout(state)){finalVoting.blackout();renderControllerPresentation(null);show('blackout');$('session-footer').hidden=true;return;}show('final');finalVoting.render();return;}
    if(phase==='PRELIMINARY_SUSPICION'||phase==='SUSPICION_FINALIZED'){show('suspicion');suspicion.render();}
    else{show('impostor');impostor.render();}return;
  }
  if(state.phase==='LOBBY'||state.phase==='STARTING'){
    show('waiting');$('room-label').textContent=`ROOM ${state.code} · ${state.name}`;
    $('waiting-title').textContent=state.intro?faT('ШОУ ВОТ-ВОТ НАЧНЁТСЯ', 'THE SHOW IS ABOUT TO BEGIN'):state.impostor?.phase==='REPLAY_PREPARATION'?faT('ЖДЁМ ВЕДУЩЕГО...', 'WAITING FOR HOST...'):state.phase==='LOBBY'?faT('Вы в списке.', "You're on the list."):'The doors are closing…';
    $('waiting-message').textContent=state.intro?'Watch the main screen. Your place is saved; answers will open after the introduction.':state.impostor?.phase==='REPLAY_PREPARATION'?faT('Прошлая партия окончена. Ведущий начнёт новую.', 'The previous match is complete. The host will start a fresh match.'):!state.hostConnected?faT('Ведущий отключился. Ждём переподключения.', 'Host disconnected. Waiting for reconnection.'):state.phase==='LOBBY'?faT('Ведущий скоро начнёт шоу.', 'The host will begin the show shortly.'):`${state.roundTitle||'ROUND 1'} · ${Math.max(0,Math.ceil((state.transitionEndsAt-now())/1000))}s`;
    $('player-name').textContent=self?.name||credentials.name;$('character-name').textContent=`${self?.characterId?.replace('_',' ').toUpperCase()||'GUEST'}`;
    const guests=state.players.filter(player=>!player.host);
    $('room-connected').textContent=`${guests.filter(player=>player.connectionStatus==='ONLINE').length} / ${guests.length} CONNECTED`;
    $('room-capacity').max=Math.max(1,state.maxPlayers||8);$('room-capacity').value=guests.length;
    $('players-count').textContent=`THE GUEST LIST · ${guests.length} / ${state.maxPlayers}`;
    const rosterKey=JSON.stringify([state.selfId,guests.map(player=>[player.id,player.name,player.characterId,player.connectionStatus])]);
    if($('players').dataset.roster!==rosterKey){
    $('players').dataset.roster=rosterKey;$('players').replaceChildren();for(const player of guests){
      const row=document.createElement('li'),name=document.createElement('span'),flag=document.createElement('small');
      row.dataset.connection=player.connectionStatus;row.classList.toggle('is-self',player.id===state.selfId);
      name.textContent=player.name;name.className='guest-name';
      if(player.id===state.selfId){const you=document.createElement('span');you.className='guest-you';you.textContent='YOU';name.append(you);}
      flag.textContent=player.connectionStatus==='ONLINE'?faT('НА СВЯЗИ', 'CONNECTED'):player.connectionStatus==='OFFLINE'?faT('ПЕРЕПОДКЛЮЧАЕТСЯ', 'RECONNECTING'):player.connectionStatus;
      flag.className='guest-connection';row.append(name,flag);$('players').append(row);
    }}return;
  }
  if(state.phase==='GAME_FINISHED'){
    show('finished');
    const complete=state.finishReason==='COMPLETED';
    $('finished-screen').dataset.outcome=complete?'complete':'interrupted';
    $('finale-title').textContent=complete?faT('Шоу окончено','End of the show'):faT('Шоу прервано','Show interrupted');
    $('finish-message').textContent=complete
      ?faT('Спасибо за игру! Итоги на общем экране.','Thanks for playing! See the results on the shared screen.')
      :faT('Связь с ведущим потеряна. Партия завершена.','The host disconnected. This game has ended.');
    $('finale-player').textContent=self?.name||'FINAL ANSWER';
    const actor=$('finale-actor');
    const character=self?.characterId;
    const fallback='/ui/join/skull.png';
    const src=/^(skeleton|ghost|pumpkin|zombie|voodoo|dracula|plague_doctor|puppeteer)$/.test(character)
      ?`/portraits/full/${character}.png`:fallback;
    if(actor.dataset.source!==src){
      actor.dataset.source=src;
      actor.onerror=()=>{actor.onerror=null;actor.src=fallback;};
      actor.src=src;
    }
    $('final-score').textContent=`${self?.score||0} POINTS`;renderFinalStandings();return;
  }
  renderLifeRoster();
  if(isGhost(self)&&!state.question){
    show('ghost');$('ghost-player-name').textContent=self.name;
    $('ghost-question').textContent=state.question?.text||faT('Смотрите на общий экран.', 'Watch the shared screen.');return;
  }
  if(state.phase==='RESULTS'){
    // the verdict belongs to the host's screen: a phone never learns here whether it was right or how the others did
    show('result');const result=state.results?.find(r=>r.playerId===state.selfId);$('result-screen').dataset.outcome=result?.answeredInTime?'sealed':'timeout';
    $('result-title').textContent=result?.answeredInTime?faT('Ответ отправлен','Answer sent'):faT('Время вышло', 'Time\'s up');
    $('result-detail').textContent=result?.answeredInTime?faT('Ведущий раскрывает правду. Смотрите на общий экран.', 'The host reveals the truth. Watch the shared screen.'):faT('Ответ не дошёл до ведущего вовремя. Смотрите на общий экран.', 'No answer reached the host in time. Watch the shared screen.');
    $('correct-answer').textContent='';$('result-score').textContent=`QUESTION ${state.questionNumber} / ${state.questionCount}`;return;
  }
  show('question');const q=state.question,key=state.gameId+':'+state.questionNumber+':'+q.id;
  if(questionKey!==key){questionKey=key;clearSubmission();$('question-text').textContent=q.text;$('answers').replaceChildren();q.answers.forEach((answer,index)=>{const button=document.createElement('button'),number=document.createElement('span'),text=document.createElement('span');button.type='button';button.className='answer';button.dataset.index=String(index);button.setAttribute('aria-keyshortcuts',String(index+1));number.className='number';number.textContent=String(index+1);text.textContent=answer;button.append(number,text);button.addEventListener('click',()=>submit(index));$('answers').append(button);});}
  $('question-progress').max=Math.max(1,state.questionCount||1);$('question-progress').value=Math.max(0,(state.questionNumber||1)-1);
  $('question-number').textContent=faT('Вопрос ','Question ')+String(state.questionNumber).padStart(2,'0')+' / '+state.questionCount;

  updateClock();updateButtons();
}
function renderFinalStandings(){
  const list=$('final-standings'),rows=finalStandings(state),key=JSON.stringify([state.selfId,rows]);
  if(list.dataset.ranking===key)return;
  list.dataset.ranking=key;list.replaceChildren();
  for(const player of rows){
    const row=document.createElement('li'),rank=document.createElement('span'),identity=document.createElement('div'),name=document.createElement('strong'),life=document.createElement('small'),score=document.createElement('span');
    row.classList.toggle('is-self',player.id===state.selfId);row.dataset.life=player.ghost?'ghost':'alive';
    rank.className='standing-rank';rank.textContent=String(player.rank).padStart(2,'0');
    name.textContent=player.name+(player.id===state.selfId?' · YOU':'');life.textContent=player.ghost?'GHOST':'ALIVE';
    identity.append(name,life);score.className='standing-score';score.textContent=`${player.score} PTS`;
    row.append(rank,identity,score);list.append(row);
  }
}
function isGhost(player){return player?.lifeState==='GHOST'||player?.isGhost===true;}
function renderLifeRoster(){
  const self=state.players.find(player=>player.id===state.selfId),ghost=isGhost(self);
  for(const id of ['question-life-status','result-life-status']){
    const card=$(id),life=ghost?'ghost':'alive';
    card.hidden=!self;
    if(card.dataset.life!==life){
      card.dataset.life=life;
      card.querySelector('span').textContent=ghost?faT('ВЫ ПРИЗРАК', 'YOU ARE A GHOST'):faT('ВЫ ЖИВЫ', 'YOU ARE ALIVE');
      card.querySelector('p').textContent=ghost?faT('Продолжайте отвечать и зарабатывать очки. В Проклятых коробках вы выбираете цели без риска выбыть.', 'Keep answering and earning points. In Cursed Boxes, you choose shot targets without risking elimination.'):faT('Отвечайте на вопросы и зарабатывайте очки. Ошибка может отправить вас в игру на выбывание.', 'Answer questions and earn points. Wrong answers may send you to an elimination game.');
    }
  }
  const players=state.players.filter(player=>!player.host);
  for(const id of ['question-life-roster','ghost-life-roster']){
    const target=$(id),key=JSON.stringify([state.selfId,players.map(player=>[player.id,player.name,isGhost(player)])]);
    if(target.dataset.roster===key)continue;
    target.dataset.roster=key;target.replaceChildren();
    const heading=document.createElement('p');heading.className='eyebrow';
    const ghosts=players.filter(isGhost).length;
    heading.textContent=faT(`ЕЩЁ В ИГРЕ · ${players.length-ghosts} ЖИВЫХ / ${ghosts} ПРИЗРАКОВ`, `STILL IN THE GAME · ${players.length-ghosts} ALIVE / ${ghosts} GHOSTS`);target.append(heading);
    const list=document.createElement('ul');
    for(const player of players){
      const item=document.createElement('li'),name=document.createElement('span'),badge=document.createElement('span');
      item.dataset.life=isGhost(player)?'ghost':'alive';item.classList.toggle('is-self',player.id===state.selfId);
      name.textContent=player.name+(player.id===state.selfId?' · YOU':'');
      badge.textContent=isGhost(player)?'GHOST':'ALIVE';
      item.append(name,badge);list.append(item);
    }target.append(list);
  }
}
function updateButtons(){if(!state?.question)return;for(const button of $('answers').children){const index=Number(button.dataset.index);button.disabled=!authenticated||state.phase!=='ANSWERING'||state.hasSubmittedAnswer||pending!==null||now()>=state.deadline;button.classList.toggle('selected',index===(state.hasSubmittedAnswer?state.currentAnswer:pending));button.setAttribute('aria-pressed',String(index===(state.hasSubmittedAnswer?state.currentAnswer:pending)));button.classList.toggle('accepted',state.hasSubmittedAnswer&&index===state.currentAnswer);}}
function updateClock(){if(currentScreen!=='question'||!state)return;
  const time=now(),view=questionPresentation(state,time);
  const interaction=questionInteraction(state,time,pending,view),panel=$('question-screen');
  if(panel.dataset.interaction!==interaction.kind){
    panel.dataset.interaction=interaction.kind;
    $('answers').setAttribute('aria-busy',String(interaction.kind==='sending'));
    $('question-phase').textContent=interaction.label;
    panel.dataset.error='false';
    $('answer-status').textContent=interaction.kind==='sending'?faT('Ждём подтверждения…','Waiting for confirmation…'):
      interaction.kind==='waiting'?faT('Слушай вопрос ведущего','Listen to the host'):interaction.message;
    if(interaction.kind==='accepted')$('answer-receipt').querySelector('.receipt-label').textContent=faT('Ответ принят','Answer locked');
  }
  const seconds=Math.ceil(view.remaining/1000);
  const display=state.phase==='ANSWERING'?String(seconds):'—';
  const timer=$('timer');
  if(timer.textContent!==display)timer.textContent=display;
  window.FA_QUIZ_RING?.(display,view.fraction,view.urgent&&!state.hasSubmittedAnswer);
  $('timer').classList.toggle('timer-warning',view.urgent);
  $('answer-clock-fill').style.transform=`scaleX(${view.fraction})`;
  $('answer-clock-fill').classList.toggle('urgent',view.urgent);
  const focusAccepted=!!view.receipt&&$('answer-receipt').hidden&&$('answers').contains(document.activeElement);
  if($('answer-receipt').hidden===!!view.receipt)$('answer-receipt').hidden=!view.receipt;
  if(focusAccepted)$('answer-receipt').focus({preventScroll:true});
  if(panel.dataset.answerAccepted!==String(!!view.receipt))panel.dataset.answerAccepted=String(!!view.receipt);
  // Do not replace accepted text on every timer tick (screen readers and selection).
  if($('answer-receipt-value').textContent!==view.receipt)$('answer-receipt-value').textContent=view.receipt;
  if(view.remaining===0&&$('answers').querySelector('button:enabled'))updateButtons();
}
document.addEventListener('keydown',event=>{
  if(currentScreen!=='question'||state?.phase!=='ANSWERING'||document.hidden||
     event.repeat||event.isComposing||event.defaultPrevented||event.ctrlKey||event.metaKey||
     event.altKey||event.shiftKey||!/^[1-4]$/.test(event.key))return;
  if(event.target.isContentEditable||event.target.closest?.('input,textarea,select')||
     document.querySelector('dialog[open],[aria-modal="true"]:not([hidden])'))return;
  const button=$('answers').children[Number(event.key)-1];
  if(!button||button.disabled||!button.getClientRects().length)return;
  event.preventDefault();
  button.click();
});
function submit(index){
  if(!authenticated||currentScreen!=='question'||state.phase!=='ANSWERING'||
     state.hasSubmittedAnswer||pending!==null||now()>=state.deadline)return;
  if(ws?.readyState!==WebSocket.OPEN){dropSocket();return;}
  pending=index;
  render();
  submissionId=send('SUBMIT_ANSWER',{...sessionFields(),answerIndex:index});
  // SYNC follows the submission on the same ordered socket. Unrelated broadcasts
  // can still describe the moment before the player tapped their choice.
  pendingTimer=setTimeout(verifySubmission,1500);
}
function verifySubmission(){
  verificationId=send('SYNC');
  $('answer-status').textContent=faT('Проверяем, принят ли ответ…', 'Checking whether your answer was received…');
  pendingTimer=setTimeout(dropSocket,4000);
}
$('join-form').addEventListener('submit',async event=>{event.preventDefault();if($('join-button').disabled)return;
  $('join-error').textContent='';const code=$('room-code').value.trim().toUpperCase(),name=$('nickname').value.trim();
  if(!/^[A-HJ-NP-Z2-9]{6}$/.test(code)){$('join-error').textContent=faT('НЕВЕРНЫЙ КОД — введите шестизначный код комнаты.', 'INVALID CODE — enter the six-character room code.');$('room-code').focus();return;}
  const nick=$('nickname'),password=$('password'),button=$('join-button');
  if(!name||name.length>nick.maxLength||/[\u0000-\u001f\u007f]/.test(name)){
    $('join-error').textContent=faT('Введите ник от 1 до '+nick.maxLength+' символов.','Enter a nickname of 1–'+nick.maxLength+' characters.');
    nick.focus();return;
  }
  if(!navigator.onLine){
    $('join-error').textContent=faT('Нет сети. Проверьте подключение и повторите вход.','Offline. Check your connection and try again.');
    return;
  }
  const fields=[$('room-code'),nick,password];
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),10000);
  const label=button.querySelector('b')||button,original=label.textContent;
  let focus=null;
  fields.forEach(field=>field.readOnly=true);
  button.disabled=true;
  button.setAttribute('aria-busy','true');
  label.textContent=faT('Входим…','Joining…');
  try{
    // Character allocation is atomic on the server. No roster polling is needed.
    const response=await fetch('/rooms/'+code+'/join',{
      method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({name,password:password.value}),signal:abort.signal
    });
    const data=await response.json();
    if(!response.ok){
      focus=({INVALID_PASSWORD:password,NICKNAME_IN_USE:nick,INVALID_NICKNAME:nick,ROOM_NOT_FOUND:fields[0]})[data.error];
      $('join-error').textContent=explanation(data.error);
      return;
    }
    if(data.code!==code||!data.token)throw new Error('Invalid join response');
    credentials={code:data.code,token:data.token,name};
    save();password.value='';retries=0;state=null;connect();
  }catch(error){
    $('join-error').textContent=error.name==='AbortError'
      ?faT('Сервер не ответил вовремя. Повторите вход.','Server timed out. Try joining again.')
      :faT('Не удалось войти. Проверьте связь и попробуйте снова.','Could not join. Check your connection and try again.');
  }finally{
    clearTimeout(timer);
    fields.forEach(field=>field.readOnly=false);
    button.disabled=false;
    button.removeAttribute('aria-busy');
    label.textContent=original;
    if(focus){
      if(focus===password)document.querySelector('.pj-pass-toggle[aria-expanded="false"]')?.click();
      focus.focus();focus.select();
    }
  }
});
$('room-code').addEventListener('paste',event=>{
  const field=event.target;
  if(field.readOnly)return;
  let text=event.clipboardData?.getData('text')?.trim()||'';
  if(/^https?:\/\//i.test(text)){
    event.preventDefault();
    try{text=new URL(text).searchParams.get('room')||'';}catch{return;}
  }
  const code=text.replace(/[\s-]/g,'').toUpperCase();
  if(!/^[A-HJ-NP-Z2-9]{6}$/.test(code))return;
  event.preventDefault();
  field.value=code;
  field.dispatchEvent(new Event('input',{bubbles:true}));
});
for(const field of [$('room-code'),$('nickname'),$('password')]){
  field.addEventListener('input',()=>{
    $('join-error').textContent='';
    if(field.id==='room-code')$('password').value='';
  });
}
$('room-code').addEventListener('input',event=>{
  const field=event.target;
  const clean=text=>text.toUpperCase().replace(/[^A-Z2-9]/g,'');
  const value=clean(field.value);
  if(value===field.value)return;
  const cursor=clean(field.value.slice(0,field.selectionStart)).length;
  field.value=value;
  field.setSelectionRange(cursor,cursor);
});
$('retry').addEventListener('click',()=>{retries=0;connect();});
const exitDialog=$('exit-dialog');
$('leave').addEventListener('click',()=>{
  if(!credentials||exitDialog.open||state?.intro||state?.phase==='STARTING')return;
  $('exit-code').textContent=faT('КОМНАТА ','ROOM ')+credentials.code;
  $('exit-title').textContent=faT('Выйти из комнаты?','Leave this room?');
  $('exit-warning').textContent=faT('Вы потеряете своё место. После начала игры вернуться может не получиться.',
    'You’ll give up your seat. Once the game starts, you may not be able to rejoin.');
  $('exit-cancel').textContent=faT('Остаться','Stay');
  $('exit-confirm').textContent=faT('Выйти','Leave');
  exitDialog.showModal();
});
$('exit-cancel').onclick=()=>exitDialog.close();
$('exit-confirm').onclick=async()=>{
  if(!exitDialog.open||!credentials)return;
  exitDialog.close();
  const saved=credentials;
  stop();credentials=null;save();state=null;pending=null;questionKey='';
  $('session-footer').hidden=true;
  show('join');
  status(faT('ВАШЕ МЕСТО ЖДЁТ', 'YOUR SEAT IS WAITING'));
  try{
    await fetch('/rooms/'+encodeURIComponent(saved.code)+'/leave',{
      method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({token:saved.token}),keepalive:true
    });
  }catch{/* An unreachable server will expire the disconnected seat. */}
};
function resumeConnection(){
  if(!credentials||stopped||!navigator.onLine)return;
  if(authenticated){send('SYNC');ping();return;}
  if(currentScreen==='disconnected'&&$('disconnected-screen').dataset.signal==='connecting')return;
  retries=0;
  connect();
}
window.addEventListener('online',resumeConnection);
window.addEventListener('pageshow',event=>{if(event.persisted)resumeConnection();});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){heartbeatWatch.clear();return;}
  resumeConnection();
});
window.addEventListener('offline',()=>{if(!credentials||stopped)return;
  if(authenticated||$('disconnected-screen').dataset.signal==='connecting')dropSocket();
  else waitForNetwork();});
setInterval(()=>{if(currentScreen==='breach')systemBreach.tick();updateReconnect();if(currentScreen==='waiting'&&state?.phase==='STARTING')render();if(state?.phase==='ANSWERING'&&!document.hidden)updateClock();if(currentScreen==='suspicion')suspicion.tick();if(currentScreen==='impostor')impostor.tick();if(currentScreen==='final')finalVoting.tick();},100);
if(credentials?.code&&credentials?.token)connect();else show('join');

// QR links carry only the public room code; nickname/password still require the normal join flow.
if(!credentials){const qrRoom=new URLSearchParams(location.search).get('room')?.toUpperCase();if(qrRoom&&/^[A-HJ-NP-Z2-9]{6}$/.test(qrRoom))$('room-code').value=qrRoom;}

window.addEventListener('pagehide',()=>impostorPhoneAudio.suspend());
window.addEventListener('beforeunload',()=>impostorPhoneAudio.dispose());
