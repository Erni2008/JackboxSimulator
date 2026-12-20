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
    await page.evaluate(()=>{window.faT=(ru,en)=>window.english?en:ru});
    await page.addScriptTag({path:path.join(root,'mode-rules.js')});
    const modes=['questions','cards','boxes','final-second','impostor','breach','forgotten','rare-minds','cage'];
    let tested=0;
    for(const [width,height] of [[320,568],[390,844],[568,320],[844,390],[1366,768]]){
      await page.setViewportSize({width,height});
      for(const english of [false,true])for(const mode of modes){
        const result=await page.evaluate(async({english,mode})=>{
          window.english=english;
          FA_MODE_RULES.show(mode);
          const card=document.querySelector('.mr-card');
          await card.querySelector('.mr-emblem').decode();
          await document.fonts.ready;
          const bad=Array.from(card.querySelectorAll('header,ol,button,.mr-title')).filter(node=>{
            const r=node.getBoundingClientRect();
            return r.x<0||r.right>innerWidth||r.y<0||r.bottom>innerHeight||node.scrollWidth>node.clientWidth+1;
          });
          return {bad:bad.map(n=>n.className||n.tagName),overflow:card.querySelector('ol').scrollHeight-card.querySelector('ol').clientHeight};
        },{english,mode});
        if(process.env.ROOM_SHOTS&&!english&&mode==='rare-minds')await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'rules-'+width+'.jpg')});
        assert.deepEqual(result.bad,[],JSON.stringify({mode,width,english,result}));
        if(result.overflow>1)console.log('scroll',mode,width,english,result.overflow);
        tested++;
      }
    }
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.mode-rules').count(),0);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.evaluate(()=>{FA_MODE_RULES.show('cards');FA_MODE_RULES.show('boxes')});
    assert.equal(await page.locator('.mode-rules').count(),1);
    await page.locator('.mr-card button').click();
    await page.locator('.mode-rules').waitFor({state:'detached',timeout:1200});
    assert.deepEqual(errors,[]);
    console.log('PASS:',tested,'rule layouts, Escape, replacement and close');
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
