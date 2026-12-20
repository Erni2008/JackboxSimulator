import {ripple} from './scarves';
import * as T from 'three';
import {GLTFLoader, type GLTF} from 'three/addons/loaders/GLTFLoader.js';
import {dressRunner} from './runner-art';
import {t} from './i18n';

function release(gltf: GLTF) {
  gltf.scene.traverse(node => {
    const mesh=node as T.SkinnedMesh;
    if(!mesh.isMesh) return;
    mesh.geometry.dispose();
    mesh.skeleton?.dispose();
    const material=mesh.material as T.MeshStandardMaterial;
    material.map?.source.data?.close?.();
    material.map?.dispose();
    material.dispose();
  });
}

export function showroom(characters:string[], names:Record<string,string>, skin:string, start:(name:string)=>void) {
  const button=document.createElement('button');
  button.id='inspect-runner';
  button.textContent=t('Осмотр 3D','3D view');
  document.getElementById('skins')!.append(button);
  const dialog=document.createElement('dialog');
  dialog.id='cast';
  dialog.setAttribute('aria-labelledby','cast-title');
  dialog.innerHTML=`
    <header><span>FINAL ANSWER</span><output></output><button aria-label="${t('Закрыть','Close')}">×</button></header>
    <div class="turntable">
      <button aria-label="${t('Предыдущий','Previous')}">‹</button>
      <div role="status"></div>
      <button aria-label="${t('Следующий','Next')}">›</button>
    </div>
    <h2 id="cast-title" aria-live="polite"></h2>
    <small>${t('Потяните, чтобы повернуть','Drag to rotate')}</small>
    <footer><button>${t('Бег','Run')}</button><button>${t('На старт','Start race')}</button></footer>`;
  document.body.append(dialog);
  const [close,prev,next,run,play]=dialog.querySelectorAll('button');
  const stage=dialog.querySelector<HTMLElement>('.turntable')!;
  const status=stage.querySelector('div')!;
  let selected=Math.max(0,characters.indexOf('pumpkin'));
  button.onclick=()=>{
    dialog.showModal();
    const renderer=new T.WebGLRenderer({alpha:true,antialias:true});
    const canvas=renderer.domElement;
    stage.prepend(canvas);
    renderer.setPixelRatio(Math.min(2,devicePixelRatio));
    renderer.toneMapping=T.ACESFilmicToneMapping;
    const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.1,20);
    camera.position.set(0,1.42,4);
    camera.lookAt(0,.75,0);
    // A real floor in the same coordinate system as the animated feet.
    const plinth=new T.Group();
    scene.add(plinth);
    const bronze=new T.MeshStandardMaterial({color:0xb07944,metalness:.56,roughness:.36});
    const slate=new T.MeshStandardMaterial({color:0x372635,metalness:.18,roughness:.67});
    const base=new T.Mesh(new T.CylinderGeometry(.655,.69,.095,56),slate);
    base.position.y=-.065;
    plinth.add(base);
    const lip=new T.Mesh(new T.CylinderGeometry(.691,.676,.025,56),bronze);
    lip.position.y=-.119;
    plinth.add(lip);
    const inlay=new T.Mesh(new T.RingGeometry(.598,.618,64).rotateX(-Math.PI/2),bronze);
    inlay.position.y=-.015;
    plinth.add(inlay);
    const contact=new T.Mesh(new T.PlaneGeometry(1.13,.77).rotateX(-Math.PI/2),
      new T.ShaderMaterial({transparent:true,depthWrite:false,
        vertexShader:`varying vec2 coord;
          void main(){coord=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader:`varying vec2 coord;
          void main(){gl_FragColor=vec4(.02,.01,.025,.78*(1.-smoothstep(.0,1.,dot(coord,coord))));}`}));
    contact.position.y=-.012;
    plinth.add(contact);
    const light=(color:number,intensity:number,x:number,y:number,z:number)=>{
      const lamp=new T.DirectionalLight(color,intensity);
      lamp.position.set(x,y,z);
      scene.add(lamp);
    };
    scene.add(new T.HemisphereLight(0xffead9,0x917d9d,1.22));
    light(0xffe6c6,2.1,3,4,4);
    light(0x9ec9ff,1.22,-4,1,2);
    light(0xffae59,3.8,1,2,-3);
    const loader=new GLTFLoader();
    const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
    let active:GLTF|undefined,mixer:T.AnimationMixer|undefined;
    let yaw=-.27,request=0,frame=0,last=0,running=false,drag:number|undefined;
    function draw(now:number){
      frame=0;
      if(!active || !dialog.open) return;
      if(now-last>=1000/30-1 || !last){
        mixer?.update(last?Math.min(.08,(now-last)/1000):0);
        last=now;
        ripple(active.scene,now*.001,running?7:0);
        active.scene.rotation.y=yaw;
        renderer.render(scene,camera);
      }
      if(!reduce || running) schedule();
    }
    function schedule(){if(!frame) frame=requestAnimationFrame(draw);}
    function refresh(){last=0;schedule();}
    const observer=new ResizeObserver(()=>{
      const w=stage.clientWidth,h=stage.clientHeight;
      if(!w||!h) return;
      renderer.setSize(w,h,false);
      const half=Math.max(1.02,.742*h/w);
      camera.top=half;camera.bottom=-half;camera.right=half*w/h;camera.left=-camera.right;
      camera.updateProjectionMatrix();refresh();
    });
    observer.observe(stage);
    function animate(){
      if(!active||!mixer) return;
      const clip=active.animations.find(a=>a.name===(running?'run':'idle'));
      mixer.stopAllAction();
      if(clip) mixer.clipAction(clip).play();
      run.textContent=running?t('Стойка','Idle'):t('Бег','Run');
      refresh();
    }
    function clear(){
      mixer?.stopAllAction();mixer=undefined;
      if(active){scene.remove(active.scene);release(active);active=undefined;}
    }
    async function show(step:number){
      const id=++request;
      selected=(selected+step+characters.length)%characters.length;
      const name=characters[selected];
      dialog.querySelector('output')!.textContent=`0${selected+1} / 0${characters.length}`;
      dialog.querySelector('h2')!.textContent=names[name];
      clear();renderer.clear();run.disabled=play.disabled=true;
      status.textContent=t('Загрузка…','Loading…');
      try{
        const model=await loader.loadAsync(`chars/${skin}/${name}.glb`);
        if(id!==request||!dialog.open){release(model);return;}
        active=model;dressRunner(model.scene,name,true,model.animations);scene.add(model.scene);
        mixer=new T.AnimationMixer(model.scene);yaw=-.27;
        status.textContent='';run.disabled=play.disabled=false;animate();
      }catch{
        if(id===request) status.textContent=t('Модель недоступна','Model unavailable');
      }
    }
    canvas.onpointerdown=e=>{drag=e.clientX;canvas.setPointerCapture(e.pointerId);};
    canvas.onpointermove=e=>{
      if(drag===undefined || !canvas.hasPointerCapture(e.pointerId)) return;
      yaw+=(e.clientX-drag)*.016;drag=e.clientX;refresh();
    };
    canvas.onlostpointercapture=()=>{drag=undefined;};
    prev.onclick=()=>show(-1);next.onclick=()=>show(1);
    dialog.onkeydown=e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();show(e.key==='ArrowLeft'?-1:1);}
    };
    run.onclick=()=>{running=!running;animate();};
    close.onclick=()=>dialog.close();
    play.onclick=()=>dialog.close('race');
    dialog.returnValue='';
    dialog.onclose=()=>{
      ++request;observer.disconnect();cancelAnimationFrame(frame);clear();
      for(const item of plinth.children) (item as T.Mesh).geometry.dispose();
      slate.dispose();bronze.dispose();contact.material.dispose();
      dialog.onkeydown=dialog.onclose=null;
      for(const control of [prev,next,run,play,close]) control.onclick=null;
      renderer.dispose();renderer.forceContextLoss();canvas.remove();
      if(dialog.returnValue==='race') start(characters[selected]);
    };
    show(0);
  };
}
