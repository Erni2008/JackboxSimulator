'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'../../server/build/resources/main/web');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  try{
    const page=await browser.newPage({reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.stack||e.message));
    await page.route('**/*',async route=>{
      const name=new URL(route.request().url()).pathname;
      const file=path.join(root,name==='/'?'index.html':name);
      if(fs.existsSync(file)&&fs.statSync(file).isFile())await route.fulfill({path:file});else await route.abort();
    });
    await page.addInitScript(()=>{
      sessionStorage.setItem('finalanswer-session',JSON.stringify({code:'K7M2QX',token:'fixture'}));
      localStorage.setItem('finalanswer-lang','ru');
      window.attempts=0;
      window.WebSocket=class{
        static OPEN=1;
        readyState=1;
        sent=[];
        send(data){this.sent.push(JSON.parse(data))}
        constructor(){window.socket=this;attempts++}
        close(){this.onclose?.({code:1006})}
      };
    });
    await page.goto('http://game.test/');
    await page.evaluate(()=>{
      const now=Date.now();
      const base={roomId:'fixture',code:'K7M2QX',name:'Room',selfId:'self',maxPlayers:8,
        players:[{id:'self',name:'Test',characterId:'pumpkin',connectionStatus:'ONLINE'}],
        serverTime:now,hostConnected:true,phase:'LOBBY'};
      window.deliver=(type,revision,summaryId,extra={})=>{
        const modeSummary=summaryId?{id:summaryId,mode:'cards',at:now,rows:[{playerId:'self',earned:150,total:450}]}:null;
        handle({type,payload:{...base,revision,modeSummary,...extra}});
      };
      deliver('AUTHENTICATED',1);
    });

    await page.evaluate(()=>{
      const start=Date.now();
      deliver('STATE',2,null,{gameId:'test',phase:'ANSWERING',questionNumber:3,questionCount:10,
        answeringStartedAt:start,deadline:start+60000,serverTime:start,
        question:{id:'q',text:'Какой из этих городов был столицей Российской империи в начале XX века?',answers:['Великий Новгород','Санкт-Петербург','Нижний Новгород','Екатеринбург']}});
    });
    async function visible(selector,count){
      const boxes=await page.locator(selector).evaluateAll(nodes=>nodes.map(n=>{
        const r=n.getBoundingClientRect();
        return r.width>0&&r.height>0&&r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&(n.matches('.g-ring,.pd-hero')||n.scrollWidth<=n.clientWidth+1);
      }));
      assert.deepEqual(boxes,Array(count).fill(true),selector+' '+page.viewportSize().width);
    }
    for(const [width,height] of [[320,568],[568,320],[390,844],[1366,768]]){
      await page.setViewportSize({width,height});
      await page.waitForTimeout(150);
      await visible('#answers button',4);
      await visible('#question-text,.g-ring',2);
      if(process.env.ROOM_SHOTS)await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'quiz-'+width+'.jpg')});
    }
    await page.setViewportSize({width:568,height:320});
    await page.evaluate(()=>handle({type:'STATE',payload:{...state,deadline:state.serverTime+4900}}));
    assert.equal(await page.locator('.g-ring b').textContent(),'5');
    assert.equal(await page.locator('body').getAttribute('data-urgent'),'true');
    await page.locator('#answers button').nth(1).click();
    await visible('#answer-status',1);
    await visible('#answers button',4);
    await page.evaluate(()=>handle({type:'ANSWER_ACCEPTED',payload:{...state,revision:3,hasSubmittedAnswer:true,currentAnswer:1}}));
    assert.equal(await page.locator('body').getAttribute('data-urgent'),'false');
    for(const [width,height] of [[568,320],[320,568],[1366,768]]){
      await page.setViewportSize({width,height});
      await visible('#answer-receipt,#answer-receipt-value',2);
      assert.equal(await page.locator('#answers').isVisible(),false);
      if(process.env.ROOM_SHOTS)await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'locked-'+width+'.jpg')});
    }
    await page.evaluate(()=>{
      window.quiz={...state,phase:'REVEALING',questionNumber:4,currentAnswer:0,
        question:{...state.question,id:'next',answers:['Северный Ледовитый океан и его окраинные моря','B','C','D']}};
      handle({type:'AUTHENTICATED',payload:{...quiz,revision:4}});
    });
    assert.equal(await page.locator('.pd-body').evaluate(n=>getComputedStyle(n).animationName),'none');
    const answer=page.locator('.pd-ans b');
    assert.equal(await answer.textContent(),'01 · Северный Ледовитый океан и его окраинные моря');
    for(const [width,height] of [[320,568],[568,320],[390,844],[844,390],[1366,768]]){
      await page.setViewportSize({width,height});
      await visible('.pd-head,.pd-hero,.pd-plate,.pd-ans,.pd-wait',5);
      if(process.env.ROOM_SHOTS)await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'reveal-'+width+'.jpg')});
    }
    await page.evaluate(()=>handle({type:'STATE',payload:{...quiz,revision:5,phase:'RESULTS',results:[{playerId:'self',selectedAnswer:-1,answeredInTime:false}]}}));
    assert.equal(await answer.textContent(),'—');
    await page.evaluate(()=>handle({type:'STATE',payload:{...quiz,revision:6,phase:'QUESTION_PRESENTATION',hasSubmittedAnswer:false,currentAnswer:-1}}));
    assert.equal(await page.locator('#pd').isVisible(),false);
    assert.equal(await page.locator('.g-ring b').textContent(),'—');
    await page.evaluate(()=>{
      handle({type:'STATE',payload:{...quiz,revision:7}});
      handle({type:'ROOM_CLOSED',payload:{reason:'HOST_CLOSED_ROOM'}});
    });
    assert.equal(await page.locator('#pd').isVisible(),false);
    assert(await page.locator('#join-screen').isVisible());
    const bank=['ru','en'].flatMap(language=>{
      const file=path.resolve(__dirname,'../../shared/src/main/resources/questions',language+'.json');
      return JSON.parse(fs.readFileSync(file,'utf8')).questions.map(({id,text,answers})=>({id,text,answers,language}));
    });
    await page.reload();
    await page.evaluate(()=>document.fonts.ready);
    const failures=[];
    for(const [width,height] of [[320,568],[568,320],[667,375],[390,844],[844,390],[1366,768]]){
      await page.setViewportSize({width,height});
      for(const question of bank){
        const bad=await page.evaluate(async question=>{
          const start=Date.now();
          handle({type:'AUTHENTICATED',payload:{roomId:'fixture',code:'K7M2QX',selfId:'self',
            players:[{id:'self',name:'Test',characterId:'pumpkin',connectionStatus:'ONLINE'}],
            revision:1,gameId:question.language,language:question.language,phase:'ANSWERING',
            questionNumber:1,questionCount:12,question,serverTime:start,answeringStartedAt:start,deadline:start+60000}});
          await new Promise(requestAnimationFrame);
          await document.fonts.ready;
          return [...document.querySelectorAll('#question-text,#answers button,.g-ring')].some(n=>{
            const r=n.getBoundingClientRect();
            return !r.width||r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1||
              (n.matches('button')&&(r.height<44||n.scrollWidth>n.clientWidth+1));
          });
        },question);
        if(bad)failures.push([width,question.language,question.id]);
        if(process.env.ROOM_SHOTS&&question.id==='light-year'&&question.language==='ru')
          await page.screenshot({path:path.join(process.env.ROOM_SHOTS,'long-'+width+'.jpg')});
      }
    }
    assert.deepEqual(failures,[]);
    const sent=()=>page.evaluate(()=>socket.sent.filter(m=>m.type==='SUBMIT_ANSWER').map(m=>m.payload.answerIndex));
    await visible('#answers .number',4);
    await page.keyboard.press('Control+1');
    await page.keyboard.press('Shift+2');
    await page.keyboard.press('5');
    assert.deepEqual(await sent(),[]);
    await page.keyboard.down('3');
    await page.keyboard.press('1');
    assert.deepEqual(await sent(),[2]);
    await page.evaluate(()=>handle({type:'STATE',payload:{...state,revision:2,questionNumber:2}}));
    await page.keyboard.down('3');
    await page.keyboard.up('3');
    assert.deepEqual(await sent(),[2]);
    await page.keyboard.press('4');
    assert.deepEqual(await sent(),[2,3]);
    assert.deepEqual(errors,[]);
    console.log('PASS: quiz controls, submission and verified receipt');
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
