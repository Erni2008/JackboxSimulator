import {dressRunner} from './runner-art';
import {ripple} from './scarves';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {DropCourse,COUNT,END,POOL,TERMINAL,inPool,HEIGHT} from './drop-course';
import {makeGate,buildValley,terrain,sectors,cloudDeck,landing,landmarks} from './drop-art';
import {RaceSound} from './sound';
import {t} from './i18n';
import type {RaceApp} from './race';

const el=(id:string)=>document.getElementById(id)!;
function write(id:string,value:string){
  const node=el(id);
  if(node.textContent!==value)node.textContent=value;
}
const gold=0xffac41, mint=0x65ffe3;

export class Dropper {
  course:DropCourse;
  snd=new RaceSound();
  scene=new THREE.Scene();
  camera=new THREE.PerspectiveCamera(60,1,.1,95);
  renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
  private avatar=new THREE.Group();
  private cast=new Map<string,THREE.Group>();
  private keyLight=new THREE.PointLight(0xffedda,9,40,1.7);
  private rows=new Map<string,HTMLButtonElement>();
  private slice=new THREE.Plane(new THREE.Vector3(0,0,-1),0);
  private portals:THREE.Group[]=[];
  private lookX=0;private lookY=0;
  private sector=-1;
  private titles=[t('Зелёный каньон','Green Canyon'),t('Каменная спираль','Stone Spiral'),t('Ледяной разлом','Ice Rift')];
  private levelUrl(level:number){
    const query=new URLSearchParams(location.search);
    query.set('map','5');query.set('char',this.character);query.set('level',String(level));
    return '?'+query.toString();
  }
  private clouds!:THREE.Mesh;
  private skies=sectors.map(s=>new THREE.Color(s.fog));
  private impact=0;
  private feedback=0;
  private finishSeconds=0;
  private streaks!:THREE.LineSegments<THREE.BufferGeometry,THREE.LineBasicMaterial>;
  private reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  private lastX=0;
  private platform=new THREE.Group();
  private waterTime={value:0};
  private jump=false;
  private deepest=0;
  private topSpeed=0;
  private cursor=new THREE.Mesh(new THREE.RingGeometry(.68,.81,32),new THREE.MeshBasicMaterial({color:0xffffff,depthTest:false,transparent:true}));
  private arrow=new THREE.Mesh(new THREE.CircleGeometry(.21,3),new THREE.MeshBasicMaterial({color:0xffe6b2,depthTest:false,transparent:true}));
  private keys=new Set<string>();
  private pointer=-1;
  private dragX=0; private dragY=0;
  private previous=0; private localStart=0; private nextReport=0;
  private waiting=false;
  private done=false; private followed=''; private lastCount=-1;
  private reports:Record<string,number[]>={};
  private run:any;
  surv={pending:null,apply:(run:any)=>{this.run=run;}};
  private hud=document.createElement('section');
  constructor(private host:HTMLElement,private character:string,private skin:string,private net?:RaceApp['net']){
    const query=new URLSearchParams(location.search);
    const requested=Number(query.get('level'));
    const level=net?0:[1,2,3].includes(requested)?requested:1;
    this.course=new DropCourse(net?.seed??[0,4731,28813,70347][level],!net&&query.has('practice'),level);
    document.body.classList.add('dropping');
    this.hud.id='drop';
    this.hud.innerHTML=`<header><b><svg aria-hidden="true" width="25" height="22" viewBox="0 0 26 22" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M1 2l12 9L25 2M5 13l8 6 8-6"/></svg>${t('БЕЗДНА','ABYSS')}</b><span id="dg"></span><strong id="dt"></strong></header>
      <div id="dpath" aria-hidden="true">${this.course.gates.map(()=>'<i></i>').join('')}</div>
      <div id="dzone"></div><div id="dcombo"></div><div id="dnote" role="status"></div><footer><span id="dname"></span><div id="dtrack"><i></i></div><span id="ddepth"></span></footer>
      <div id="dend" hidden><h2></h2><div id="dsummary"></div><ol></ol></div>`;
    document.body.append(this.hud);
    if(!net){
      const select=document.createElement('select');
      select.id='drop-level';
      select.setAttribute('aria-label',t('Уровень','Level'));
      this.titles.forEach((name,i)=>select.add(new Option((i+1)+' / 3  ·  '+name,String(i+1))));
      select.value=String(level);
      select.onchange=()=>location.assign(this.levelUrl(Number(select.value)));
      select.onkeydown=e=>e.stopPropagation();
      select.onblur=()=>this.keys.clear();
      el('dzone').before(select);
    }
    if(net?.spectator){
      const board=document.createElement('aside');
      this.hud.append(board);
      net.roster.forEach((p,i)=>{
        const button=document.createElement('button');
        button.type='button';
        button.textContent=(i+1)+' · '+p.name;
        button.onclick=()=>{this.followed=this.followed===p.id?'':p.id;};
        board.append(button);this.rows.set(p.id,button);
      });
    }
    this.host.append(this.renderer.domElement);
    const resize=()=>{
      this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));
      this.renderer.setSize(innerWidth,innerHeight);
      this.camera.aspect=innerWidth/innerHeight;
      this.camera.updateProjectionMatrix();
    };
    resize();addEventListener('resize',resize);
    this.controls();
  }

  private controls(){
    const canvas=this.renderer.domElement;
    let ox=0,oy=0;
    const reset=()=>{this.jump=false;this.keys.clear();this.pointer=-1;this.dragX=this.dragY=0;};
    addEventListener('blur',reset);
    document.addEventListener('visibilitychange',reset);
    addEventListener('keydown',e=>{
      if(e.code.startsWith('Arrow'))e.preventDefault();
      this.keys.add(e.code);
      if(e.code==='Space'&&!e.repeat)this.jump=true;
      if(this.net?.spectator&&/^Digit[1-8]$/.test(e.code))this.followed=this.net.roster[Number(e.code.slice(5))-1]?.id||'';
      if(e.code==='Digit0')this.followed='';
      if(!e.repeat)this.snd.unlock();
    });
    addEventListener('keyup',e=>this.keys.delete(e.code));
    canvas.onpointerdown=e=>{
      if(this.pointer!==-1||e.button!==0)return;
      this.snd.unlock();
      this.jump=true;this.pointer=e.pointerId;canvas.setPointerCapture(e.pointerId);ox=e.clientX;oy=e.clientY;
    };
    canvas.onpointermove=e=>{
      if(e.pointerType==='mouse'&&this.pointer===-1){
        this.lookX=e.clientX/innerWidth-.5;
        this.lookY=e.clientY/innerHeight-.5;
      }
      if(e.pointerId!==this.pointer)return;
      const dx=e.clientX-ox,dy=e.clientY-oy;
      const distance=Math.hypot(dx,dy);
      const radius=e.pointerType==='touch'?28:34;
      const strength=Math.min(1,Math.max(0,(distance-1.5)/(radius-1.5)));
      const scale=strength/Math.max(1,distance);
      this.dragX=dx*scale;this.dragY=dy*scale;
      if(distance>radius){
        ox=e.clientX-this.dragX*radius;oy=e.clientY-this.dragY*radius;
      }
    };
    canvas.onlostpointercapture=canvas.onpointerup=canvas.onpointercancel=e=>{
      if(e.pointerId===this.pointer){this.pointer=-1;this.dragX=this.dragY=0;}
    };
  }

  async load(progress:(f:number)=>void){
    this.scene.background=new THREE.Color(0x110e1b);
    this.clouds=cloudDeck(this.scene.background);
    this.scene.add(this.clouds);
    this.scene.fog=new THREE.Fog(0x180f20,7,48);
    const skyLight=new THREE.HemisphereLight(0xfff6e8,0x9cadcf,1.85);
    skyLight.position.set(0,0,1);this.scene.add(skyLight);
    this.scene.add(this.camera,this.keyLight);
    const rim=new THREE.DirectionalLight(0xfff0de,2.25);
    rim.position.set(1,2,4);this.scene.add(rim);
    progress(.08);
    const palettes=await terrain(this.renderer,this.course.level);
    progress(.38);
    buildValley(this.scene,palettes,this.course.level);
    landmarks(this.scene,palettes,this.course.level,this.waterTime);
    const sandstone=palettes[this.course.level?this.course.level-1:2][0].clone();
    sandstone.vertexColors=false;
    const trim=new THREE.MeshStandardMaterial({color:0xb88c56,roughness:.48,metalness:.32});
    this.renderer.localClippingEnabled=true;
    for(const mat of palettes.flat())mat.clippingPlanes=[this.slice];
    for(const g of this.course.gates){
      const portal=makeGate(g,palettes[this.course.level?this.course.level-1:g.sector],this.course.gates[g.index-1]);
      this.portals.push(portal);
      this.scene.add(portal);
    }
    const dust:number[]=[];
    for(let i=0;i<148;i++){
      const a=i*2.39996,r=3.8+(i%17)*.115,x=r*Math.cos(a),y=r*Math.sin(a),z=-i%38;
      dust.push(x,y,z,x,y,z-.14-(i%6)*.09);
    }
    const particles=new THREE.BufferGeometry();
    particles.setAttribute('position',new THREE.Float32BufferAttribute(dust,3));
    this.streaks=new THREE.LineSegments(particles,new THREE.LineBasicMaterial({
      color:0xffe6c1,transparent:true,opacity:.46,depthWrite:false,blending:THREE.AdditiveBlending
    }));
    this.streaks.visible=!this.reduced;
    this.scene.add(this.streaks);
    this.cursor.renderOrder=5;
    this.arrow.renderOrder=6;
    this.scene.add(this.arrow,this.cursor,this.avatar);
    const ledge=new THREE.Mesh(new THREE.CylinderGeometry(3.1,2.9,.65,36).rotateX(Math.PI/2),sandstone);
    ledge.position.set(0,-3.45,-.325);
    const lip=new THREE.Mesh(new THREE.TorusGeometry(3.07,.034,8,64),trim);
    lip.position.set(0,-3.45,0);
    this.platform.add(ledge,lip);
    this.scene.add(this.platform);
    landing(this.scene,sandstone,POOL,END);
    const exit=new THREE.Mesh(new THREE.CircleGeometry(POOL,80),new THREE.ShaderMaterial({
      uniforms:{time:this.waterTime},
      vertexShader:`varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec2 v;uniform float time;
        void main(){
          vec2 p=v*6.;
          float t=time*.78;
          p+=.11*vec2(sin(p.y*3.+t),cos(p.x*3.1-t));
          float a=sin(dot(p,vec2(4.,2.))+t)+sin(dot(p,vec2(-3.,6.))-1.4*t);
          float b=cos(p.y*8.+a+t)+sin(p.x*7.+a-t);
          float shore=.5-length(v-.5);
          float caustic=pow(max(0.,1.-abs(a+b*.44)),5.);
          float foam=1.-smoothstep(.006,.044,shore+.008*b);
          vec3 color=mix(vec3(.015,.18,.34),vec3(.12,.86,.82),.25+.08*b+.17*caustic+.47*exp(-7.*shore));
          color+=vec3(.7,.93,1.)*pow(max(0.,b*.5),9.);
          gl_FragColor=vec4(mix(color,vec3(.8,1.,1.),foam),1.);
        }`
    }));
    exit.position.z=-END;this.scene.add(exit);
    progress(.6);
    const characters=this.net?.spectator?[...new Set(this.net.roster.map(p=>p.char))]:this.course.practice?[this.character]:[];
    await Promise.all(characters.map(async character=>{
      try{
      const model=await new GLTFLoader().loadAsync('chars/'+this.skin+'/'+character+'.glb');
      const body=model.scene;
      dressRunner(body,character,!this.net?.spectator,model.animations);
      body.rotation.x=.82;body.position.z=-.62;body.position.y=-.55;
      body.scale.setScalar(1.28);
      body.visible=false;
      this.cast.set(character,body);
      this.avatar.add(body);
      const mixer=new THREE.AnimationMixer(body);
      const clip=model.animations.find(c=>c.name==='jump');
      if(clip)mixer.clipAction(clip).play();
      body.userData.mixer=mixer;
    }catch{
        const body=new THREE.Group();
        body.add(new THREE.Mesh(new THREE.IcosahedronGeometry(.55),new THREE.MeshStandardMaterial({color:gold})));
        body.visible=false;this.cast.set(character,body);this.avatar.add(body);
      }
    }));
    progress(1);
  }
  remote(data:Record<string,number[]>){
    this.reports=data||{};
    for(const [id,row] of this.rows){
      const report=this.reports[id];
      row.dataset.depth=report?.[7]?'✓':Math.floor(report?.[2]||0)+t(' м',' m');
    }
  }
  start(){
    this.waiting=!this.net&&!this.course.practice;
    this.localStart=performance.now()+(this.waiting?0:4000);
    this.renderer.setAnimationLoop(time=>this.frame(time));
  }
  private frame(time:number){
    const dt=this.previous?Math.min(.1,(time-this.previous)/1000):0;
    this.previous=time;
    const c=this.course,n=this.net;
    if(this.waiting){
      if(this.jump||c.depth>0||this.dragX||this.dragY||
        ['KeyW','KeyS','KeyA','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].some(code=>this.keys.has(code))){
        this.waiting=false;
        this.localStart=time-dt*1000;
      }else this.localStart=time;
    }
    const elapsed=n?(n.serverNow()-n.startAt)/1000:(time-this.localStart)/1000;
    const left=Math.max(0,Math.ceil((this.run?.limitMs??90000)/1000-elapsed));
    if(this.run?.ended||(!n&&(left===0||c.depth===END))){this.end();return;}
    const spectator=n?.spectator;
    const before=c.cleared,misses=c.misses;
    if(spectator){
      const order=n.roster.slice().sort((a,b)=>(this.reports[b.id]?.[2]||0)-(this.reports[a.id]?.[2]||0));
      const target=order.find(p=>p.id===this.followed)??order.find(p=>!this.reports[p.id]?.[7])??order[0];
      if(target){
        this.character=target.char;
        for(const [id,row] of this.rows)row.classList.toggle('watching',id===target.id);
        write('dname',target.name);
        const v=this.reports[target.id];
        if(v){
          const k=Math.abs(c.depth-v[2])>5?1:1-Math.exp(-14*dt);
          c.x+=(v[0]-c.x)*k;c.y+=(v[1]-c.y)*k;c.depth+=(v[2]-c.depth)*k;
          c.cleared=Math.min(COUNT,Math.max(0,Math.floor(v[6])));c.misses=v[9];
        }
      }
    }else if(elapsed>=0&&left>0){
      const key=(a:string,b:string)=>Number(this.keys.has(a)||this.keys.has(b));
      const dx=this.dragX+key('KeyD','ArrowRight')-key('KeyA','ArrowLeft');
      const dy=this.dragY+key('KeyS','ArrowDown')-key('KeyW','ArrowUp');
      const launch=c.depth>0||c.pause>0||this.jump||dx!==0||dy!==0||c.practice;
      this.jump=false;
      if(launch)for(let remaining=dt;remaining>0;remaining-=1/120)c.step(Math.min(remaining,1/120),dx,dy);
      if(n&&(time>=this.nextReport||before!==c.cleared||misses!==c.misses||c.depth===END&&!this.done)){
        n.send([c.x,c.y,c.depth,0,2,c.checkpoint,c.cleared,Number(c.depth===END),elapsed,c.misses]);
        this.nextReport=time+150;
        this.done=c.depth===END;
      }
    }
    if(!spectator)write('dname',t('Удары ','Hits ')+c.misses);
    if(!spectator){
      if(c.depth===END&&!this.finishSeconds){
        this.finishSeconds=elapsed;
        this.snd.splash();
        this.hud.classList.add('splash');
      }
      this.feedback=Math.max(0,this.feedback-dt);
      if(c.misses!==misses){
        this.feedback=0;
        this.snd.hit(0);
        navigator.vibrate?.(25);
      }else if(c.cleared>before){
        if(c.practice&&(c.cleared===4||c.cleared===8))this.snd.checkpoint();
        else this.snd.diveGate(c.streak);
        this.feedback=c.practice&&c.streak ? .64 : 0;
        if(c.streak)write('dcombo',t('В центр!','Bullseye!')+(c.streak>1?' ×'+c.streak:''));
      }
      el('dcombo').classList.toggle('show',this.feedback>0);
    }
    const count=Math.ceil(-elapsed);
    if(!this.waiting&&count>=0&&count<=3&&count!==this.lastCount){this.snd.countdown(count===0);this.lastCount=count;}
    const note=elapsed<0?(spectator?t('Следим за лидером','Following leader'):
      t('Облетай острова и попади в воду · свайп или WASD','Dodge islands and land in water · drag or WASD'))+' · '+count:
      c.depth===END?t('Финиш! Ждём остальных','Finished! Waiting for others'):
      c.pause>0?t('Удар! Возврат','Hit! Resetting'):
      !spectator&&!c.practice&&!c.depth?(matchMedia('(pointer:coarse)').matches?t('Коснись и веди пальцем к воде','Touch and drag toward the water'):t('Пробел · прыжок     WASD · к воде','Space · jump     WASD · steer to water')):
      c.practice&&(c.cleared===4||c.cleared===8)&&c.depth-c.cleared*16<7?t('Чекпоинт','Checkpoint'):'';
    if(el('dnote').textContent!==note)el('dnote').textContent=note;
    write('dg',!spectator?Math.round(c.speed)+t(' м/с',' m/s'):c.cleared+' / '+COUNT);
    const seconds=Math.min(90,left);
    write('dt',Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'));
    el('dt').classList.toggle('urgent',seconds<=10);
    el('dtrack').firstElementChild!.setAttribute('style','transform:scaleX('+c.depth/END+')');
    write('ddepth',Math.floor(c.depth)+' / '+END+t(' м',' m'));
    const zone=c.level?c.level-1:c.checkpoint;
    const choosing=c.level>0&&c.depth===0&&!c.pause;
    if(c.level)el('drop-level').hidden=!choosing;
    el('dzone').hidden=choosing;
    const sky=this.scene.background as THREE.Color;
    const transition=c.level?1:Math.min(1,Math.max(0,(c.depth-zone*64)/12));
    sky.copy(this.skies[Math.max(0,zone-1)]).lerp(this.skies[zone],transition*transition*(3-2*transition));
    this.scene.fog!.color.copy(sky);
    if(zone!==this.sector){
      this.sector=zone;
      const palette=sectors[zone];
      this.hud.style.setProperty('--sector','#'+palette.light.toString(16).padStart(6,'0'));
      write('dzone',c.level?c.level+' / 3  ·  '+this.titles[zone]:[t('I  ·  Кроны','I  ·  Canopy'),t('II  ·  Руины','II  ·  Ruins'),t('III  ·  Геода','III  ·  Geode')][zone]);
    }
    if(c.misses!==misses)this.impact=.38;
    this.impact=Math.max(0,this.impact-dt);
    this.hud.classList.toggle('impact',this.impact>0);
    const first=!spectator&&!c.practice;
    for(let i=0;i<this.portals.length;i++){
      const portal=this.portals[i];
      el('dpath').children[i].classList.toggle('passed',i<c.cleared);
      portal.visible=i<c.cleared+3&&(i>=c.cleared||(first&&i===c.cleared-1&&c.depth<c.gates[i].depth+HEIGHT));
    }
    this.slice.constant=(first?HEIGHT:.05)-c.depth;
    const rush=this.reduced?0:c.speed/TERMINAL;
    this.streaks.scale.z=1+rush;
    this.streaks.material.opacity=.16+.55*rush;
    const depth=c.depth;
    this.platform.visible=first&&depth<(this.reduced?0.001:.45);
    this.platform.position.y=-depth*10;
    this.deepest=Math.max(this.deepest,depth);
    this.topSpeed=Math.max(this.topSpeed,c.speed);
    this.waterTime.value=this.reduced?0:time*.001;
    const back=first?1.65:13/Math.min(1,this.camera.aspect);
    const fov=first?Math.min(122,84+6*rush+Math.max(0,1-this.camera.aspect)*50):60;
    if(this.camera.fov!==fov){
      this.camera.fov=fov;this.camera.updateProjectionMatrix();
    }
    this.camera.position.set(first?c.x:0,first?-c.y:0,back-depth);
    const peek=first&&!depth&&!this.reduced;
    if(peek&&this.pointer!==-1){
      this.lookX=this.dragX*.5;
      this.lookY=this.dragY*.5;
    }
    const follow=1-Math.exp(-18*dt);
    this.camera.rotation.x+=((peek?.26-this.lookY*.65:0)-this.camera.rotation.x)*follow;
    this.camera.rotation.y+=((peek?-this.lookX*.85:0)-this.camera.rotation.y)*follow;
    this.clouds.position.z=this.camera.position.z-84;
    this.avatar.position.set(c.x,-c.y,-depth);
    const banking=Math.max(-.55,Math.min(.55,(this.lastX-c.x)*.055/Math.max(.008,dt)));
    this.avatar.rotation.z+=((this.reduced?0:banking)-this.avatar.rotation.z)*(1-Math.exp(-11*dt));
    this.lastX=c.x;
    this.streaks.position.z=back-depth+(depth%19);
    for(const [id,body] of this.cast){
      body.visible=id===this.character;
      if(body.visible){
        body.userData.mixer?.update(dt);
        if(!this.reduced)ripple(body,time*.001,Math.min(9,c.speed*.4),banking);
      }
    }
    this.keyLight.position.set(c.x*.5,c.y*-.5,4-depth);
    const g=c.gates[c.cleared];
    this.cursor.visible=depth<END&&(!first||depth>0);
    const aligned=g?g.fits(c.x,c.y,depth):inPool(c.x,c.y);
    this.hud.classList.toggle('aligned',aligned);
    this.arrow.visible=false;
    if(this.cursor.visible){
      const target=g?g.threat(depth):END;
      this.cursor.position.set(c.x,-c.y,-target+.38);
      const scale=(back+target-depth)/back;
      this.cursor.scale.setScalar(first?scale*.045:scale);
      const dx=(g?.x??0)-c.x,dy=c.y-(g?.y??0);
      this.cursor.material.color.setHex(first?0xffffff:aligned?mint:0xff6047);
      if(!aligned&&!first){
        const angle=Math.atan2(dy,dx);
        this.arrow.visible=true;
        this.arrow.rotation.z=angle;
        this.arrow.scale.setScalar(scale);
        this.arrow.position.copy(this.cursor.position);
        this.arrow.position.x+=Math.cos(angle)*scale*1.14;
        this.arrow.position.y+=Math.sin(angle)*scale*1.14;
      }
    }
    this.renderer.render(this.scene,this.camera);
  }
  private end(){
    this.renderer.setAnimationLoop(null);
    const panel=el('dend');panel.hidden=false;
    this.hud.classList.add('finished');
    const won=this.net?['SAVED','GHOST_FINISHED'].includes(this.run?.players?.[this.net.selfId]?.status):this.course.depth===END;
    panel.querySelector('h2')!.textContent=this.net?.spectator?t('Итоги спуска','Dive results'):won?t('Точное приземление','Splashdown'):t('Время вышло','Time’s up');
    if(!this.net?.spectator){
      const summary=el('dsummary');
      const c=this.course;
      const stats=c.practice?[
        [t('В центр','Bullseyes'),c.perfect+' / '+c.cleared],
        [t('Лучшая серия','Best streak'),'×'+c.best],
        [t('Удары','Hits'),String(c.misses)]
      ]:[
        [t('Рекорд глубины','Best depth'),Math.floor(this.deepest)+t(' м',' m')],
        [t('Макс. скорость','Top speed'),Math.round(this.topSpeed)+t(' м/с',' m/s')],
        [t('Удары','Hits'),String(c.misses)]
      ];
      if(this.finishSeconds)stats.push([t('Время','Time'),this.finishSeconds.toFixed(2)+t(' с',' s')]);
      for(const [name,value] of stats){
        const stat=document.createElement('span'),number=document.createElement('b');
        number.textContent=value;stat.append(number,name);summary.append(stat);
      }
    }
    const list=panel.querySelector('ol')!;
    if(this.net){
      const scores=this.run.players;
      for(const p of this.net.roster.slice().sort((a,b)=>(scores[a.id]?.place||99)-(scores[b.id]?.place||99))){
        const row=document.createElement('li');
        row.textContent=(scores[p.id]?.place||'—')+'  ·  '+p.name;
        list.append(row);
      }
    }else list.textContent=t('Пройдено участков ','Sections cleared ')+this.course.cleared+' / '+COUNT;
    if(!this.net&&won&&this.finishSeconds){
      const label=document.createElement('small');
      label.textContent=this.titles[this.course.level-1];
      try{
        const key='abyss.best.v1.'+this.course.level+(this.course.practice?'.practice':'');
        const record=Number(localStorage.getItem(key));
        if(!record||record>this.finishSeconds){
          localStorage.setItem(key,String(this.finishSeconds));
          label.textContent+=t('  ·  Личный рекорд','  ·  Personal best');
        }else label.textContent+=t('  ·  Рекорд ','  ·  Best ')+record.toFixed(2)+t(' с',' s');
      }catch{}
      panel.prepend(label);
    }
    if(!this.net&&won){
      const current=this.course.level;
      if(current<3){
        const next=document.createElement('button');
        next.id='drop-next';
        next.textContent=t('Дальше · ','Next · ')+this.titles[current];
        next.onclick=()=>location.assign(this.levelUrl(current+1));
        panel.append(next);
      }else panel.querySelector('h2')!.textContent=t('Финальный спуск пройден!','Final dive complete!');
    }
    this.snd.finish(won);
    if(!this.net||this.net.spectator){
      const again=el('again');again.textContent=this.net?t('В лобби','Lobby'):t('Ещё раз','Play again');
      panel.append(again);
    }
  }
}
