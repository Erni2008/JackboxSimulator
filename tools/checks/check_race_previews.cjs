'use strict';
// Run against the same built web/race/ assets served by a static or room server.
// BASE=http://127.0.0.1:18458 node tools/checks/check_race_previews.cjs
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=(process.env.BASE||'http://127.0.0.1:18458')+'/race/?lang=ru';
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,
    args:['--enable-gpu','--ignore-gpu-blocklist',...(process.platform==='darwin'?['--use-angle=metal']:[])]});
  try {
    const page=await browser.newPage({viewport:{width:844,height:390}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',r=>{if(r.status()>=400)errors.push(r.url())});
    await page.goto(base);
    const lanes=page.locator('#lanes select:not(#challenge) option');
    assert.equal(await lanes.count(),34);
    assert.equal(await page.locator('#roster img[src^="gallery/"]').count(),8);
    await page.click('#inspect-runner');
    await page.waitForSelector('#cast footer button:last-child:enabled');
    await page.keyboard.press('Escape');
    for(let i=1;i<=33;i++){
      const map=1+(i-1)%4;
      const skin='abc'[(i-1)%3];
      await page.goto(base+'&char=pumpkin&seed=631&map='+map+'&skin='+skin+'&t='+i);
      await page.waitForFunction(()=>window.__race?.me,null,{timeout:30000});
      const result=await page.evaluate(()=>{
        const game=window.__race;
        document.getElementById('intro-skip').click();
        const hero=game.looks.get(game.me).root;
        return [game.course.map,game.course.only,!!hero.getObjectByName('kneeL') && !!hero.getObjectByName('Ribbed rind'),!!game.firelight];
      });
      assert.equal(result[0],map);
      assert(result[1]&&result[2]&&result[3],'Incomplete preview '+i);
      assert.deepEqual(errors,[]);
      console.log('PASS',i,result[1],map,skin);
    }
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
