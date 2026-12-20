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
    const panel=page.locator('#disconnected-screen');
    assert.equal(await panel.getAttribute('data-signal'),'connecting',errors.join('\n'));
    await page.evaluate(()=>{retries=6;window.socket.close()});
    assert.equal(await panel.getAttribute('data-signal'),'waiting');
    for(const phase of ['waiting','manual']){
      if(phase==='manual')await page.evaluate(()=>{connect();retries=12;window.socket.close()});
      assert.equal(await panel.getAttribute('data-signal'),phase);
      for(const [width,height] of [[320,568],[390,844],[568,320],[844,390],[1366,768]]){
        await page.setViewportSize({width,height});
        await page.waitForTimeout(80);
        if(process.env.ROOM_SHOTS)await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'signal-'+phase+width+'.jpg')});
        const r=await page.locator('#retry').boundingBox();
        assert(r&&r.y>=0&&r.y+r.height<=height&&r.x>=0&&r.x+r.width<=width,JSON.stringify({phase,width,r}));
      }
    }
    const before=await page.evaluate(()=>attempts);
    await page.click('#retry',{timeout:2000});
    assert.equal(await page.evaluate(()=>attempts),before+1);
    assert.equal(await panel.getAttribute('data-signal'),'connecting');
    assert.equal(await page.locator('#reconnect-countdown').textContent(),'');
    assert.deepEqual(errors,[]);
    console.log('PASS: connecting, retry delay, manual recovery and five viewport sizes');
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
