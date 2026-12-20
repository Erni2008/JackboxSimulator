'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'../../web');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  try{
    const page=await browser.newPage({reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('http://game.test/**',async route=>{
      const file=path.join(root,new URL(route.request().url()).pathname);
      if(fs.existsSync(file))await route.fulfill({path:file});else await route.abort();
    });
    const css=fs.readFileSync(path.join(root,'index.html'),'utf8').match(/<link rel="stylesheet"[^>]+>/g);
    await page.setContent('<base href="http://game.test/">'+css.join('')+'<body></body>');
    await page.evaluate(()=>{window.faT=(ru,en)=>ru;window.hits=0;window.FA_SFX={souls(){hits++},tap(){hits++}}});
    await page.addScriptTag({path:path.join(root,'round-score.js')});
    const show=(id,big=false)=>page.evaluate(({id,big})=>{
      const rows=[{playerId:'me',name:big?'ОченьДлинныйНикИгрока':'Эрни',characterId:'pumpkin',earned:big?123456789:1250,total:big?2147483647:3700},
                  {playerId:'rival',earned:80,total:6400}];
      FA_ROUND_SCORE.event({payload:{selfId:'me',modeSummary:{id,mode:'forgotten',rows}}});
    },{id,big});
    for(const [width,height] of [[320,568],[390,844],[568,320],[844,390],[1366,768]]){
      await page.setViewportSize({width,height});
      for(const big of [false,true]){
        await show(width+'-'+big,big);
        await page.locator('.rs-portrait').waitFor();
        await page.evaluate(()=>document.fonts.ready);
        assert.equal(await page.locator('.rs-overall strong').innerText(),big?'1 / 2':'2 / 2');
        assert.equal(await page.locator('.rs-medal b').innerText(),'1');
        assert.equal((await page.locator('.rs-total b').innerText()).replace(/\s/g,''),big?'2147483647':'3700');
        if(process.env.ROOM_SHOTS)await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'score-'+width+'-'+big+'.jpg')});
        const bad=await page.evaluate(()=>Array.from(document.querySelectorAll('.rs-card,.rs-card p,.rs-amount span,.rs-total b,.rs-medal')).filter(n=>{
          const r=n.getBoundingClientRect();return r.left<0||r.right>innerWidth||r.top<0||r.bottom>innerHeight;
        }).map(n=>n.className||n.tagName));
        assert.deepEqual(bad,[],width+' '+big+' '+bad);
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('.round-score').count(),0);
      }
    }
    await page.emulateMedia({reducedMotion:'no-preference'});
    await show('early');await page.mouse.click(10,10);
    await page.waitForTimeout(1900);
    assert.equal(await page.evaluate(()=>hits),0);
    await show('normal');await show('normal');
    await page.waitForSelector('.round-score[aria-busy=false]');
    assert.equal(await page.evaluate(()=>hits),1);
    assert.equal(await page.locator('.round-score').count(),1);
    assert.deepEqual(errors,[]);
    console.log('PASS: round rank vs total, five viewports, large totals, early exit and duplicate events');
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
