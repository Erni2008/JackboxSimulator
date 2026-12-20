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
    for(const [width,height] of [[844,390],[390,844],[1280,720]]){
      await page.setViewportSize({width,height});
      await page.waitForTimeout(100);
      await page.evaluate(()=>{const a=__race;a.course.depth=6;for(let i=0;i<4;i++)a.frame(a.previous+16);});
      if(process.env.ROOM_SHOTS)await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'drop-'+width+'.jpg')});
    }
    for(const sector of [0,1,2]){
      for(const width of [844,390]){
        await page.setViewportSize({width,height:width===844?390:844});
        await page.waitForTimeout(70);
        const info=await page.evaluate(sector=>{
          const a=__race,c=a.course;
          c.cleared=sector*4;c.depth=sector*64+9;
          a.frame(a.previous+16);
          const gate=c.gates[c.cleared],portal=a.portals[c.cleared];
          return [a.sector,portal.position.x===gate.x&&portal.position.y===-gate.y&&portal.rotation.z===-gate.angle,
            a.portals.filter(p=>p.visible).length,a.renderer.info.render.calls];
        },sector);
        assert.deepEqual(info.slice(0,3),[sector,true,3]);
        assert(info[3]<40,'Unexpected draw count '+info[3]);
        if(process.env.ROOM_SHOTS)await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'shaft-'+sector+'-'+width+'.jpg')});
      }
    }
    await page.evaluate(()=>{__race.course.cleared=0;__race.course.depth=6;});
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
      c.x=c.y=0;c.depth=15.99;c.gates[0].x=3;
      c.step(1/120,0,0);
      if(c.depth!==0||c.misses!==1)throw Error('Missing collision');
      for(let i=0;i<4000&&c.depth<207.84;i++){
        const g=c.gates[c.cleared];
        c.step(1/120,g?(g.x-c.x)*5:0,g?(g.y-c.y)*5:0);
        if(c.cleared===6&&c.misses===1){
          c.x=5.5;c.y=5.5;c.depth=c.gates[6].depth-.01;c.step(1/120,0,0);
          if(c.depth!==64||c.cleared!==4)throw Error('Lost checkpoint');
        }
      }
      a.frame(a.previous+16);
      a.frame(a.previous+16);
      return [c.depth,c.cleared,c.misses];
    });
    assert.deepEqual(result,[208,12,2]);
    assert(await page.locator('#dend').isVisible());
    assert.equal(await page.locator('#dsummary span').count(),4);
    if(process.env.ROOM_SHOTS)await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'abyss-finish.jpg')});
    await page.click('#again');
    await page.waitForFunction(()=>window.__race?.course.depth===0);
    assert.equal(await page.locator('#dend').isVisible(),false);
    assert.deepEqual(errors,[]);
    console.log('PASS: 3 sizes, keyboard, impacts, checkpoint, all 12 gates and finish');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
