package com.finalanswer.server.rarity;

import static org.junit.jupiter.api.Assertions.*;

import java.util.*;
import java.util.function.BiFunction;
import org.junit.jupiter.api.Test;

/**
 * Old engine (LegacyAutocomplete, the previous commit) against the new one on the same generated queries built from
 * real answer names: unfinished word, one substitution / transposition / deletion / insertion, wrong keyboard layout
 * both ways, a typo in the first word of a multi word name, a surname alone with a typo. Metrics: P@1, R@3 (the phone
 * shows 3 rows), MRR, latency. Plus false suggestions on random letter strings. Seeded, so runs are reproducible.
 */
class AutocompleteBenchmarkTest {
    record Case(String kind,String query,String lang,String target){}

    @Test void benchmark(){
        var bank=GeneratedBank.load();var dict=bank.dictionary(com.finalanswer.server.game.rareminds.RareQuestionBank.load().questions());
        var neu=GeneratedBank.autocomplete();var old=new LegacyAutocomplete(dict);
        List<String[]> targets=new ArrayList<>();
        for(var q:bank.playableQuestions())if(bank.answerLang(q.id())==null)q.answers().stream().sorted((a,b)->Double.compare(b.prior(),a.prior())).limit(4).forEach(a->{targets.add(new String[]{a.id(),a.labelRu(),"ru"});targets.add(new String[]{a.id(),a.labelEn(),"en"});});
        Random r=new Random(42);List<Case> cases=new ArrayList<>();
        for(String[] t:targets){String w=SmartAutocomplete.search(t[1]);if(w.length()<6)continue;boolean cy=w.chars().anyMatch(c->c>='а'&&c<='я');
            String[] ws=w.split(" ");
            if(ws.length==1){
                cases.add(new Case("prefix",w.substring(0,Math.max(3,w.length()/2)),t[2],t[0]));
                int i=1+r.nextInt(w.length()-2);char sub=(char)(cy?'а'+r.nextInt(32):'a'+r.nextInt(26));
                cases.add(new Case("substitution",w.substring(0,i)+sub+w.substring(i+1),t[2],t[0]));
                cases.add(new Case("transposition",w.substring(0,i)+w.charAt(i+1)+w.charAt(i)+w.substring(i+2),t[2],t[0]));
                cases.add(new Case("deletion",w.substring(0,i)+w.substring(i+1),t[2],t[0]));
                cases.add(new Case("insertion",w.substring(0,i)+w.charAt(i)+w.substring(i),t[2],t[0]));
                cases.add(new Case("layout",cy?SmartAutocomplete.Layout.ruToEn(w):SmartAutocomplete.Layout.enToRu(w),t[2],t[0]));
            }else if(ws[0].length()>=5&&ws[ws.length-1].length()>=4){
                String f=ws[0];int i=1+r.nextInt(f.length()-2);String typo=f.substring(0,i)+f.substring(i+1);
                String lastW=ws[ws.length-1];
                cases.add(new Case("multiword typo",typo+" "+String.join(" ",Arrays.copyOfRange(ws,1,ws.length-1))+(ws.length>2?" ":"")+lastW.substring(0,Math.max(3,lastW.length()-2)),t[2],t[0]));
                if(lastW.length()>=7){int k=1+r.nextInt(lastW.length()-2);cases.add(new Case("surname typo",lastW.substring(0,k)+lastW.substring(k+1),t[2],t[0]));}
                cases.add(new Case("multiword prefix",String.join(" ",Arrays.stream(ws).map(x->x.substring(0,Math.min(x.length(),Math.max(3,x.length()-2)))).toList()),t[2],t[0]));
            }
        }
        Map<String,double[]> mn=new TreeMap<>(),mo=new TreeMap<>();long[] tn=new long[cases.size()],to=new long[cases.size()];int k=0;
        for(Case c:cases){long a=System.nanoTime();var n=neu.suggest(c.query(),c.lang(),3).stream().map(SmartAutocomplete.Suggestion::id).toList();tn[k]=System.nanoTime()-a;
            a=System.nanoTime();var o=old.suggest(c.query(),c.lang(),3).stream().map(LegacyAutocomplete.Suggestion::id).toList();to[k++]=System.nanoTime()-a;
            score(mn,c,n);score(mo,c,o);}
        System.out.println("[benchmark] kind              cases | new P@1  R@3   MRR | old P@1  R@3   MRR");
        for(String kk:mn.keySet()){double[] a=mn.get(kk),b=mo.get(kk);System.out.printf("[benchmark] %-16s %6.0f | %5.3f %5.3f %5.3f | %5.3f %5.3f %5.3f%n",kk,a[0],a[1]/a[0],a[2]/a[0],a[3]/a[0],b[1]/b[0],b[2]/b[0],b[3]/b[0]);}
        Arrays.sort(tn);Arrays.sort(to);
        System.out.printf("[benchmark] latency new p50=%.3f p95=%.3f p99=%.3f ms | old p50=%.3f p95=%.3f p99=%.3f ms%n",tn[tn.length/2]/1e6,tn[(int)(tn.length*.95)]/1e6,tn[(int)(tn.length*.99)]/1e6,to[to.length/2]/1e6,to[(int)(to.length*.95)]/1e6,to[(int)(to.length*.99)]/1e6);
        int nonWords=500,falseNew=0,falseOld=0;
        for(int i=0;i<nonWords;i++){StringBuilder b=new StringBuilder();int n=5+r.nextInt(5);for(int j=0;j<n;j++)b.append((char)('a'+r.nextInt(26)));
            if(!neu.complete(b.toString(),"en").items().isEmpty())falseNew++;if(!old.suggest(b.toString(),"en",3).isEmpty())falseOld++;}
        System.out.printf("[benchmark] random letter strings with any suggestion: new %d/%d, old %d/%d%n",falseNew,nonWords,falseOld,nonWords);
        double[] na=new double[4],oa=new double[4];for(double[] x:mn.values())for(int i=0;i<4;i++)na[i]+=x[i];for(double[] x:mo.values())for(int i=0;i<4;i++)oa[i]+=x[i];
        System.out.printf("[benchmark] overall new P@1=%.3f R@3=%.3f | old P@1=%.3f R@3=%.3f%n",na[1]/na[0],na[2]/na[0],oa[1]/oa[0],oa[2]/oa[0]);
        assertTrue(na[2]/na[0]>=oa[2]/oa[0]-0.005,"no regression in recall");
        assertTrue(tn[(int)(tn.length*.95)]/1e6<5,"p95 under 5 ms");
    }
    static void score(Map<String,double[]> m,Case c,List<String> ids){double[] a=m.computeIfAbsent(c.kind(),k->new double[4]);a[0]++;int rank=ids.indexOf(c.target());
        if(rank==0)a[1]++;if(rank>=0&&rank<3){a[2]++;a[3]+=1.0/(rank+1);}}
}
