'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'../../server/build/resources/main/web');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  try{
    const page=await browser.newPage({reducedMotion:'reduce'});
    const errors=[];let leaves=0;
    page.on('pageerror',e=>errors.push(e.stack||e.message));
    await page.route('**/*',async route=>{
      const name=new URL(route.request().url()).pathname;
      if(name.endsWith('/leave')){leaves++;return route.fulfill({json:{}})}
      const file=path.join(root,name==='/'?'index.html':name);
      if(fs.existsSync(file)&&fs.statSync(file).isFile())await route.fulfill({path:file});else await route.abort();
    });
    await page.addInitScript(()=>{
      sessionStorage.setItem('finalanswer-session',JSON.stringify({code:'K7M2QX',token:'fixture'}));
      localStorage.setItem('finalanswer-lang','ru');
      window.attempts=0;
      window.WebSocket=class{
        static OPEN=1;
        readyState=1;
        sent=[];
        send(data){this.sent.push(JSON.parse(data))}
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
    });
    page.setDefaultTimeout(3500);
    for(const [width,height] of [[320,568],[568,320],[390,844],[1280,720]]){
      await page.setViewportSize({width,height});
      await page.click('#lobby-exit');
      await page.waitForSelector('#exit-cancel:focus');
      for(const selector of ['#lobby-exit','#exit-confirm','#exit-cancel']){
        const box=await page.locator(selector).boundingBox();
        assert(box.x>=0&&box.y>=0&&box.x+box.width<=width&&box.y+box.height<=height,JSON.stringify({selector,width,box}));
      }
      if(process.env.ROOM_SHOTS)await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'exit-'+width+'.jpg')});
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#exit-dialog[open]').count(),0);
    }
    await page.click('#lobby-exit');
    await page.click('#exit-cancel');
    await page.click('#lobby-exit');
    await page.evaluate(()=>deliver('STATE',1,null,{phase:'STARTING'}));
    assert.equal(await page.locator('#exit-dialog[open]').count(),0);
    assert.equal(leaves,0);
    await page.evaluate(()=>{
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
    await page.clock.install();
    await page.evaluate(()=>{
      const start=Date.now();
      window.quiz={phase:'ANSWERING',gameId:'test',questionNumber:1,questionCount:3,
        answeringStartedAt:start,deadline:start+60000,serverTime:start,
        question:{id:'q',text:'Choose',answers:['One','Two','Three','Four']}};
      deliver('STATE',9,null,quiz);
      submit(0);submit(1);
    });
    const enabled=page.locator('#answers button:enabled');
    assert.equal(await page.evaluate(()=>socket.sent.filter(m=>m.type==='SUBMIT_ANSWER').length),1);
    await page.clock.fastForward(1600);
    await page.evaluate(()=>{
      window.checkId=socket.sent.at(-1).requestId;
      deliver('ROOM_UPDATED',10,null,quiz);
      handle({type:'ANSWER_REJECTED',requestId:'old',payload:{code:'INVALID_ANSWER'}});
    });
    assert.equal(await enabled.count(),0);
    await page.evaluate(()=>handle({type:'STATE',requestId:checkId,payload:{...state}}));
    assert.equal(await enabled.count(),4);
    await page.evaluate(()=>{
      submit(2);
      handle({type:'ANSWER_REJECTED',requestId:socket.sent.at(-1).requestId,payload:{code:'RATE_LIMITED'}});
    });
    assert.equal(await enabled.count(),4);
    await page.evaluate(()=>submit(3));
    await page.clock.fastForward(1600);
    await page.evaluate(()=>deliver('STATE',11,null,{...quiz,hasSubmittedAnswer:true,currentAnswer:3}));
    await page.clock.fastForward(4100);
    assert.equal(await page.locator('#answer-receipt-value').textContent(),'04 · Four');
    assert.equal(await enabled.count(),0);
    await page.evaluate(()=>{
      deliver('STATE',12,null,{...quiz,questionNumber:2});
      submit(0);
    });
    await page.clock.fastForward(1600);
    await page.clock.fastForward(4100);
    assert.equal(await page.locator('#disconnected-screen').getAttribute('data-signal'),'waiting');
    await page.context().setOffline(true);
    await page.waitForSelector('[data-signal="manual"]');
    const before=await page.evaluate(()=>attempts);
    await page.clock.fastForward(20000);
    assert.equal(await page.evaluate(()=>attempts),before);
    await page.context().setOffline(false);
    await page.waitForFunction(()=>attempts>0&&$('disconnected-screen').dataset.signal==='connecting');
    await page.evaluate(()=>{
      dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
      socket.close=()=>{};
    });
    assert.equal(await page.evaluate(()=>attempts),before+1);
    await page.clock.fastForward(10100);
    assert.equal(await page.locator('#disconnected-screen').getAttribute('data-signal'),'waiting');
    await page.evaluate(()=>{connect();deliver('AUTHENTICATED',13)});
    await page.clock.fastForward(300);
    await page.click('#lobby-exit');
    const left=page.waitForResponse(r=>r.url().endsWith('/leave'));
    await page.click('#exit-confirm');
    await left;
    assert.equal(leaves,1);
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('finalanswer-session')),null);
    assert.deepEqual(errors,[]);
    console.log('PASS: stale snapshots, rules priority, disconnect, reconnect, keyboard close blackout, quiz confirmation, offline recovery and stalled authentication');
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
