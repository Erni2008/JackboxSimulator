'use strict';
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const path=require('node:path');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  try{
    const modes=['cards','cursed','fsec','question','impostor','final','suspicion','breach','rm','tod','room'];
    for(const width of [320,1366]){
      const page=await browser.newPage({viewport:{width,height:720},hasTouch:width===320,reducedMotion:'no-preference'});
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.setContent(modes.map(id=>'<section class="screen" hidden id="'+id+'-screen"><button style="width:160px;height:60px">Test</button></section>').join(''));
      await page.addScriptTag({path:path.resolve(__dirname,'../../web/action-motion.js')});
      const layers=page.locator('.fa-action-glint');
      for(const id of modes){
        const screen=page.locator('#'+id+'-screen');
        await screen.evaluate(s=>s.hidden=false);
        const button=screen.locator('button');
        if(width===320)await button.tap();else await button.click();
        assert.equal(await layers.count(),1,id);
        assert.equal(await layers.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
        await screen.evaluate(s=>s.hidden=true);
        assert.equal(await layers.count(),0,'Hidden phase must clear all glints');
      }
      await page.evaluate(()=>{
        const s=document.querySelector('#cards-screen');s.hidden=false;
        for(let i=0;i<30;i++)s.firstChild.click();
      });
      assert((await layers.count())<=3);
      await page.waitForTimeout(600);
      assert.equal(await layers.count(),0);
      for(const flag of ['effects','reducedMotion']){
        await page.evaluate(flag=>{
          document.body.dataset[flag]=String(flag==='reducedMotion');
          document.querySelector('#cards-screen button').click();
          delete document.body.dataset[flag];
        },flag);
        assert.equal(await layers.count(),0);
      }
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.locator('#cards-screen button').click();
      assert.equal(await layers.count(),0);
      assert.deepEqual(errors,[]);
      await page.close();
    }
    console.log('PASS: 11 game screens, mouse/touch, single activation, cleanup, limits and reduced motion');
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
