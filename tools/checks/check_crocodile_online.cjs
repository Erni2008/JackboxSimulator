const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const base=process.env.BASE||'http://127.0.0.1:18459';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--mute-audio','--use-angle=metal']});
 const errors=[];
 try{
  async function page(){
   const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
   p.on('pageerror',e=>errors.push(e.message));
   p.setDefaultTimeout(12000);
   return p;
  }
  const host=await page();
  const desktop=process.env.DESKTOP==='1';
  if(desktop){
    const res=await fetch(base+'/rooms',{method:'POST',body:new URLSearchParams({name:'Crocodile test'})});
    const room=await res.json();
    assert(room.token);
    await host.goto(base+'/crocodile/?screen=1&room='+room.code+'#token='+encodeURIComponent(room.token));
  }else{
    await host.goto(base+'/crocodile/');
    await host.tap('#host');
  }
  await host.waitForSelector('#lobby[open]');
  const code=await host.innerText('#code');
  console.log('Lobby',code);
  const phones=[];
  for(const name of ['Анна','Борис']){
   const p=await page();
   const r=await fetch(base+'/rooms/'+code+'/join',{method:'POST',body:new URLSearchParams({name})});
   const {token}=await r.json();
   assert(token);
   await p.addInitScript(s=>sessionStorage.setItem('finalanswer-session',JSON.stringify(s)),{code,token,name});
   await p.goto(base+'/');
   phones.push(p);
  }
  await host.tap('#play');
  await Promise.all(phones.map(p=>p.waitForURL(/crocodile/)));
  await host.waitForSelector('#lobby',{state:'hidden'});
  for(let turn=0;turn<8;turn++){
   const phone=phones[turn%2];
   await phone.waitForSelector('#teeth:not([inert])');
   assert(await host.locator('#teeth').evaluate(el=>el.inert));
   assert(await phones[1-turn%2].locator('#teeth').evaluate(el=>el.inert));
   await phone.locator('#teeth button').nth(turn).tap();
   await host.waitForSelector('#game.reach');
   await host.waitForFunction(()=>!document.querySelector('#game.reach')||document.querySelector('#result[open]'));
   if(await host.locator('#result').isVisible())break;
  }
  const title=await host.innerText('#title');
  assert.match(await host.innerText('#detail'),/300/);
  assert.match(title,/Победитель/);
  for(const p of phones){await p.waitForSelector('#result[open]');assert.equal(await p.innerText('#title'),title)}
  await host.tap('#again');
  await host.waitForSelector('#lobby[open]');
  await Promise.all(phones.map(p=>p.waitForURL(base+'/')));
  if(!desktop)await host.tap('#cancel');
  assert.deepEqual(errors,[]);
  console.log('PASS room, phone turns, spectator, winner, lobby');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
