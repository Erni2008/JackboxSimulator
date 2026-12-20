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
    await page.evaluate(html=>{
      document.body.dataset.view='join';
      document.body.className='g-on';
      document.body.innerHTML='<main>'+html+'</main>';
      window.faT=(ru,en)=>ru;
      window.submits=0;
      document.querySelector('form').onsubmit=e=>{e.preventDefault();submits++};
    },fs.readFileSync(path.join(root,'index.html'),'utf8').match(/<section id="join-screen"[\s\S]*?<\/section>/)[0]);
    await page.addScriptTag({path:path.join(root,'phone-join.js')});
    await page.evaluate(()=>document.fonts.ready);
    for(const [width,height] of [[320,568],[390,844],[844,390],[1366,768],[390,380],[568,320]]){
      await page.setViewportSize({width,height});
      await page.waitForTimeout(100);
      const geometry=await page.evaluate(()=>['.pj-logo','.pj-panel','#join-button'].map(s=>{
        const r=document.querySelector(s).getBoundingClientRect();return [r.x,r.top,r.right,r.bottom].map(Math.round);
      }));
      for(const [x,y,right,bottom] of geometry){
        assert(x>=0&&y>=0&&right<=width&&bottom<=height,JSON.stringify({width,height,geometry}));
      }
      if(process.env.ROOM_SHOTS)await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'join-'+width+'-'+height+'.jpg')});
    }
    const code=page.locator('#room-code');
    await code.fill('ABCDIO');
    await page.waitForTimeout(150);
    assert.equal(await page.locator('.pj-cells .bad').count(),2);
    assert(await code.evaluate(n=>document.activeElement===n));
    await code.fill('K7M2QX');
    await page.waitForFunction(()=>document.activeElement.id==='nickname');
    await page.fill('#nickname','Эрни');
    assert.equal(await page.locator('.pj-count').textContent(),'4/10');
    assert.equal(await page.locator('#pj.ready').count(),1);
    await code.focus();
    await code.evaluate(n=>n.setSelectionRange(2,3));
    await page.waitForSelector('.pj-cells span:nth-child(3).cur',{timeout:1500});
    await page.keyboard.type('R');
    assert.equal(await code.inputValue(),'K7R2QX');
    await page.click('.pj-pass-toggle');
    await page.fill('#password','test');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(()=>submits),1);
    for(const [width,height] of [[320,568],[390,380],[844,390],[568,320]]){
      await page.setViewportSize({width,height});
      await page.waitForTimeout(70);
      const button=await page.locator('#join-button').boundingBox();
      assert(button.y+button.height<=height,JSON.stringify({button,width,height}));
      if(process.env.ROOM_SHOTS)await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'entry-'+width+'.jpg')});
    }
    assert.deepEqual(errors,[]);
    console.log('PASS: six viewports, code editing, invalid symbols, password entry and one submit');
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
