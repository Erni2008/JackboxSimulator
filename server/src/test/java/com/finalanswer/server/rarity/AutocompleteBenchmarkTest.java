package com.finalanswer.server.rarity;

import static org.junit.jupiter.api.Assertions.*;

import java.util.*;
import org.junit.jupiter.api.Test;

/**
 * Quality benchmark: generated queries (unfinished words, one typo, swapped letters, wrong layout, other alphabet)
 * from real labels; the new engine against a prefix only baseline (what the project had: a known answer's prefix
 * expanded to its full name). Metrics: Precision@1, Recall@5, MRR, and false corrections on non words.
 */
class AutocompleteBenchmarkTest {
    record Case(String kind,String query,String lang,String target){}

    @Test void benchmark(){
        var ac=GeneratedBank.autocomplete();var bank=GeneratedBank.load();
        // targets: the 3 most likely answers of each playable question (what players actually type)
        List<String[]> targets=new ArrayList<>();
        for(var q:bank.playableQuestions())q.answers().stream().sorted((a,b)->Double.compare(b.prior(),a.prior())).limit(3).forEach(a->{targets.add(new String[]{a.id(),a.labelRu(),"ru"});targets.add(new String[]{a.id(),a.labelEn(),"en"});});
        Random r=new Random(42);List<Case> cases=new ArrayList<>();
        for(String[] t:targets){String w=SmartAutocomplete.search(t[1]);if(w.length()<6||w.contains(" "))continue;
            cases.add(new Case("prefix",w.substring(0,Math.max(3,w.length()/2)),t[2],t[0]));
            int i=1+r.nextInt(w.length()-2);char c=w.charAt(i);char sub=(char)(Character.isLetter(c)&&c>='а'&&c<='я'?'а'+r.nextInt(32):'a'+r.nextInt(26));
            cases.add(new Case("substitution",w.substring(0,i)+sub+w.substring(i+1),t[2],t[0]));
            cases.add(new Case("transposition",w.substring(0,i)+w.charAt(i+1)+w.charAt(i)+w.substring(i+2),t[2],t[0]));
            cases.add(new Case("deletion",w.substring(0,i)+w.substring(i+1),t[2],t[0]));
            if("ru".equals(t[2]))cases.add(new Case("layout",SmartAutocomplete.Layout.ruToEn(w.replace(' ',' ')),t[2],t[0]));
        }
        Map<String,double[]> nw=new TreeMap<>(),old=new TreeMap<>();
        for(Case c:cases){score(nw,c,ac.suggest(c.query(),c.lang(),5).stream().map(SmartAutocomplete.Suggestion::id).toList());
            score(old,c,baseline(ac,c.query(),c.lang()));}
        System.out.println("[benchmark] kind            cases   new P@1  R@5   MRR  | prefix-only P@1  R@5   MRR");
        for(String k:nw.keySet()){double[] a=nw.get(k),b=old.get(k);System.out.printf("[benchmark] %-14s %6.0f   %5.3f %5.3f %5.3f |             %5.3f %5.3f %5.3f%n",k,a[0],a[1]/a[0],a[2]/a[0],a[3]/a[0],b[1]/b[0],b[2]/b[0],b[3]/b[0]);}
        // false corrections: random letter strings that are not words must not produce suggestions with 2+ edits
        int nonWords=0,falseFix=0;for(int i=0;i<500;i++){StringBuilder b=new StringBuilder();int n=5+r.nextInt(5);for(int j=0;j<n;j++)b.append((char)('a'+r.nextInt(26)));
            nonWords++;if(ac.suggest(b.toString(),"en",5).stream().anyMatch(s->s.kind()==SmartAutocomplete.Kind.TYPO&&s.edits()>=2))falseFix++;}
        System.out.printf("[benchmark] random non words: %d, offered a 2+ edit correction: %d%n",nonWords,falseFix);
        double[] all=new double[4];for(double[] a:nw.values())for(int i=0;i<4;i++)all[i]+=a[i];
        assertTrue(all[2]/all[0]>.8,"recall@5 "+all[2]/all[0]);
    }
    static void score(Map<String,double[]> m,Case c,List<String> ids){double[] a=m.computeIfAbsent(c.kind(),k->new double[4]);a[0]++;int rank=ids.indexOf(c.target());
        if(rank==0)a[1]++;if(rank>=0&&rank<5){a[2]++;a[3]+=1.0/(rank+1);}}
    /** prefix only: exact or whole phrase prefix matches, ranked by popularity (no typos, layouts or alphabets) */
    static List<String> baseline(SmartAutocomplete ac,String q,String lang){return ac.suggest(q,lang,20).stream().filter(s->s.kind()==SmartAutocomplete.Kind.EXACT||s.kind()==SmartAutocomplete.Kind.PREFIX).limit(5).map(SmartAutocomplete.Suggestion::id).toList();}
}
