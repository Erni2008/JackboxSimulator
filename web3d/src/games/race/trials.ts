import {t} from './i18n';
import type {Runner} from './course';

export const specials={
  surge:[t('Огненная волна','Fire surge'),t('Прыгай через встречные волны','Jump over incoming waves')],
  veil:[t('Призрачные врата','Phantom gates'),t('Следуй за просветом между решётками','Follow the gap between the grilles')],
  vault:[t('Ловушки коллекционера','Collector’s traps'),t('Прыгай через нижние балки. Под верхними беги','Jump low bars. Run under high bars')],
  sigils:[t('Печати склепа','Crypt seals'),t('Держись бирюзовых плит или перепрыгивай огонь','Follow turquoise tiles or jump the flames')]
};
export type Trial=keyof typeof specials;
export const cupRoutes=[
  ['surge','spinner','wind','gauntlet'],
  ['veil','pendulums','traps','rain'],
  ['vault','conveyor','hammers','gates'],
  ['sigils','fakewalls','portals','rain']
];

export class Circuit {
  readonly lines:number[]=[];
  readonly gaps:number[]=[];
  readonly phase:number[]=[];
  constructor(readonly kind:Trial,readonly start:number,readonly floor:number){
    this.update(0);
  }
  update(time:number){this.tick=time;
    for(let i=0;i<4;i++){
      const phase=(time/3.6+i*.21)%1;
      this.phase[i]=phase;
      this.lines[i]=this.start+(this.kind==='surge'?36-((time*4.2+i*9)%36):5+i*8.6);
      this.gaps[i]=this.kind==='veil'?2.48*Math.sin(time*1.1+i*1.8):
        this.kind==='sigils'?[0,-3,0,3][i]:0;
    }
  }
  impact(r:Runner){
    if(r.z<this.start-1||r.z>this.start+37||Math.abs(r.x)>4.9||r.y<this.floor-.4)return false;
    for(let i=0;i<4;i++){
      if(Math.abs(r.z-this.lines[i])>(this.kind==='sigils'?1.48:.58))continue;
      const h=r.y-this.floor;
      if(this.kind==='veil')return Math.abs(r.x-this.gaps[i])>1.31&&h<2.8;
      if(this.kind==='sigils')return this.phase[i]>.57&&Math.abs(r.x-this.gaps[i])>1.43&&h<.77;
      if(this.kind==='vault'&&i%2)return h>.36&&h<2.56;
      return h<.75;
    }
    return false;
  }
  steer(r:Runner){
    if(r.z<this.start-6||r.z>this.start+36)return false;
    let nearest=8,slot=-1;
    for(let i=0;i<4;i++){
      const d=this.lines[i]-r.z;
      if(d>-(this.kind==='sigils'?1.5:.6)&&d<nearest){nearest=d;slot=i;}
    }
    if(slot<0)return false;
    if(this.kind==='veil'||this.kind==='sigils'){
      const target=this.kind==='veil'?2.48*Math.sin(this.tick*1.1+slot*1.8+Math.max(0,nearest)*.135):this.gaps[slot];
      r.inX=Math.max(-1,Math.min(1,(target-r.x)*.91));
      if(nearest<3&&Math.abs(target-r.x)>1.35)r.inZ=.3;
      return false;
    }
    return nearest>0 && nearest<(this.kind==='surge'?3.45:2.55) && !(this.kind==='vault'&&slot%2);
  }
  private tick=0;
}
