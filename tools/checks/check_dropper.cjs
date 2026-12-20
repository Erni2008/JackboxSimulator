'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'../../web');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,
    args:['--enable-gpu','--ignore-gpu-blocklist',...(process.platform==='darwin'?['--use-angle=metal']:[])]});
  try{
    const page=await browser.newPage({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      const file=path.resolve(root,'.'+decodeURIComponent(url.pathname));
      if(url.host!=='game.test'||!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.abort();
      return route.fulfill({path:file});
    });
    await page.goto('http://game.test/race/index.html?map=5&char=pumpkin&lang=ru');
    await page.waitForFunction(()=>window.__race,null,{timeout:8000});
    await page.evaluate(()=>{const a=__race;a.renderer.setAnimationLoop(null);a.localStart=0;a.previous=5000;});
    assert(await page.evaluate(()=>{const a=__race;a.frame(a.previous+16);a.frame(a.previous+96000);return a.platform.visible&&a.course.depth===0&&document.querySelector("#dt").textContent==="1:30"}));
    await page.keyboard.press('Space');
    assert(await page.evaluate(()=>{const a=__race;a.frame(a.previous+16);return a.platform.position.y<0&&a.course.depth>0}));
    for(const [width,height] of [[844,390],[390,844],[1280,720]]){
      await page.setViewportSize({width,height});
      await page.waitForTimeout(100);
      await page.evaluate(()=>{const a=__race;a.course.depth=6;for(let i=0;i<4;i++)a.frame(a.previous+16);});
      if(process.env.ROOM_SHOTS)await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'drop-'+width+'.jpg')});
    }
    for(const sector of [0,1,2]){
      await page.goto('http://game.test/race/index.html?map=5&char=pumpkin&lang=ru&level='+(sector+1));
      await page.waitForFunction(()=>window.__race);
      await page.evaluate(()=>{const a=__race;a.renderer.setAnimationLoop(null);a.localStart=0;a.previous=5000;});
      for(const width of [844,390]){
        await page.setViewportSize({width,height:width===844?390:844});
        await page.waitForTimeout(70);
        const info=await page.evaluate(sector=>{
          const a=__race,c=a.course;
          c.cleared=sector*4;c.depth=sector*64+9;
          a.frame(a.previous+16);
          const gate=c.gates[c.cleared],portal=a.portals[c.cleared];
          return [a.sector,portal.children.length===(sector===0?4:3)&&portal.children[0].material.normalMap!=null&&gate.blocks.length>=9,
            a.portals.filter(p=>p.visible).length,a.renderer.info.render.calls];
        },sector);
        assert.deepEqual(info.slice(0,3),[sector,true,3]);
        assert(info[3]<40,'Unexpected draw count '+info[3]);
        if(process.env.ROOM_SHOTS)await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'shaft-'+sector+'-'+width+'.jpg')});
      }
    }
    await page.evaluate(()=>{
      const a=__race,c=a.course;
      c.depth=202;c.cleared=12;a.frame(a.previous+16);
    });
    if(process.env.ROOM_SHOTS)await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'pool.jpg')});
    await page.goto('http://game.test/race/index.html?map=5&char=pumpkin&lang=ru&level=1');
    await page.waitForFunction(()=>window.__race);
    await page.evaluate(()=>{const a=__race;a.renderer.setAnimationLoop(null);a.localStart=0;a.previous=5000;a.course.depth=6;});
    await page.setViewportSize({width:1280,height:720});
    const session=await page.context().newCDPSession(page);
    const touch=(type,x)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y:200,id:1}]:[]});
    await touch('touchStart',200);
    await touch('touchMove',150);
    assert(await page.evaluate(()=>{const a=__race;a.frame(a.previous+32);return a.course.x<0}));
    await touch('touchEnd');
    await page.evaluate(()=>{__race.course.x=0;});
    await page.keyboard.down('d');
    assert(await page.evaluate(()=>{const a=__race;a.frame(a.previous+40);return a.course.x>0}));
    await page.keyboard.up('d');
    const result=await page.evaluate(()=>{
      const a=__race,c=a.course;
      c.x=c.y=0;c.depth=14;c.speed=20;
      c.step(1/120,0,0);
      if(c.depth!==0||c.misses!==1)throw Error('Missing collision');
      for(let i=0;i<4000&&c.depth<207.7;i++){
        const g=c.gates[c.cleared];
        a.previous+=1000/120;
        c.step(1/120,((g?.x??0)-c.x)*5,((g?.y??0)-c.y)*5);
        if(c.cleared===6&&c.misses===1){
          c.x=0;c.y=0;c.depth=c.gates[6].depth-2;c.step(1/120,0,0);
          if(c.depth!==0||c.cleared!==0)throw Error('Classic restart');
        }
      }
      a.frame(a.previous+16);
      a.frame(a.previous+16);
      return [c.depth,c.cleared,c.misses];
    });
    assert.deepEqual(result,[208,12,2]);
    assert(await page.locator('#dend').isVisible());
    assert.equal(await page.locator('#dsummary span').count(),4);
    assert(await page.evaluate(()=>Number(localStorage.getItem('abyss.best.v1.1'))>7));
    await page.waitForTimeout(600);
    for(const [width,height] of [[1280,720],[320,568],[568,320]]){
      await page.setViewportSize({width,height});
      assert(await page.locator('#dend').evaluate(el=>el.scrollWidth<=el.clientWidth&&el.scrollHeight<=el.clientHeight));
      if(process.env.ROOM_SHOTS)await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'abyss-finish-'+width+'.jpg')});
    }
    await page.click('#drop-next');
    await page.waitForFunction(()=>window.__race?.course.level===2);
    await page.selectOption('#drop-level','3');
    await page.waitForFunction(()=>window.__race?.course.level===3);
    await page.evaluate(()=>{__race.course.depth=208;});
    await page.click('#again');
    await page.waitForFunction(()=>window.__race?.course.depth===0);
    assert.equal(await page.locator('#dend').isVisible(),false);
    await page.route('**/tex/**',route=>route.abort());
    await page.goto('http://game.test/race/index.html?map=5&char=pumpkin&lang=ru&practice=1');
    await page.waitForFunction(()=>window.__race?.course.practice);
    assert(await page.evaluate(()=>{
      const a=__race,c=a.course;
      c.depth=78;c.cleared=4;c.speed=34;c.step(1/120,0,0);
      return c.depth===64&&c.misses===1&&a.portals[0].children[0].material.map.isDataTexture;
    }));
    await page.evaluate(()=>{__race.course.depth=208;});
    await page.click('#again');
    await page.waitForFunction(()=>window.__race?.course.practice&&__race.course.depth===0);
    assert.deepEqual(errors,[]);
    console.log('PASS: 3 sizes, keyboard, impacts, full restart, obstacles and finish');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
