'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const web=path.resolve(__dirname,'../../web');
const read=file=>fs.readFileSync(path.join(web,file),'utf8');

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  try{
    const page=await browser.newPage({reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('http://room.test/**',route=>{
      const file=new URL(route.request().url()).pathname.slice(1);
      return route.fulfill({path:path.join(web,file)});
    });
    const section=read('index.html').match(/<section id="room-screen"[\s\S]*?<\/section>/)[0];
    await page.setContent('<base href="http://room.test/"><style>*{box-sizing:border-box}body,p{margin:0}'+read('forgotten-room.css')+'</style><body data-view="room">'+section.replace(' hidden',''));
    await page.addScriptTag({content:read('forgotten-room.js')});
    await page.evaluate(()=>{
      window.faT=(ru,en)=>ru;
      document.documentElement.requestFullscreen=undefined;
      const room={sessionId:'test',phase:'ANSWER_PHASE',seats:['me'],phaseStartedAt:0,phaseEndsAt:30000,
        guessLimit:5,background:'room_01.png',places:[{id:'desk',surface:'DESK',x:.45,y:.6}],
        objects:[{slot:'desk',id:'clock',name:'Часы',size:'LARGE'}]};
      window.controller=createForgottenRoomController({getState:()=>({selfId:'me',forgottenRoom:room}),
        isAuthenticated:()=>true,now:()=>10000,send:()=>{throw Error('Unexpected send')}});
      controller.render();
    });
    await page.evaluate(()=>Promise.all(Array.from(document.images,i=>i.decode())));
    for(const [width,height] of [[320,568],[390,844],[768,820],[844,390],[1366,768],[1920,800]]){
      await page.setViewportSize({width,height});
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      const layout=await page.evaluate(()=>{
        const rect=s=>document.querySelector(s).getBoundingClientRect();
        const stage=rect('.fr-stage'),view=rect('.fr-view');
        return {ratio:stage.width/stage.height,clear:stage.top>=rect('.fr-hud').bottom-1&&stage.bottom<=rect('.fr-dock').top+1,
          fits:rect('#room-send').bottom<=innerHeight&&document.documentElement.scrollWidth<=innerWidth,
          rail:document.querySelector('#room-track').hidden===(stage.width<=view.width+.5)};
      });
      assert(Math.abs(layout.ratio-16/9)<.003&&layout.clear&&layout.fits&&layout.rail,JSON.stringify({width,layout}));
      await page.locator('.room-obj').click();
      assert.equal(await page.locator('#room-count').textContent(),'1 / 5');
      if(process.env.ROOM_SHOTS)await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'room-'+width+'.jpg')});
      await page.locator('.room-obj').click();
      assert.equal(await page.locator('#room-count').textContent(),'0 / 5');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS: six room layouts, aspect ratio, scroll rail, mark and unmark');
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
