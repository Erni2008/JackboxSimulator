import {t} from './i18n';
import type {Runner} from './course';
import type {heirlooms} from './heirlooms';

export function modePicker(box:HTMLElement,lane:HTMLSelectElement){
  const select=document.createElement('select'),help=document.createElement('small');
  select.id='challenge';select.setAttribute('aria-label',t('Режим','Mode'));
  select.add(new Option(t('Обычный забег','Classic race'),'classic'));
  select.add(new Option(t('Охота за реликвиями','Relic hunt'),'hunt'));
  select.add(new Option(t('Забег дня','Daily race'),'daily'));
  select.add(new Option(t('Кубок четырёх карт','Four-map cup'),'cup'));
  const url=new URL(location.href);
  select.value=url.searchParams.get('mode')||'classic';
  if(!select.value)select.value='classic';
  function refresh(){
    const daily=select.value==='daily';
    lane.disabled=daily||select.value==='cup';
    if(lane.disabled)lane.value='0';
    help.textContent=select.value==='cup'?t('4 этапа по 90 с. За финиш — 12, 9, 7, 5, 3 или 1 очко. За сход — 0.','4 stages of 90 s. Finish for 12, 9, 7, 5, 3 or 1 point. DNF earns 0.'):daily?t('Одна трасса на день. Побей свой рекорд до полуночи UTC.','Same course until midnight UTC. Beat your personal best.'):
      select.value==='hunt'?t('Меньше времени на старте. Собирай реликвии без падений за +8, +12 и +16 с.','Start with less time. Collect relics without falling for +8, +12 and +16 s.'):'';
    help.hidden=!help.textContent;
  }
  select.onchange=()=>{
    if(['daily','cup'].includes(select.value)&&lane.value!=='0'){lane.value='0';lane.dispatchEvent(new Event('change'));}
    const link=new URL(location.href);
    if(select.value==='classic')link.searchParams.delete('mode');else link.searchParams.set('mode',select.value);
    history.replaceState(null,'',link);
    refresh();
  };
  if(['daily','cup'].includes(select.value)&&lane.value!=='0'){lane.value='0';lane.dispatchEvent(new Event('change'));}
  box.prepend(select);box.append(help);refresh();
}

export class Challenge{
  readonly day=new Date().toISOString().slice(0,10);
  readonly seed:number;
  readonly key:string;
  readonly badge=document.createElement('span');
  private record?:{day:string;time:number;splits:number[]};
  private splits:number[]=[];
  private previous=-1;
  private falls=0;
  private streak=0;
  private earned=0;
  constructor(readonly mode:'daily'|'hunt',map:number){
    this.seed=Number(this.day.replaceAll('-',''))*31+map;
    this.key='fa-run-daily-v1-'+map;
    if(mode==='daily')try{
      const data=JSON.parse(localStorage.getItem(this.key)||'null');
      if(data?.day===this.day&&Number.isFinite(data.time)&&Array.isArray(data.splits))this.record=data;
    }catch{}
    this.badge.id='challenge-progress';
    this.badge.textContent=this.record?t('Рекорд ','Best ')+this.record.time.toFixed(2)+t(' с',' s'):t('Забег дня','Daily race');
  }
  mount(items:ReturnType<typeof heirlooms>){
    document.getElementById('top')!.append(this.badge);
    if(this.mode==='hunt')this.badge.textContent=items.title+' · 0/'+items.drops.length;
  }
  step(r:Runner,items:ReturnType<typeof heirlooms>,elapsed:number){
    if(this.mode==='daily'){
      if(r.checkpoint>this.splits.length){
        this.splits[r.checkpoint-1]=elapsed;
        const best=this.record?.splits[r.checkpoint-1];
        const diff=elapsed-(best??0);
        this.badge.textContent=(best==null?t('Рубеж ','Split '):diff<0?'▼ −':'▲ +')+Math.abs(diff).toFixed(2)+t(' с',' s');
      }
      return 0;
    }
    if(this.falls!==r.falls){this.falls=r.falls;this.streak=0;this.next(items,r);}
    if(this.previous>=0&&this.streak&&r.z>(items.drops[this.previous+1]?.z??Infinity)+1.4){
      this.streak=0;this.next(items,r);
    }
    for(let i=0;i<items.drops.length;i++){
      const p=items.drops[i];
      if(items.seen.has(i)||Math.abs(r.z-p.z)>1.3||Math.abs(r.y+.86-p.y)>1.45)continue;
      if((r.x-p.x)**2+(r.z-p.z)**2>1.3**2)continue;
      items.seen.add(i);
      this.streak=i===this.previous+1?this.streak+1:1;
      this.previous=i;
      const bonus=Math.min(16,4+4*this.streak);
      this.earned+=bonus;
      this.next(items,r);
      return bonus;
    }
    return 0;
  }
  private next(items:ReturnType<typeof heirlooms>,r:Runner){
    const bonus=this.streak?Math.min(16,8+4*this.streak):8;
    this.badge.textContent=items.title+' · '+items.seen.size+'/'+items.drops.length+
      (items.drops.some((p,i)=>!items.seen.has(i)&&p.z>r.z-1.3)?' → +'+bonus+t(' с',' s'):'');
  }
  finish(res:HTMLElement,items:ReturnType<typeof heirlooms>,finished:boolean,time:number){
    const summary=document.createElement('div');summary.id='challenge-summary';
    if(this.mode==='hunt'){
      summary.textContent=t('Реликвии ','Relics ')+items.seen.size+'/'+items.drops.length+' · +'+this.earned+t(' с',' s');
    }else{
      const better=finished&&(!this.record||time<this.record.time);
      if(better){
        this.record={day:this.day,time,splits:this.splits};
        try{localStorage.setItem(this.key,JSON.stringify(this.record));}catch{}
      }
      summary.textContent=this.record?(better?t('Новый рекорд дня','New daily best'):t('Рекорд дня','Daily best'))+' · '+this.record.time.toFixed(2)+t(' с',' s'):t('Забег дня · попробуй ещё раз','Daily race · try again');
    }
    res.querySelector('h2')!.after(summary);
  }
}
