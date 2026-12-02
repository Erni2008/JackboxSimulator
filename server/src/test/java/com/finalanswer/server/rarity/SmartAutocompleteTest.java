package com.finalanswer.server.rarity;

import static org.junit.jupiter.api.Assertions.*;

import java.util.*;
import org.junit.jupiter.api.Test;

/** Behaviour of the autocomplete on the real generated dictionary, plus a small synthetic one for exact rules. */
class SmartAutocompleteTest {
    static final SmartAutocomplete AC=GeneratedBank.autocomplete();

    static List<String> labels(String q,String lang){return AC.suggest(q,lang,6).stream().map(s->s.label().toLowerCase(Locale.ROOT)).toList();}
    static void top(String q,String lang,String expected){
        var l=labels(q,lang);assertFalse(l.isEmpty(),q+" → nothing");
        assertEquals(expected.toLowerCase(Locale.ROOT),l.get(0),q+" → "+l);
    }
    static void within(String q,String lang,String expected,int n){
        var l=labels(q,lang);assertTrue(l.subList(0,Math.min(n,l.size())).contains(expected.toLowerCase(Locale.ROOT)),q+" → "+l);
    }

    @Test void prefixOfAnUnfinishedWord(){assertTrue(labels("крок","ru").stream().limit(3).anyMatch(x->x.contains("крокодил")),""+labels("крок","ru"));within("lio","en","lion",2);top("моск","ru","москва");}
    @Test void typoInAWholeWord(){assertTrue(labels("shakespear","en").get(0).contains("shakespeare"));top("tchaikovksy","en","pyotr ilyich tchaikovsky");}
    @Test void multiWordPrefixes(){top("new yor","en","new york city");top("санкт пет","ru","санкт-петербург");}
    @Test void wrongKeyboardLayout(){top("vjcrdf","ru","москва");top("kjylj","en","london");}
    @Test void otherAlphabet(){within("moskva","ru","москва",2);}
    @Test void exactMatchIsAlwaysFirst(){top("лев","ru","лев");top("cat","en","cat");}
    @Test void caseSpacesPunctuationAndYo(){top("  САНКТ—ПЕТЕРБУРГ ","ru","санкт-петербург");top("ёж","ru",labels("еж","ru").get(0));}
    @Test void garbageSuggestsNothingOrLittle(){assertTrue(labels("qqqqzzzx","en").isEmpty());assertTrue(labels("","en").isEmpty());assertTrue(labels("   ","ru").isEmpty());}

    @Test void shortWordsAreNotFuzzed(){
        var ac=new SmartAutocomplete(List.of(new SmartAutocomplete.Entry("a","Cat","Кошка",List.of(),.5),new SmartAutocomplete.Entry("b","Bat","Летучая мышь",List.of(),.5)));
        // "cot" is one edit from "cat" but 3 letters never get typo suggestions
        assertTrue(ac.suggest("cot","en",5).isEmpty());
        assertEquals("a",ac.suggest("cat","en",5).get(0).id());
    }
    @Test void ambiguousLabelsStaySeparateEntities(){
        var ac=new SmartAutocomplete(List.of(new SmartAutocomplete.Entry("Q35694","Jaguar","Ягуар",List.of(),.6),new SmartAutocomplete.Entry("Q30172","Jaguar Cars","Ягуар",List.of("Jaguar"),.5)));
        var r=ac.suggest("jaguar","en",5);assertEquals(2,r.size());assertNotEquals(r.get(0).id(),r.get(1).id());
    }
    @Test void suggestionsDoNotDependOnAnyQuestion(){
        // the API has no question parameter: the same input gives the same list, whatever is being played
        assertEquals(AC.suggest("ко","ru",6),AC.suggest("ко","ru",6));
    }

    @Test void latencyOnTheRealDictionary(){
        String[] qs={"к","кр","крок","крокадил","хамилион","new yor","shakespear","vjcrdf","власт кол","tig","pingvin","санкт пет","ab","zz"};
        for(int i=0;i<200;i++)for(String q:qs)AC.suggest(q,"ru",6); // warm up
        long[] t=new long[qs.length*100];int k=0;
        for(int i=0;i<100;i++)for(String q:qs){long a=System.nanoTime();AC.suggest(q,i%2==0?"ru":"en",6);t[k++]=System.nanoTime()-a;}
        Arrays.sort(t);double p95=t[(int)(t.length*.95)]/1e6;
        System.out.printf("[autocomplete] entities=%d terms=%d words=%d p50=%.3fms p95=%.3fms%n",AC.entities(),AC.terms(),AC.distinctWords(),t[t.length/2]/1e6,p95);
        assertTrue(p95<30,"p95 "+p95+" ms");
    }
    // independent examples from the brief (not generated from the data the engine is built on)
    static void topIn(String q,String lang,String expected){var c=AC.complete(q,lang);var l=c.items().stream().map(x->x.label().toLowerCase(Locale.ROOT)).toList();
        assertTrue(!l.isEmpty()&&l.get(0).contains(expected.toLowerCase(Locale.ROOT)),q+" -> "+l+" ghost="+c.ghost());}
    @Test void briefExamples(){
        topIn("arnold schwar","en","schwarzenegger");topIn("schwarzeneger","en","schwarzenegger");topIn("lionel mess","en","messi");
        topIn("new zeland","en","new zealand");topIn("пингвин импер","ru","императорский пингвин");topIn("шварцнегер","ru","шварц");
        topIn("леонардо ди кап","ru","ди каприо");topIn("vjcrdf","ru","москва");topIn("ьщысщц","en","moscow");topIn("christoper nolan","en","nolan");
    }
    @Test void ghostOnlyWhenConfidentAndNeverForTypos(){
        assertEquals("zenegger",AC.complete("arnold schwar","en").ghost());
        assertEquals("",AC.complete("schwarzeneger","en").ghost(),"a correction is offered as a row, never typed into the field");
        assertEquals("",AC.complete("a","en").ghost());assertTrue(AC.complete("a","en").items().isEmpty(),"one letter shows nothing");
        assertTrue(AC.complete("ко","ru").items().size()<=3,"never long lists");
    }
}
