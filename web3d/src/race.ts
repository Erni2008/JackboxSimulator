import {resumeCup} from './games/race/cup';
import {specials} from './games/race/trials';
import {modePicker} from './games/race/challenges';
import {showroom} from './games/race/showroom';
import {Dropper} from './games/race/dropper';
import {RaceApp, CHARACTERS, NAMES, SKIN} from './games/race/race';
import {TRIALS} from './games/race/course';
import {LANG,t as lx} from './games/race/i18n';
const q = new URLSearchParams(location.search);
const pick = document.getElementById('pick')!, load = document.getElementById('loading')!, fill = document.getElementById('load-fill')!;
let map = [1, 2, 3, 4, 5].includes(Number(q.get('map'))) ? Number(q.get('map')) : 1;

/** Online: the phone (or the host's big screen with ?host=1) joins the room race over the existing /ws envelope. */
function online() {
  let cred: any = null;
  if (q.get('host')) {const tok = /#token=([^&]+)/.exec(location.hash)?.[1]; if (tok) cred = {code: q.get('room'), token: decodeURIComponent(tok)};}
  else {const seat = /#seat=([^.&]+)\.([^&]+)/.exec(location.hash); if (seat) {cred = {code: seat[1], token: decodeURIComponent(seat[2])}; try {sessionStorage.setItem('finalanswer-session', JSON.stringify(cred));} catch {}}
    else try {cred = JSON.parse(sessionStorage.getItem('finalanswer-session') || 'null');} catch {}}
  if (!cred?.code || !cred?.token) {document.querySelector('#loading h2')!.textContent = 'Нет сессии комнаты — вернитесь в игру'; return;}
  pick.hidden = true; load.hidden = false; document.body.classList.add('playing');
  let app: RaceApp | Dropper | null = null, offset = 0, raceId = '', ws: WebSocket, building = false;
  const serverNow = () => Date.now() + offset;
  const send = (type: string, payload: any) => {if (ws?.readyState === 1) ws.send(JSON.stringify({type, requestId: 'race_' + Math.random().toString(36).slice(2), payload}));};
  const onState = async (st: any) => {
    if (typeof st.serverTime === 'number') offset = st.serverTime - Date.now();
    if (st.webGame !== 'race' || !st.race) {if (raceId) location.href = '/'; return;}
    if (building || raceId === st.race.id) return; building = true; raceId = st.race.id;
    const roster = (st.players || []).filter((p: any) => p.connectionStatus !== 'OFFLINE' || true).map((p: any) => ({id: p.id, name: p.nickname || p.name, char: p.characterId}));
    const me = roster.find((p: any) => p.id === st.selfId);
    const net:NonNullable<RaceApp['net']> = {roster, selfId: st.selfId, seed: st.race.seed, startAt: st.race.startAt, serverNow, send: (s, extra) => send('RACE_STATE', {roomCode: cred.code, s, ...(extra || {})}), spark: () => send('RACE_SPARK', {roomCode: cred.code}), spectator: !!st.host};
    const character=me?.char || 'pumpkin';
    app = st.race.map===5 ? new Dropper(document.getElementById('stage')!,character,SKIN,net)
      : new RaceApp(document.getElementById('stage')!, character, st.race.map,net);
    if (st.run) app.surv?.apply(st.run);
    await app.load(f => fill.style.width = `${Math.round(f * 100)}%`); if (st.run) {app.surv?.apply(st.run); if (app.surv) app.surv.pending = null;} load.hidden = true; app.start(); (window as any).__race = app;
    if(app instanceof Dropper){if(st.runners)app.remote(st.runners);return;}
    const race=app;
    const tap = document.getElementById('tap')!; tap.hidden = false; tap.onclick = () => {tap.hidden = true; race.snd.unlock(); race.snd.ambience(race.course.theme);};
    document.getElementById('intro-skip')!.onclick = () => {race.introSkipped = true; document.getElementById('intro')!.hidden = true; race.snd.voice('');};
    const again = document.getElementById('again')!; again.textContent = st.host ? 'В ЛОББИ' : 'ЖДЁМ ВЕДУЩЕГО'; if (!st.host) again.onclick = () => {};
  };
  if (q.get('host')) { // spectator: poll the race over HTTP (keeps the desktop host's socket untouched)
    const url = (close = false) => `/rooms/${encodeURIComponent(cred.code)}/race${close ? '?close=1' : ''}`; const auth = {headers: {'X-Host-Token': cred.token}, cache: 'no-store' as RequestCache}; // the token travels in a header, never in a URL (logs, history)
    const poll = async () => {try {const r = await fetch(url(), auth); const st = await r.json(); if (r.ok) {if (!raceId && st.race) await onState(st); else if (raceId && st.webGame !== 'race') {document.querySelector('#verdict')!.textContent = 'ЗАБЕГ ЗАКРЫТ';} else {offset += ((st.serverTime - Date.now()) - offset) * .2; app?.remote(st.runners); if (st.run) app?.surv?.apply(st.run);}}} catch {} setTimeout(poll, 120);};
    poll(); document.getElementById('again')!.onclick = () => fetch(url(true), auth); return;
  }
  const connect = () => {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => send('AUTH', {roomCode: cred.code, token: cred.token});
    ws.onmessage = e => {try {const m = JSON.parse(e.data); if (m.type === 'RACE_POS') {if (m.payload.id === raceId) {offset += ((m.payload.serverTime - Date.now()) - offset) * .1; app?.remote(m.payload.runners); if (m.payload.run) app?.surv?.apply(m.payload.run);} return;}
      if (m.payload?.run && app) app.surv?.apply(m.payload.run);
      if (m.payload?.code && m.payload?.selfId !== undefined) onState(m.payload);} catch {}};
    ws.onclose = () => setTimeout(connect, 1500);
  };
  connect(); setInterval(() => send('PING', {roomCode: cred.code}), 8000);
}

let launching=false;
const go = async (ch: string) => {
  if(launching)return;
  launching=true;
  try {
  pick.hidden = true; load.hidden = false; document.body.classList.add('playing');
  if(map===5){
    const app=new Dropper(document.getElementById('stage')!,ch,SKIN);
    await app.load(f=>fill.style.width=Math.round(f*100)+'%');
    load.hidden=true;app.start();(window as any).__race=app;
    document.getElementById('again')!.onclick=()=>location.assign('?map=5&char='+ch+'&lang='+LANG+'&level='+app.course.level+(app.course.practice?'&practice=1':''));
    return;
  }
  const app = new RaceApp(document.getElementById('stage')!, ch, map);
  await app.load(f => fill.style.width = `${Math.round(f * 100)}%`);
  {const ln = (window as any).__laneName?.(); if (ln) {const tag = document.createElement('div'); tag.id = 'lane-tag'; tag.textContent = ln; document.body.appendChild(tag);}}
  load.hidden = true; app.snd.unlock(); app.snd.ambience(app.course.theme); app.start(); (window as any).__race = app;
  document.getElementById('intro-skip')!.onclick = () => {app.introSkipped = true; app.snd.voice('');};
  const again=document.getElementById('again')!;
  const choose=document.createElement('button');
  choose.id='choose-race';choose.textContent=lx('Выбор героя','Choose runner');
  const controls=document.createElement('footer');
  again.replaceWith(controls);controls.append(choose,again);
  function restart(replay:boolean) {
    const url=new URL(location.href);
    if(replay) url.searchParams.set('char',ch); else url.searchParams.delete('char');
    if(!replay)for(const key of ['series','round','scores'])url.searchParams.delete(key);
    if(app.course.only){
      if(replay)url.searchParams.set('seed',String(app.course.courseSeed));
      else url.searchParams.delete('seed');
    }
    url.searchParams.set('map',String(map));
    url.searchParams.delete('z');url.searchParams.delete('introAt');
    location.replace(url.href);
  }
  if(app.course.only)again.textContent=lx('ПОВТОР ПОЛОСЫ','RETRY LANE');
  again.onclick=()=>restart(true);
  choose.onclick=()=>restart(false);
  }catch(error){
    console.error('Race start failed',error);
    load.hidden=false;
    const message=document.createElement('h2');
    message.textContent=lx('Не удалось загрузить трассу','Could not load the course');
    const retry=document.createElement('button');
    retry.textContent=lx('Повторить загрузку','Retry');
    retry.onclick=()=>{
      const u=new URL(location.href);
      u.searchParams.set('char',ch);u.searchParams.set('map',String(map));
      location.replace(u);
    };
    const back=document.createElement('button');
    back.textContent=lx('В меню','Back to menu');
    back.onclick=()=>location.replace(location.pathname+'?lang='+lx('ru','en'));
    load.replaceChildren(message,retry,back);
  }
};
if (q.get('net') || q.get('host')) online();
else if (q.get('char') && CHARACTERS.includes(q.get('char')!)) go(q.get('char')!);
else for (const c of CHARACTERS) {const b = document.createElement('button'); b.innerHTML = `<img src="gallery/${SKIN}-${c}.webp?v=cast3" alt=""><span>${NAMES[c]}</span>`; const portrait=b.querySelector('img')!;
  portrait.onerror=()=>{portrait.onerror=null;portrait.src='portraits/'+c+'.png';};
  b.onclick = () => go(c); document.getElementById('roster')!.appendChild(b);}
for (const b of document.querySelectorAll<HTMLButtonElement>('#maps button')) {b.classList.toggle('on', Number(b.dataset.map) === map); b.setAttribute('aria-pressed',String(Number(b.dataset.map)===map)); b.onclick = () => {map = Number(b.dataset.map); document.body.classList.toggle("drop-picked",map===5); document.querySelectorAll('#maps button').forEach(x => {x.classList.toggle('on', x === b);x.setAttribute('aria-pressed',String(x===b));});};}
// test a single lane: pick it like the map (or ?t=N in the address); the choice goes into the URL the race reads
const LANES: [string, string][] = [['Мельница','Windmill'],['Мясорубка','Meat grinder'],['Верх-низ','High-low'],['Провалы','Gaps'],['Узкие балки','Narrow beams'],['Маятники','Pendulums'],['Плоты','Rafts'],['Обвал пола','Crumbling floor'],['Трясина','Quagmire'],['Тараны','Rams'],['Батуты','Trampolines'],['Люки','Trapdoors'],['Транспортёр','Conveyor'],['Огненный пол','Fire floor'],['Молоты','Hammers'],['Змейка','Zigzag'],['Скат с бочками','Barrel ramp'],['Дождь с неба','Sky rain'],['Лабиринт','Maze'],['Ложные стены','Fake walls'],['Порталы','Portals'],['Гигантские шестерни','Giant gears'],['Смертельные ворота','Deadly gates'],['Ветряной коридор','Wind corridor'],['Катящийся валун','Rolling boulder'],['Переворачивающаяся комната','Tilting room'],['Крюки','Hooks'],['Ложный мост','False bridge'],['Безумные вагонетки','Mad minecarts']];
{
  const tq = q.get('t'); let lane = tq ? (Number(tq) || TRIALS.indexOf(tq) + 1) : 0; if (!(lane >= 1 && lane <= TRIALS.length)) lane = 0;
  const box = document.createElement('div'); box.id = 'lanes';
  const select = document.createElement('select');
  select.setAttribute('aria-label',lx('Полоса','Lane'));
  select.add(new Option(lx('Вся трасса','Full course'),'0'));
  LANES.slice(0, TRIALS.length).forEach(([ru,en],i) =>
    select.add(new Option(`${i+1} · ${lx(ru,en)}`,String(i+1))));
  Object.values(specials).forEach(([name],i)=>select.add(new Option((LANES.length+i+1)+' · '+name,String(LANES.length+i+1))));
  select.value = String(lane);
  select.onchange = () => {
    lane = Number(select.value);
    const url = new URL(location.href);
    if (lane) url.searchParams.set('t', String(lane)); else url.searchParams.delete('t');
    history.replaceState(null, '', url);
  };
  box.append(select);modePicker(box,select);resumeCup(box,CHARACTERS);
  document.getElementById('maps')!.after(box);
  (window as any).__laneName = () => lane ? `${lane} · ${(LANES[lane-1]?lx(LANES[lane - 1][0], LANES[lane - 1][1]):Object.values(specials)[lane-LANES.length-1][0])}` : '';
}
for (const b of document.querySelectorAll<HTMLButtonElement>('#skins button')) {b.classList.toggle('on', b.dataset.skin === SKIN); b.onclick = () => {try {localStorage.setItem('race-skin', b.dataset.skin!);} catch {} location.reload();};}

document.body.classList.toggle('drop-picked',map===5);
if (!pick.hidden) showroom(CHARACTERS,NAMES,SKIN,go);
