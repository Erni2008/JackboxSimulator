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
    await page.goto('http://game.test/race/index.html?char=pumpkin&map=1');
    await page.waitForFunction(()=>window.__race,null,{timeout:60000});
    // Advance the actual runner in fixed steps, independent of GPU or CI load.
    const timings=await page.evaluate(()=>{
      const a=window.__race,r=a.me;
      a.renderer.setAnimationLoop(null);
      a.introSkipped=true;
      document.body.classList.remove('intro-on');
      document.getElementById('intro').hidden=true;
      const step=()=>{a.course.step(1/120);a.course.move(r,1/120)};
      for(let i=0;i<120;i++)step();
      if(!r.ground)throw Error('Missing start platform');
      const until=done=>{let n=0;while(!done()&&n<60){step();n++}return n};
      r.inZ=1;
      const start=until(()=>r.vz>=8.2);
      r.inZ=-1;
      const reverse=until(()=>r.vz<=-8.2);
      r.inZ=0;
      const stop=until(()=>r.vz===0);
      return {start,reverse,stop};
    });
    console.log('Physics ticks at 120 Hz',timings);
    assert.deepEqual(timings,{start:6,reverse:10,stop:5});
    const read=()=>page.evaluate(()=>{
      const a=window.__race;a.readInput();
      return [a.me.inZ,a.me.holdJump,a.me.jump,document.querySelector('#jump').classList.contains('down')];
    });
    await page.keyboard.down('w');
    await page.keyboard.down('Space');
    assert.deepEqual(await read(),[1,true,true,false]);
    await page.evaluate(()=>{window.__race.me.jump=false});
    await page.keyboard.down('Space');
    assert.deepEqual(await read(),[1,true,false,false]);
    await page.keyboard.up('Space');await page.keyboard.up('w');
    const session=await page.context().newCDPSession(page);
    const touch=(type,...touchPoints)=>session.send('Input.dispatchTouchEvent',{type,touchPoints});
    const stick={id:1,x:110,y:290},move={...stick,y:250},jump={id:2,x:770,y:310};
    await touch('touchStart',stick);
    await touch('touchMove',move);
    await touch('touchStart',move,jump);
    assert.deepEqual(await read(),[1,true,true,true]);
    assert(await page.evaluate(()=>{
      const a=window.__race;
      a.course.move(a.me,1/120);
      return a.me.vy>0&&!a.me.ground&&!a.me.jump;
    }));
    await touch('touchMove',move,{...jump,x:530});
    await touch('touchEnd',{...jump,x:530});
    assert.deepEqual(await read(),[1,false,false,false]);
    await touch('touchCancel');
    await page.keyboard.down('w');
    await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
    assert.deepEqual(await read(),[0,false,false,false]);
    assert.deepEqual(errors,[]);
    console.log('PASS: movement, jump on first step, key repeat, multitouch, slide-off, cancel and blur');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
