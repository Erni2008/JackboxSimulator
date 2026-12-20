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
    await page.evaluate(()=>{
      document.body.className='g-on';document.body.dataset.view='waiting';
      document.body.innerHTML='<main><section class="screen" id="waiting-screen"></section></main>';
      window.faT=(ru,en)=>ru;
      window.refreshLobby=()=>document.querySelector('#waiting-screen').dispatchEvent(new Event('lobbyupdate'));
      window.state={phase:'LOBBY',code:'K7M2QX',selfId:0,maxPlayers:8,hostConnected:true,players:
        ['pumpkin','skeleton','dracula','ghost','voodoo','plague_doctor','puppeteer','zombie'].map((characterId,id)=>({
          id,characterId,name:id?'ШирокоеИмя'+id:'ДлинноеИмя',connectionStatus:id===3?'OFFLINE':'ONLINE'
        }))};
    });
    await page.addScriptTag({path:path.join(root,'phone-stage.js')});
    await page.waitForSelector('.ps-guest',{timeout:2000});
    await page.evaluate(()=>document.fonts.ready);
    for(const [width,height] of [[320,568],[390,844],[568,320],[844,390],[1366,768]]){
      await page.setViewportSize({width,height});
      await page.waitForTimeout(100);
      const bad=await page.evaluate(()=>Array.from(document.querySelectorAll('.ps-guest,.ps-role,.ps-rostertitle span,#lobby-exit,.ps-top,.ps-statusbox,.ps-plate')).filter(n=>{
        const r=n.getBoundingClientRect();return r.left<0||r.right>innerWidth||r.top<0||r.bottom>innerHeight;
      }).map(n=>n.className+' '+Math.round(n.getBoundingClientRect().bottom)));
      if(process.env.ROOM_SHOTS)await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'lobby-'+width+'.jpg')});
      assert.deepEqual(bad,[],String(width));
    }
    await page.locator('.ps-guest.away').click();
    assert.equal(await page.locator('.ps-hint').textContent(),'ШирокоеИмя3 · Нет связи');
    await page.locator('.ps-guest.me').press('Enter');
    assert.equal(await page.locator('.ps-hint').textContent(),'ДлинноеИмя · На связи');
    await page.evaluate(()=>{window.firstGuest=document.querySelector('.ps-guest');state.hostConnected=false;refreshLobby();});
    await page.waitForSelector('.ps-lobby.offline',{timeout:1500});
    assert(await page.evaluate(()=>firstGuest===document.querySelector('.ps-guest')));
    assert.equal(await page.locator('.ps-guest.away').count(),1);
    const title=page.locator('.ps-rostertitle span');
    assert.equal(await title.textContent(),'На связи 7/8');
    await page.evaluate(()=>{state.players[3].connectionStatus='ONLINE';refreshLobby()});
    assert.equal(await title.textContent(),'На связи 8/8');
    assert(await page.evaluate(()=>firstGuest===document.querySelector('.ps-guest')));
    await page.setViewportSize({width:320,height:568});
    await page.evaluate(()=>{state.players.splice(2);refreshLobby()});
    assert.equal(await title.textContent(),'На связи 2/2 · Свободно 6');
    assert.equal(await page.locator('.ps-guest.empty').count(),2);
    await page.evaluate(()=>{state.phase='STARTING';refreshLobby()});
    assert.equal(await page.locator('.ps-status span').textContent(),'Шоу начинается');
    assert.deepEqual(errors,[]);
    console.log('PASS: full lobby on five viewports, offline seat, retained portraits on host reconnect');
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
