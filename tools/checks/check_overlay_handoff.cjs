'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'../../server/build/resources/main/web');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  try{
    const page=await browser.newPage({reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.stack||e.message));
    await page.route('**/*',async route=>{
      const name=new URL(route.request().url()).pathname;
      const file=path.join(root,name==='/'?'index.html':name);
      if(fs.existsSync(file)&&fs.statSync(file).isFile())await route.fulfill({path:file});else await route.abort();
    });
    await page.addInitScript(()=>{
      sessionStorage.setItem('finalanswer-session',JSON.stringify({code:'K7M2QX',token:'fixture'}));
      localStorage.setItem('finalanswer-lang','ru');
      window.attempts=0;
      window.WebSocket=class{
        constructor(){window.socket=this;attempts++}
        close(){this.onclose?.({code:1006})}
      };
    });
    await page.goto('http://game.test/');
    await page.evaluate(()=>{
      const now=Date.now();
      const base={roomId:'fixture',code:'K7M2QX',name:'Room',selfId:'self',maxPlayers:8,
        players:[{id:'self',name:'Test',characterId:'pumpkin',connectionStatus:'ONLINE'}],
        serverTime:now,hostConnected:true,phase:'LOBBY'};
      window.deliver=(type,revision,summaryId,extra={})=>{
        const modeSummary=summaryId?{id:summaryId,mode:'cards',at:now,rows:[{playerId:'self',earned:150,total:450}]}:null;
        handle({type,payload:{...base,revision,modeSummary,...extra}});
      };
      deliver('AUTHENTICATED',1);
      deliver('MODE_SUMMARY',2,'first');
    });
    const overlay=page.locator('.round-score,.mode-rules');
    assert.equal(await page.locator('.rs-close').count(),1);
    await page.evaluate(()=>deliver('GAME_STARTED',1,'old'));
    assert.equal(await page.locator('.rs-close').count(),1,'Ignore stale event');
    await page.evaluate(()=>deliver('GAME_STARTED',3,'first',{phase:'STARTING'}));
    assert.equal(await overlay.count(),1);
    assert.equal(await page.locator('.mode-rules').count(),1);
    await page.evaluate(()=>deliver('SYNC',4,'old',{phase:'STARTING'}));
    assert.equal(await page.locator('.mode-rules').count(),1);
    await page.evaluate(()=>{retries=6;window.socket.close()});
    assert.equal(await overlay.count(),0);
    assert(await page.locator('#retry').isVisible());
    await page.click('#retry');
    await page.evaluate(()=>deliver('AUTHENTICATED',5,'first'));
    assert.equal(await overlay.count(),0,'No duplicate score on reconnect');
    await page.evaluate(()=>deliver('MODE_SUMMARY',6,'next'));
    await page.locator('.rs-close').press('Enter');
    assert.equal(await overlay.count(),0);
    await page.evaluate(()=>deliver('MODE_SUMMARY',7,'race-end',{webGame:'race'}));
    assert.equal(await overlay.count(),0);
    await page.evaluate(()=>deliver('SYNC',8,'race-end'));
    assert.equal(await page.locator('.rs-close').count(),1,'Deferred score after web game');
    await page.evaluate(()=>show('blackout'));
    assert.equal(await overlay.count(),0);
    assert.deepEqual(errors,[]);
    console.log('PASS: stale snapshots, rules priority, disconnect, reconnect, keyboard close and blackout');
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
