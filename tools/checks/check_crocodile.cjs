const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--mute-audio','--enable-gpu','--use-angle=metal']});
 try{
  const p=await browser.newPage({hasTouch:true});
  p.setDefaultTimeout(3000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>{Math.random=()=>.999});
  await p.goto((process.env.BASE||'http://127.0.0.1:18458')+'/crocodile/');
  await p.waitForSelector("#game.real canvas",{timeout:10000});
  const teeth=p.locator('#teeth button');
  for(const [width,height] of [[1280,800],[844,390],[320,568],[390,844]]){
   await p.setViewportSize({width,height});
   await p.waitForTimeout(100);
   if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/croc'+width+'.png'});
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight));
   assert.equal(await teeth.count(),8);
   assert(await teeth.evaluateAll(nodes=>nodes.every(el=>{
    const {x,y,width,height}=el.getBoundingClientRect();
    return width>=30&&height>=30&&document.elementFromPoint(x+width/2,y+height/2)===el;
   })));
  }
  for(let i=0;i<7;i++)await teeth.nth(i).tap();
  await p.waitForSelector('#result[open]');
  assert.match(await p.innerText('#title'),/Идеальная/);
  await p.tap('#again');
  await p.tap('#options');
  async function checkPaper(id){
    for(const [width,height] of [[320,568],[667,320],[390,844]]){
      await p.setViewportSize({width,height});
      await p.waitForTimeout(300);
      if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/'+id+width+'.png'});
      assert(await p.locator('#'+id).evaluate(el=>el.scrollHeight<=el.clientHeight+1),id+' overflow '+width);
    }
  }
  await checkPaper('settings');
  await p.tap('#choices button:nth-child(3)');
  await teeth.first().tap();
  assert.match(await p.innerText('#turn'),/2/);
  await teeth.last().tap();
  if(process.env.SHOTS){await p.waitForTimeout(330);await p.screenshot({path:process.env.SHOTS+"/bite.png"})}
  await p.waitForSelector('#result[open]');
  assert.match(await p.innerText('#title'),/игрок 2/);
  await checkPaper('result');
  await p.tap('#again');
  assert.equal(await p.locator('#teeth button:enabled').count(),8);
  assert.match(await p.innerText('#turn'),/2/);
  await p.evaluate(()=>{Math.random=()=>0});
  await p.tap('#reset');
  await teeth.first().tap();
  await p.waitForSelector('#result[open]');
  assert.match(await p.innerText('#detail'),/№ 1 /);
  await p.tap('#change');
  await p.tap('#choices button:first-child');
  await p.waitForSelector("#result",{state:"hidden"});
  assert.match(await p.innerText('#record'),/7/);
  await p.evaluate(()=>{
    const gl=document.querySelector('#game canvas').getContext('webgl2');
    window.lose=gl.getExtension('WEBGL_lose_context');
    window.lose.loseContext();
  });
  await p.waitForSelector('#game:not(.real) svg');
  await p.evaluate(()=>window.lose.restoreContext());
  await p.waitForSelector('#game.real canvas');
  assert.deepEqual(errors,[]);
  console.log('PASS layouts, touch, solo win, multiplayer bite, restart');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
