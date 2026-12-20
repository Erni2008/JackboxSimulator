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
    await page.goto('http://game.test/race/index.html?char=pumpkin&map='+Number(process.env.MAP||1));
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
      r.inX=.5;step();
      if(Math.abs(r.vx-4.1)>1e-6)throw Error('Analog precision lost');
      r.inX=1;r.inZ=1;step();
      if(Math.abs(Math.hypot(r.vx,r.vz)-8.2)>1e-6)throw Error('Diagonal speed');
      r.inX=r.inZ=0;step();
      r.stun=.1;r.vx=-6;r.inX=1;step();
      if(r.vx>-5.9)throw Error('Knockback cancelled');
      r.stun=0;r.inX=0;step();
      return {start,reverse,stop};
    });
    console.log('Physics ticks at 120 Hz',timings);
    assert.deepEqual(timings,{start:1,reverse:1,stop:1});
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
    await page.evaluate(()=>{
      const a=window.__race,r=a.me;
      a.sync(1/60);
      a.camTarget.set(0,40,120);
      a.course.respawn(r);
      a.sync(1/60);
      if(Math.abs(a.camTarget.z-r.z)>.001||Math.abs(a.camTarget.y-r.y)>.001)throw Error('Camera trailing respawn');
      const original=a.blockMeshes;
      const source=[...original.values()].find(m=>Array.isArray(m.material));
      if(!source)throw Error('Missing course geometry');
      const walls=[];
      a.blockMeshes=new Map();
      for(const depth of [2,4]){
        const wall=source.clone(false);
        wall.geometry=source.geometry.clone();
        wall.geometry.center();
        wall.geometry.computeBoundingBox();
        const {max}=wall.geometry.boundingBox;
        wall.scale.set(2/max.x,2/max.y,.15/max.z);
        wall.rotation.set(0,0,0);
        wall.position.set(r.x,r.y+1.1,r.z-depth);
        wall.visible=wall.userData.cameraWall=true;
        walls.push([wall,wall.material]);
        a.blockMeshes.set({z0:r.z-depth-.2,z1:r.z-depth+.2},wall);
      }
      a.camera.position.set(r.x,r.y+1.1,r.z-6);
      a.clearSightline(r,1/60);
      for(const [wall,original] of walls){
        if(wall.material===original||wall.material.some(m=>m.depthWrite||m.opacity>.2))throw Error('Wall hides runner');
      }
      a.camera.position.z=r.z+6;
      for(let i=0;i<20;i++)a.clearSightline(r,1/60);
      for(const [wall,original] of walls){
        if(wall.material!==original||a.faded.has(wall))throw Error('Wall not restored');
        wall.geometry.dispose();
      }
      a.blockMeshes=original;
    });
    await page.evaluate(()=>{
      const a=window.__race,r=a.me;
      r.stun=r.safe=0;r.ground=null;r.y=a.course.spawnY(r.z)+1.7;r.vy=-2;
      a.sync(1/60);
      const disc=a.blobs.get(r);
      if(!disc.visible||disc.material.map!==a.landingMap)throw Error('Missing local landing guide');
      a.clock=6;
      for(let i=0;i<20;i++){
        a.sync(1/60);
        if(i>=17)a.renderer.render(a.scene,a.camera);
      }
      const projected=disc.position.clone().project(a.camera);
      if(Math.abs(projected.x)>.95||Math.abs(projected.y)>.95)throw Error('Jump guide outside safe area');
      a.hudUpdate();
    });
    if(process.env.ROOM_SHOTS)await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'landing-'+(process.env.MAP||1)+'.jpg')});
    await page.evaluate(()=>{
      const a=window.__race,r=a.me;
      r.ground=a.course.surfaceBelow(r.x,r.y,r.z);
      a.updateShadow(r);
      if(a.blobs.get(r).material.map!==a.shadowMap)throw Error('Guide remained on ground');
    });
    const network=await page.evaluate(()=>{
      const a=window.__race;
      let server=2000;
      a.net={serverNow:()=>server,startAt:0,spectator:false};
      a.clock=5.5;
      a.last=1000;
      a.netTick=a.hudUpdate=a.sync=()=>{};
      a.headless=true;
      a.hudT=0;
      a.keys.add('KeyW');
      const times=[];
      // A slow frame followed by a fast one, then a small backwards clock correction.
      let elapsed=0;
      for(const dt of [50,10,16,16,16,16]){
        elapsed+=dt;
        server+=dt;
        if(elapsed===76)server-=40;
        a.frame(1000+elapsed);
        times.push(a.clock);
      }
      return times;
    });
    assert(network[0]<=5.551&&network[0]>=5.541,JSON.stringify(network));
    assert(network.every((v,i)=>!i||v>network[i-1]),JSON.stringify(network));
    assert.deepEqual(errors,[]);
    console.log('PASS: movement, jump on first step, key repeat, multitouch, slide-off, cancel, blur, respawn camera, stacked walls and network clock jitter');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
