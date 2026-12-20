import {t} from './i18n';

// Local races only. The dialog owns focus and blocks touches reaching the track.
export function pauseControls(host:HTMLElement,canPause:()=>boolean,change:(paused:boolean)=>void){
  const button=document.createElement('button');
  button.id='pause-race';button.textContent='Ⅱ';
  button.setAttribute('aria-label',t('Пауза','Pause'));
  host.append(button);
  const panel=document.createElement('dialog');panel.id='race-pause';
  panel.setAttribute('aria-labelledby','pause-title');
  const title=document.createElement('h2');title.id='pause-title';title.textContent=t('Пауза','Paused');
  const help=document.createElement('p');
  help.textContent=matchMedia('(pointer:coarse)').matches?
    t('Веди пальцем слева, чтобы бежать. Удерживай прыжок справа, чтобы прыгнуть дальше.','Drag on the left to move. Hold jump on the right to leap farther.'):
    t('WASD или стрелки — движение. Пробел — прыжок. R — вернуться к чекпоинту.','Move with WASD or arrows. Hold Space to jump. Press R to return to a checkpoint.');
  const resume=document.createElement('button'),leave=document.createElement('button');
  resume.textContent=t('Продолжить','Resume');
  leave.textContent=t('Выйти в меню','Exit to menu');
  panel.append(title,help,resume,leave);
  document.body.append(panel);
  function open(){
    if(!canPause()||panel.open)return;
    change(true);panel.showModal();resume.focus();
  }
  function close(){
    if(!panel.open)return;
    panel.close();button.blur();change(false);
  }
  leave.onclick=()=>{
    const url=new URL(location.href);
    for(const k of ['char','series','scores','round','z','introAt','bot'])url.searchParams.delete(k);
    location.replace(url);
  };
  button.onclick=open;resume.onclick=close;
  panel.oncancel=e=>{e.preventDefault();close();};
  addEventListener('keydown',e=>{
    if((e.code==='Escape'||e.code==='KeyP')&&(panel.open||canPause())){
      e.preventDefault();e.stopImmediatePropagation();
      if(!e.repeat){if(panel.open)close();else open();}
    }
  },true);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)open();});
}
