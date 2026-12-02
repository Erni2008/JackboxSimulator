package com.finalanswer.server.rarity;

import static org.junit.jupiter.api.Assertions.*;

import com.finalanswer.server.game.rareminds.*;
import java.util.*;
import org.junit.jupiter.api.Test;

/** Validation and data integrity of the generated Wikidata bank, through the existing RARE MINDS validator. */
class GeneratedBankTest {
    static final GeneratedBank BANK=GeneratedBank.load();
    static final Map<String,RareQuestion> Q=new HashMap<>();
    static final AnswerValidator V;
    static{for(var q:BANK.playableQuestions())Q.put(q.id(),q);V=new SafeAnswerValidator(new CuratedAnswerValidator(Q.values()),GeneratedBank.autocomplete());}
    static AnswerValidator.Result check(String q,String text){return V.validate(Q.get(q),text);}

    @Test void bankIsIntact(){
        assertTrue(BANK.playableQuestions().size()>=40,"playable "+BANK.playableQuestions().size());
        for(var q:BANK.playableQuestions()){
            assertTrue(q.answers().size()>=12,q.id());
            double sum=0;Set<String> ids=new HashSet<>();
            for(var a:q.answers()){assertTrue(ids.add(a.id()),"duplicate "+a.id());assertTrue(a.prior()>0&&a.prior()<=1,a.id());assertFalse(a.labelEn().isBlank()&&a.labelRu().isBlank());sum+=a.prior();}
            if(BANK.answerLang(q.id())==null||q.typoTolerance()!=0)assertTrue(sum>.8&&sum<=1.0001,q.id()+" prior sums to "+sum); // letter tasks keep only the qualifying names, so their sums are partial by design
            assertFalse(q.textEn().isBlank());assertFalse(q.textRu().isBlank());
        }
    }
    @Test void englishAndRussianNamesAreOneEntity(){
        var en=check("wd_city_ru","Moscow");var ru=check("wd_city_ru","Москва");
        assertTrue(en.valid()&&ru.valid());assertEquals(en.answerId(),ru.answerId());
        assertEquals(check("wd_country_europe","Germany").answerId(),check("wd_country_europe","германия").answerId());
    }
    @Test void caseSpacesPunctuationYoAndTypos(){
        String id=check("wd_city_ru","Санкт-Петербург").answerId();
        assertEquals(id,check("wd_city_ru","  санкт петербург ").answerId());
        assertEquals(id,check("wd_city_ru","САНКТ—ПЕТЕРБУРГ").answerId());
        assertEquals(check("wd_city_ru","Королёв").answerId(),check("wd_city_ru","Королев").answerId());
        assertTrue(check("wd_city_ru","Новосибирк").valid());               // one letter missing
        assertTrue(check("wd_city_ru","yjdjcb,bhcr").valid());              // wrong keyboard layout
    }
    @Test void wrongAnswersAreRefused(){
        for(String s:new String[]{"Париж","London","Берлин","кошка","Москвабад","мо","xyz"})assertFalse(check("wd_city_ru",s).valid(),s);
        for(String s:new String[]{"Moscow","Tokyo","Сибирь"})assertFalse(check("wd_country_europe",s).valid(),s);
        assertFalse(check("wd_mammal","курица").valid());assertTrue(check("wd_mammal","куница").valid());assertTrue(check("wd_mammal","кунница").valid());assertTrue(check("wd_bird","курица").valid());
    }
    @Test void autocompleteDoesNotLeakAQuestionsAnswers(){
        // for the most common two letter starts, what share of the suggestions are answers of any single question?
        var ac=GeneratedBank.autocomplete();int total=0;Map<String,Integer> perQ=new HashMap<>();
        for(String p:new String[]{"ка","ко","ма","па","са","ба","ла","ст","ca","ma","pa","sa","ba","la","st","co"})for(var s:ac.suggest(p,p.charAt(0)<128?"en":"ru",6)){total++;
            for(var q:Q.values())if(q.answer(s.id())!=null)perQ.merge(q.id(),1,Integer::sum);}
        int worst=perQ.values().stream().max(Integer::compare).orElse(0);
        System.out.printf("[leak] suggestions=%d, max share of one question=%.2f %s%n",total,worst/(double)total,perQ);
        assertTrue(worst<total*.5,"one question dominates the suggestions: "+perQ);
    }
    @Test void validationLatency(){
        String[] in={"Москва","moscow","Масква","yjdjcb,bhcr","Париж","Новосибирк","xyz","Санкт Петербург"};
        var q=Q.get("wd_city_ru");var m=Q.get("wd_mammal");
        for(int i=0;i<300;i++)for(String s:in){V.validate(q,s);V.validate(m,s);}
        long[] t=new long[in.length*200];int k=0;
        for(int i=0;i<100;i++)for(String s:in){long a=System.nanoTime();V.validate(q,s);t[k++]=System.nanoTime()-a;a=System.nanoTime();V.validate(m,s);t[k++]=System.nanoTime()-a;}
        Arrays.sort(t);double p95=t[(int)(t.length*.95)]/1e6;System.out.printf("[validation] p50=%.3fms p95=%.3fms (mammal question: %d answers)%n",t[t.length/2]/1e6,p95,m.answers().size());
        assertTrue(p95<20,"p95 "+p95);
    }
    @Test void falseAcceptRateOnForeignEntities(){
        // names of entities that are NOT answers of a question must not be accepted by fuzzy matching
        var ac=GeneratedBank.autocomplete();var inner=new CuratedAnswerValidator(Q.values());
        List<String> names=new ArrayList<>();for(var q:Q.values())for(var a:q.answers()){names.add(a.labelEn());names.add(a.labelRu());}
        Random r=new Random(7);int tried=0,unsafe=0,safe=0;
        for(var q:Q.values()){Set<String> own=new HashSet<>();for(var a:q.answers())for(String x:a.aliases())own.add(RareText.key(x));
            for(int i=0;i<300;i++){String n=names.get(r.nextInt(names.size()));if(own.contains(RareText.key(n)))continue;tried++;
                if(inner.validate(q,n).valid())unsafe++;if(V.validate(q,n).valid()){safe++;if(safe<=25)System.out.println("[false-accept] "+q.id()+": '"+n+"' -> "+q.answer(V.validate(q,n).answerId()).labelEn()+" / "+V.validate(q,n).status());}}}
        System.out.printf("[false-accepts] foreign names tried=%d, curated rules accepted=%d (%.3f%%), safe validator accepted=%d (%.3f%%)%n",tried,unsafe,100.0*unsafe/tried,safe,100.0*safe/tried);
        assertTrue(safe<=unsafe);assertTrue(safe<tried*.002,"false accepts "+safe);
    }
}
