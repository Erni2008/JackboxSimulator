import {t} from './i18n';
import type {Runner} from './course';

const points=[12,9,7,5,3,1];
const store='fa-cup-v1';
const maps=[t('Ущелье','Cliffs'),t('Кладбище','Graveyard'),t('Дом','Manor'),t('Катакомбы','Crypt')];
type Save={seed:number;stage:number;map:number;hero:string;totals:number[]};
function read():Save|undefined{
  try{
    const s=JSON.parse(localStorage.getItem(store)||'null');
    if(s&&Number.isInteger(s.seed)&&[0,1,2,3].includes(s.stage)&&[1,2,3,4].includes(s.map)&&
       typeof s.hero==='string'&&Array.isArray(s.totals)&&s.totals.length===6&&
       s.totals.every((n:number)=>Number.isInteger(n)&&n>=0&&n<=36))return s;
  }catch{}
}
function save(s:Save){
  try{localStorage.setItem(store,JSON.stringify(s));return true;}catch{return false;}
}
function link(s:Save){
  const u=new URL(location.href);
  for(const field of ['t','z','introAt','bot','seed'])u.searchParams.delete(field);
  u.searchParams.set('mode','cup');
  u.searchParams.set('map',String(s.map));
  u.searchParams.set('char',s.hero);
  u.searchParams.set('series',String(s.seed));
  // A URL fallback keeps the next stage playable with storage disabled.
  u.searchParams.set('round',String(s.stage));
  u.searchParams.set('scores',s.totals.join('-'));
  return u;
}
function launch(s:Save){location.replace(link(s));}
export function resumeCup(box:HTMLElement,characters:string[]){
  const s=read();
  if(!s||!characters.includes(s.hero))return;
  const b=document.createElement('button');b.id='resume-cup';
  b.textContent=t('Продолжить кубок','Resume cup')+' · '+(s.stage+1)+'/4 · '+maps[s.map-1];
  b.onclick=()=>launch(s);box.append(b);
}
export class Cup {
  data:Save;
  private next?:Save;
  constructor(map:number,hero:string,q:URLSearchParams){
    const seed=Number(q.get('series')),stage=Number(q.get('round'));
    const s=read();
    if(s&&s.seed===seed&&s.hero===hero&&s.map===map&&s.stage===stage)this.data=s;
    else{
      const totals=(q.get('scores')||'').split('-').map(Number);
      const resume=Number.isInteger(seed)&&seed>0&&[0,1,2,3].includes(stage)&&totals.length===6&&
        totals.every(n=>Number.isInteger(n)&&n>=0&&n<=stage*12);
      this.data={seed:resume?seed:1+Math.floor(Math.random()*1e8),stage:resume?stage:0,map,hero,
        totals:resume?totals:[0,0,0,0,0,0]};
    }
    if(!s||s.seed!==this.data.seed||s.stage<=this.data.stage)save(this.data);
    // Keep the stage seed stable through page refreshes and failed loads.
    history.replaceState(null,'',link(this.data));
  }
  roster(others:string[]){
    let n=this.data.seed;
    for(let i=others.length-1;i>0;i--){
      n=Math.imul(n,1664525)+1013904223>>>0;
      const j=n%(i+1);
      [others[i],others[j]]=[others[j],others[i]];
    }
    return [this.data.hero,...others.slice(0,5)];
  }
  mount(){
    const b=document.createElement('span');b.id='challenge-progress';
    b.textContent=t('Кубок','Cup')+' · '+(this.data.stage+1)+'/4 · '+this.data.totals[0]+t(' очк.',' pts');
    document.getElementById('top')!.append(b);
  }
  finish(res:HTMLElement,order:Runner[],countdown:number){
    const s=this.data,final=s.stage===3;
    const totals=s.totals.slice();
    const rows=order.map((r,i)=>{
      const award=r.finished?points[i]:0;
      totals[r.slot]+=award;
      return {r,award,place:i+1,total:totals[r.slot]};
    }).sort((a,b)=>b.total-a.total||a.place-b.place);
    const rank=rows[0].total>0?rows.findIndex(o=>o.r.slot===0)+1:0;
    const nextMap=s.map%4+1;
    res.classList.add('cup-results');
    res.querySelector('h2')!.textContent=final?(rank===1?t('КУБОК ТВОЙ!','CUP CHAMPION!'):t('ИТОГИ КУБКА','CUP RESULTS')):
      t('ЭТАП ','STAGE ')+(s.stage+1)+'/4 · '+maps[s.map-1];
    const table=document.createElement('div');table.className='cup-table';
    const header=document.createElement('div');
    header.className='labels';
    for(const label of ['#','',t('Участник','Runner'),t('Время','Time'),t('Этап','Stage'),t('Всего','Total')]){
      const cell=document.createElement('span');cell.textContent=label;header.append(cell);
    }
    table.append(header);
    for(const [i,row] of rows.entries()){
      const line=document.createElement('div');
      if(!row.r.slot)line.className='mine';
      const portrait=document.createElement('img');portrait.alt='';portrait.src='portraits/'+row.r.character+'.png';
      line.append(String(i+1),portrait);
      const time=row.r.finished?(row.r.finishTime-countdown).toFixed(2):t('Сход','DNF');
      for(const value of [row.r.name,time,'+'+row.award,String(row.total)]){
        const cell=document.createElement('span');cell.textContent=value;line.append(cell);
      }
      table.append(line);
    }
    const note=document.createElement('p');
    note.textContent=(rank?t('Место в кубке ','Cup rank ')+rank+'/6':t('Без очков','No points'))+' · '+(final?t('Финал','Final'):t('Далее — ','Next — ')+maps[nextMap-1]);
    res.querySelector('.podium')!.replaceWith(table);
    res.querySelector('ol')!.replaceWith(note);
    if(!final){
      this.next={...s,map:nextMap,stage:s.stage+1,totals};
      history.replaceState(null,"",link(this.next));
      const current=read();
      if(!current||current.seed===s.seed&&current.stage<=s.stage)save(this.next);
    }else{
      try{if(read()?.seed===s.seed)localStorage.removeItem(store);}catch{}
      const url=new URL(location.href);
      for(const field of ['char','series','scores','round'])url.searchParams.delete(field);
      history.replaceState(null,'',url);
    }
    const again=document.getElementById('again')!;
    again.textContent=final?t('НОВЫЙ КУБОК','NEW CUP'):t('ДАЛЬШЕ','NEXT STAGE');
    again.onclick=()=>launch(this.next??{hero:s.hero,seed:1+Math.floor(Math.random()*1e8),map:nextMap,stage:0,totals:[0,0,0,0,0,0]});
    document.getElementById('choose-race')!.textContent=t('МЕНЮ','MENU');
    return rank;
  }
}
