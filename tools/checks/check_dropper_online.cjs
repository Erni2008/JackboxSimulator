// Online Dropper QA: BASE=http://localhost:18311 OUT=dir PLAYWRIGHT_MODULE=... CHROME_PATH=... node tools/checks/check_race_online.cjs
// Creates a room, joins two phones, opens the race from the host socket, loads both phone pages + the host screen,
// runs one phone forward, and checks every page sees the other runner move.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const BASE=process.env.BASE||'http://localhost:18311',OUT=process.env.OUT||'/tmp';
const post=async(u,d)=>{const r=await fetch(BASE+u,{method:'POST',body:new URLSearchParams(d)});const j=await r.json();if(!r.ok)throw new Error(u+' '+JSON.stringify(j));return j;};
(async()=>{
  const room=await post('/rooms',{name:'RaceQA',maxPlayers:8,mode:'CLASSIC'});const code=room.code,hostTok=room.hostSession||room.token;
  const p1=await post(`/rooms/${code}/join`,{name:'Аня',characterId:'pumpkin'}),p2=await post(`/rooms/${code}/join`,{name:'Боря',characterId:'skeleton'});
  const t1=p1.sessionToken||p1.token,t2=p2.sessionToken||p2.token;
  const ws=new WebSocket(BASE.replace('http','ws')+'/ws');await new Promise(r=>ws.onopen=r);const send=(type,payload)=>ws.send(JSON.stringify({type,requestId:'q'+Math.random().toString(36).slice(2),payload}));
  send('AUTH',{roomCode:code,token:hostTok});const ping=setInterval(()=>send('PING',{roomCode:code}),8000);await new Promise(r=>setTimeout(r,500));
  const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined,args:['--use-angle=metal','--ignore-gpu-blocklist']});
  const phone=async(tok,name)=>{const c=await b.newContext({viewport:{width:844,height:390},hasTouch:true});await c.addInitScript(([code,tok,name])=>sessionStorage.setItem('finalanswer-session',JSON.stringify({code,token:tok,name})),[code,tok,name]);const p=await c.newPage();const e=[];p.on('pageerror',x=>e.push(x.message));await p.goto(BASE+'/');return {p,e};};
  const a=await phone(t1,'Аня'),bb=await phone(t2,'Боря');
  send('OPEN_WEB_GAME',{roomCode:code,game:'race',map:5,startInMs:4000});
  const host=await (await b.newContext({viewport:{width:1280,height:720}})).newPage();const he=[];host.on('pageerror',x=>he.push(x.message));
  await host.goto(`${BASE}/race/?host=1&room=${code}#token=${encodeURIComponent(hostTok)}`);
  const assert=require('node:assert/strict');
  try{
    await Promise.all([a.p,bb.p].map(p=>p.waitForURL(/race/, {timeout:15000})));
    for(const p of [a.p,bb.p,host])await p.waitForFunction(()=>window.__race?.course.gates?.length===12,null,{timeout:15000});
    const gates=p=>p.evaluate(()=>__race.course.gates);
    assert.deepEqual(await gates(a.p),await gates(bb.p));
    assert.deepEqual(await gates(a.p),await gates(host));
    for(const p of [a.p,bb.p])await p.evaluate(()=>{
      const a=__race;
      function steer(){
        const c=a.course,g=c.gates[c.cleared];
        a.dragX=((g?.x??0)-c.x)*5;a.dragY=((g?.y??0)-c.y)*5;
        if(!a.run?.ended)requestAnimationFrame(steer);
      }
      steer();
    });
    await host.waitForFunction(()=>Object.values(__race.reports).filter(v=>v[2]>5).length===2,null,{timeout:18000});
    await host.keyboard.press('2');
    await host.waitForFunction(()=>__race.followed===__race.net.roster[1].id);
    await host.screenshot({path:OUT+'/drop-host.jpg'});
    await host.waitForSelector('#dend:not([hidden])',{timeout:44000});
    assert.equal(await host.locator('#dend li').count(),2);
    const places=await host.evaluate(()=>Object.values(__race.run.players).map(p=>p.place).sort());
    assert.deepEqual(places,[1,2]);
    assert.deepEqual([...he,...a.e,...bb.e],[]);
    console.log('PASS: host, two players, shared course, tracking, server results',places);
  }finally{clearInterval(ping);ws.close();await b.close()}
})().catch(e=>{console.error(e);process.exit(1)});
