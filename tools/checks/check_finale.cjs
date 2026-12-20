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
    for(const lang of ['ru','en']){
      await page.goto('http://game.test/?lang='+lang);
      for(const complete of [true,false]){
        await page.evaluate(complete=>{
          const players=['pumpkin','skeleton','dracula','ghost','voodoo','puppeteer','zombie','plague_doctor']
            .map((characterId,i)=>({id:String(i),characterId,name:i?'Guest '+i:'ОченьДлинныйНикИгрока',score:i<2?1000:500-i}));
          state={phase:'GAME_FINISHED',code:'K7M2QX',finishReason:complete?'COMPLETED':'HOST_UNRESPONSIVE',selfId:'0',players};
          render();render();
        },complete);
        const title=await page.locator('#finale-title').textContent();
        assert.equal(title,lang==='ru'?(complete?'Шоу окончено':'Шоу прервано'):(complete?'End of the show':'Show interrupted'));
        await page.evaluate(async()=>{await document.fonts.ready;await document.querySelector('#finale-actor').decode()});
        assert(await page.locator('#final-score').isHidden());
        assert(await page.locator('#final-standings').isHidden());
        for(const [width,height] of [[320,568],[390,844],[568,320],[844,390],[1366,768]]){
          await page.setViewportSize({width,height});
          await page.waitForTimeout(70);
          if(process.env.ROOM_SHOTS)await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'finale-'+lang+'-'+complete+width+'.jpg')});
          const bad=await page.evaluate(()=>Array.from(document.querySelectorAll('.finale-copy,#finale-actor,#finale-title,#finish-message')).filter(node=>{
            const r=node.getBoundingClientRect();
            return !r.width||r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight||node.scrollWidth>node.clientWidth+1;
          }).map(node=>node.id||node.className));
          assert.deepEqual(bad,[],JSON.stringify({lang,width,complete,bad}));
        }
      }
    }
    const actor=page.locator('#finale-actor');
    assert.equal(await actor.evaluate(n=>n.getAnimations().length),0);
    await page.emulateMedia({reducedMotion:'no-preference'});
    assert(await page.evaluate(()=>{
      document.body.dataset.reducedMotion='false';
      document.body.dataset.effects='true';
      const node=document.getElementById('finale-actor');
      const first=node.getAnimations()[0];
      render();
      return !!first&&node.getAnimations()[0]===first;
    }));
    await page.evaluate(()=>{state.players[0].characterId='missing';render()});
    assert.equal(await actor.getAttribute('src'),'/ui/join/skull.png');
    await actor.evaluate(n=>n.decode());
    assert.deepEqual(errors,[]);
    console.log('PASS: 20 finale layouts, tied scores stay hidden, both reasons and languages');
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
