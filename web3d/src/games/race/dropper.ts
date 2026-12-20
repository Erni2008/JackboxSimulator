import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {DropCourse,COUNT,END} from './drop-course';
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
  private keyLight=new THREE.PointLight(0xffbf84,95,40,1.7);
  private rows=new Map<string,HTMLButtonElement>();
  private gateParts:THREE.BufferGeometry[]=[];
  private rings:THREE.LineLoop[]=[];
  private cursor=new THREE.Mesh(new THREE.RingGeometry(.68,.81,32),new THREE.MeshBasicMaterial({color:0xffffff,depthTest:false,transparent:true}));
  private arrow=new THREE.Mesh(new THREE.CircleGeometry(.21,3),new THREE.MeshBasicMaterial({color:0xffe6b2,depthTest:false,transparent:true}));
  private keys=new Set<string>();
  private pointer=-1;
  private dragX=0; private dragY=0;
  private previous=0; private localStart=0; private nextReport=0;
  private done=false; private followed=''; private lastCount=-1;
  private reports:Record<string,number[]>={};
  private run:any;
  surv={pending:null,apply:(run:any)=>{this.run=run;}};
  private hud=document.createElement('section');
  constructor(private host:HTMLElement,private character:string,private skin:string,private net?:RaceApp['net']){
    this.course=new DropCourse(net?.seed??Math.floor(Math.random()*1e8));
    document.body.classList.add('dropping');
    this.hud.id='drop';
    this.hud.innerHTML=`<header><b>${t('БЕЗДНА','ABYSS')}</b><span id="dg"></span><strong id="dt"></strong></header>
      <div id="dpath">${this.course.gates.map(()=>'<i></i>').join('')}</div>
      <div id="dnote" role="status"></div><footer><span id="dname"></span><span id="ddepth"></span></footer>
      <div id="dend" hidden><h2></h2><ol></ol></div>`;
    document.body.append(this.hud);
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
    const reset=()=>{this.keys.clear();this.pointer=-1;this.dragX=this.dragY=0;};
    addEventListener('blur',reset);
    document.addEventListener('visibilitychange',reset);
    addEventListener('keydown',e=>{
      if(e.code.startsWith('Arrow'))e.preventDefault();
      this.keys.add(e.code);
      if(this.net?.spectator&&/^Digit[1-8]$/.test(e.code))this.followed=this.net.roster[Number(e.code.slice(5))-1]?.id||'';
      if(e.code==='Digit0')this.followed='';
      if(!e.repeat)this.snd.unlock();
    });
    addEventListener('keyup',e=>this.keys.delete(e.code));
    canvas.onpointerdown=e=>{
      if(this.pointer!==-1||e.button!==0)return;
      this.snd.unlock();
      this.pointer=e.pointerId;canvas.setPointerCapture(e.pointerId);ox=e.clientX;oy=e.clientY;
    };
    canvas.onpointermove=e=>{
      if(e.pointerId!==this.pointer)return;
      const dx=e.clientX-ox,dy=e.clientY-oy,k=1/Math.max(34,Math.hypot(dx,dy));
      this.dragX=dx*k;this.dragY=dy*k;
      ox=e.clientX-this.dragX*34;oy=e.clientY-this.dragY*34;
    };
    canvas.onlostpointercapture=canvas.onpointerup=canvas.onpointercancel=e=>{
      if(e.pointerId===this.pointer){this.pointer=-1;this.dragX=this.dragY=0;}
    };
  }

  async load(progress:(f:number)=>void){
    this.scene.background=new THREE.Color(0x110e1b);
    this.scene.fog=new THREE.FogExp2(0x180f20,.022);
    this.scene.add(new THREE.HemisphereLight(0xffebce,0x899cff,1.5));
    this.scene.add(this.camera,this.keyLight);
    const rim=new THREE.DirectionalLight(0xffead5,1.35);
    rim.position.set(1,2,4);this.scene.add(rim);
    const texture=(name:string)=>{
      const map=new THREE.TextureLoader().load('tex/'+name+'/diffuse.jpg');
      map.colorSpace=THREE.SRGBColorSpace;map.wrapS=map.wrapT=THREE.RepeatWrapping;
      return map;
    };
    const brick=texture('castle_brick_07');brick.repeat.set(3,44);
    const walls=new THREE.MeshStandardMaterial({map:brick,side:THREE.DoubleSide});
    for(let i=0;i<4;i++){
      const wall=new THREE.Mesh(new THREE.PlaneGeometry(12,END+40),walls);
      wall.rotation.x=Math.PI/2;wall.position.set(0,6,-END/2);
      wall.rotateOnWorldAxis(new THREE.Vector3(0,0,1),i*Math.PI/2);
      wall.position.applyAxisAngle(new THREE.Vector3(0,0,1),i*Math.PI/2);
      this.scene.add(wall);
    }
    const steel:THREE.BufferGeometry[]=[], lights:THREE.BufferGeometry[]=[];
    const box=(list:THREE.BufferGeometry[],x:number,y:number,d:number,w:number,h:number,l:number)=>{
      list.push(new THREE.BoxGeometry(w,h,l).translate(x,y,-d));
    };
    for(const x of [-5.7,5.7])for(const y of [-5.7,5.7]){
      box(steel,x,y,END/2,.52,.52,END+35);
      for(let d=-8;d<END;d+=4)box(lights,x*.965,y*.965,d,.22,.22,1.5);
    }
    const braces:THREE.BufferGeometry[]=[];
    for(let d=-8;d<END;d+=8)for(const sign of [-1,1]){
      box(braces,0,sign*5.91,d,12,.2,.4);
      box(braces,sign*5.91,0,d,.2,12,.4);
      for(const pos of [-3,3]){
        box(lights,pos,sign*5.78,d,1,.12,.19);
        box(lights,sign*5.78,pos,d,.12,1,.19);
      }
    }
    this.scene.add(new THREE.Mesh(mergeGeometries(braces),new THREE.MeshStandardMaterial({color:0x372b34})));
    const frameSteel=steel.splice(0),frameLights=lights.splice(0);
    for(const g of this.course.gates){
      const x=g.x,y=-g.y,d=g.depth,r=g.half;
      for(const sign of [-1,1]){
        const w=6-sign*x-r,h=6-sign*y-r;
        box(steel,sign*(6-w/2),0,d,w,12,.48);
        box(steel,x,sign*(6-h/2),d,2*r,h,.48);
        box(lights,x+sign*r,y,d-.26,.11,2*r,.06);
        box(lights,x,y+sign*r,d-.26,2*r,.11,.06);
      }
      const line=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(
        [[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>new THREE.Vector3(x+a*(r+.18),y+b*(r+.18),-d+.31))
      ),new THREE.LineBasicMaterial({color:mint}));
      this.rings.push(line);this.scene.add(line);
    }
    const metal=texture('rusty_metal_02');metal.repeat.set(2,2);
    const rust=new THREE.MeshStandardMaterial({map:metal,color:0xe9c5ad});
    const glow=new THREE.MeshBasicMaterial({color:gold});
    this.scene.add(new THREE.Mesh(mergeGeometries(frameSteel),rust),new THREE.Mesh(mergeGeometries(frameLights),glow));
    this.gateParts=[mergeGeometries(steel),mergeGeometries(lights)];
    this.scene.add(new THREE.Mesh(this.gateParts[0],rust),new THREE.Mesh(this.gateParts[1],glow));
    this.cursor.renderOrder=5;
    this.arrow.renderOrder=6;
    this.scene.add(this.arrow,this.cursor,this.avatar);
    const exit=new THREE.Mesh(new THREE.CircleGeometry(5.9,48),new THREE.MeshBasicMaterial({color:mint}));
    exit.position.z=-END;this.scene.add(exit);
    progress(.6);
    const characters=this.net?.spectator?[...new Set(this.net.roster.map(p=>p.char))]:[this.character];
    await Promise.all(characters.map(async character=>{
      try{
      const model=await new GLTFLoader().loadAsync('chars/'+this.skin+'/'+character+'.glb');
      const body=model.scene;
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
    this.localStart=performance.now()+4000;
    this.renderer.setAnimationLoop(time=>this.frame(time));
  }
  private frame(time:number){
    const dt=this.previous?Math.min(.1,(time-this.previous)/1000):0;
    this.previous=time;
    const c=this.course,n=this.net;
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
      for(let remaining=dt;remaining>0;remaining-=1/120)c.step(Math.min(remaining,1/120),dx,dy);
      if(n&&(time>=this.nextReport||before!==c.cleared||misses!==c.misses||c.depth===END&&!this.done)){
        n.send([c.x,c.y,c.depth,0,2,c.checkpoint,c.cleared,Number(c.depth===END),elapsed,c.misses]);
        this.nextReport=time+150;
        this.done=c.depth===END;
      }
    }
    if(!spectator)write('dname',t('Удары ','Hits ')+c.misses);
    if(c.misses!==misses){this.snd.hit(0);navigator.vibrate?.(25);}
    else if(c.cleared>before)this.snd.checkpoint();
    const count=Math.ceil(-elapsed);
    if(count>=0&&count<=3&&count!==this.lastCount){this.snd.countdown(count===0);this.lastCount=count;}
    const note=elapsed<0?(spectator?t('Следим за лидером','Following leader'):
      t('Лети в проёмы · веди пальцем или WASD','Aim for gaps · drag or WASD'))+' · '+count:
      c.depth===END?t('Финиш! Ждём остальных','Finished! Waiting for others'):
      c.pause>0?t('Удар! Возврат','Hit! Resetting'):c.cleared&&c.cleared%4===0&&c.depth-c.cleared*16<7?t('Чекпоинт','Checkpoint'):'';
    if(el('dnote').textContent!==note)el('dnote').textContent=note;
    write('dg',c.cleared+' / '+COUNT);
    write('dt',Math.min(90,left)+t(' с','s'));
    write('ddepth',Math.floor(c.depth)+' / '+END+t(' м',' m'));
    this.rings.forEach((ring,i)=>{
      ring.visible=i===c.cleared;
      el('dpath').children[i].classList.toggle('passed',i<c.cleared);
    });
    // Exclude the plates between the chase camera and the diver.
    for(const part of this.gateParts){
      const offset=part.index!.count/COUNT*c.cleared;
      part.setDrawRange(offset,part.index!.count-offset);
    }
    const depth=c.depth;
    const back=13/Math.min(1,this.camera.aspect);
    this.camera.position.set(0,0,back-depth);
    this.avatar.position.set(c.x,-c.y,-depth);
    this.avatar.rotation.z=-c.x*.07;
    for(const [id,body] of this.cast){
      body.visible=id===this.character;
      if(body.visible)body.userData.mixer?.update(dt);
    }
    this.keyLight.position.set(c.x*.5,c.y*-.5,4-depth);
    const g=c.gates[c.cleared];
    this.cursor.visible=!!g;
    this.arrow.visible=false;
    if(g){
      this.cursor.position.set(c.x,-c.y,-g.depth+.38);
      const scale=(back+g.depth-depth)/back;
      this.cursor.scale.setScalar(scale);
      const dx=g.x-c.x,dy=c.y-g.y;
      const aligned=Math.max(Math.abs(dx),Math.abs(dy))<=g.half-.32;
      this.cursor.material.color.setHex(aligned?mint:0xff6047);
      if(!aligned){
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
    const won=this.net?['SAVED','GHOST_FINISHED'].includes(this.run?.players?.[this.net.selfId]?.status):this.course.depth===END;
    panel.querySelector('h2')!.textContent=this.net?.spectator?t('Итоги спуска','Dive results'):won?t('Ты выбрался!','You escaped!'):t('Время вышло','Time’s up');
    const list=panel.querySelector('ol')!;
    if(this.net){
      const scores=this.run.players;
      for(const p of this.net.roster.slice().sort((a,b)=>(scores[a.id]?.place||99)-(scores[b.id]?.place||99))){
        const row=document.createElement('li');
        row.textContent=(scores[p.id]?.place||'—')+'  ·  '+p.name;
        list.append(row);
      }
    }else list.textContent=t('Ворота ','Gates ')+this.course.cleared+' / '+COUNT+' · '+t('Удары ','Hits ')+this.course.misses;
    this.snd.finish(won);
    if(!this.net||this.net.spectator){
      const again=el('again');again.textContent=this.net?t('В лобби','Lobby'):t('Ещё раз','Play again');
      panel.append(again);
    }
  }
}
