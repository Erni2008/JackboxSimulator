const $=id=>document.getElementById(id);
const positions=[[86,327],[100,421],[169,482],[256,506],[344,506],[431,482],[500,421],[514,327]];
const teeth=positions.map(([x,y],i)=>{
  const tooth=document.createElement('button');
  tooth.setAttribute('aria-label','Зуб '+(i+1));
  tooth.style.left=x/6+'%';
  tooth.style.top=y/6.1+'%';
  tooth.onclick=()=>press(i);
  $('teeth').append(tooth);
  if(i) $('meter').append(document.createElement('i'));
  return tooth;
});
let players=1,round=1,safe=0,trap,locked=false,record=0,starter=0;
try{record=Number(localStorage.getItem('fa-croc-best'))||0}catch{}
const current=()=>1+(starter+safe)%players;
function update(){
  $('turn').textContent=players===1?(safe?'Ещё один?':'Выбери зуб'):'Ход · Игрок '+current();
  $('record').textContent=players===1?'РЕКОРД '+record:'ИГРОКОВ '+players;
  $('left').textContent='Безопасно · '+safe+'/'+(teeth.length-1);
  [...$('meter').children].forEach((el,i)=>el.classList.toggle('done',i<safe));
}
function start(){
  trap=Math.floor(Math.random()*teeth.length);
  locked=false;
  $("teeth").inert=false;
  safe=0;
  $('game').classList.remove('bite');
  $('burst').textContent='';
  $('round').textContent=round;
  $('options').textContent='Игроки · '+players+' ▾';
  $('guide').textContent=players===1?'Нажимай на нижние зубы. Один из них захлопнет пасть!':'Нажимайте на нижние зубы по очереди. Кого укусят, тот проиграл!';
  for(const tooth of teeth)tooth.disabled=false;
  for(const id of ['reset','options'])$(id).disabled=false;
  update();
}
function press(i){
  if(locked||teeth[i].disabled)return;
  teeth[i].disabled=true;
  const bitten=i===trap;
  if(!bitten){
    safe++;
    if(players===1&&safe>record){
      record=safe;
      try{localStorage.setItem('fa-croc-best',String(record))}catch{}
    }
    update();
    if(safe<teeth.length-1||players>1)return;
  }
  locked=true;
  $('reset').disabled=$('options').disabled=true;
  $('teeth').inert=true;
  $('game').classList.toggle('bite',bitten);
  $('burst').textContent=bitten?'КУСЬ!':'ПОБЕДА!';
  $('turn').textContent='Раунд завершён';
  $('outcome').textContent='РАУНД '+round;
  $('title').textContent=!bitten?'Идеальная серия!':players===1?'Крокодил укусил!':'Попался игрок '+current()+'!';
  $('detail').textContent='Безопасных нажатий — '+safe+'. Опасный зуб — № '+(trap+1)+' (слева направо).';
  setTimeout(()=>$('result').showModal(),850);
}
$('result').oncancel=e=>e.preventDefault();
$('again').onclick=()=>{
  $('result').close();
  starter=(starter+1)%players;
  round++;
  start();
};
$('change').onclick=$('options').onclick=()=>$('settings').showModal();
for(let n=1;n<=6;n++){
  const button=document.createElement('button');
  button.textContent=n;
  button.value=n;
  $('choices').append(button);
}
$('settings').onclose=()=>{
  const count=Number($('settings').returnValue);
  $('settings').returnValue='';
  if(count>=1&&count<=6){
    $('result').close();
    players=count;
    round=1;
    starter=0;
    start();
  }
};
$('reset').onclick=start;
$('game').onpointermove=e=>{
  const box=$('game').getBoundingClientRect();
  $('game').style.setProperty('--x',((e.clientX-box.left)/box.width-.5)*24+'px');
  $('game').style.setProperty('--y',((e.clientY-box.top)/box.height-.5)*15+'px');
};
for(let i=0;i<60;i++){
  const leaf=i<20;
  const el=document.createElement(leaf?'i':'b');
  if(leaf){
    el.style[i%2?'left':'right']='-15vmax';
    el.style.top=(i*5-5)+'%';
    el.style.transform='scaleX('+(i%2?1:-1)+') rotate('+(i*37%100-50)+'deg)';
  }else{
    el.style.cssText='left:'+Math.random()*100+'%;top:'+Math.random()*100+'%;animation-delay:-'+Math.random()*4+'s';
  }
  $('jungle').append(el);
}
start();
import('./model.js').then(({mount})=>mount($('game'),teeth)).catch(e=>console.warn('2D fallback',e));
