package com.finalanswer.server.rarity;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class QuestionSelectorTest {
    @Test void matchesAreVariedAndTheWholeBankRotates() throws Exception{
        var bank=GeneratedBank.load();Path f=Files.createTempDirectory("sel").resolve("usage.tsv");
        var sel=new QuestionSelector(bank,f);Random r=new Random(5);
        int n=bank.playableQuestions().size(),matches=n/8;Map<String,Integer> uses=new HashMap<>();List<Set<String>> recent=new ArrayList<>();
        for(int m=0;m<matches;m++){var pick=sel.pick(8,r);
            assertEquals(8,pick.size());assertEquals(8,new HashSet<>(pick).size(),"no repeat inside a match");
            Set<String> fam=new HashSet<>();for(var q:pick)assertTrue(fam.add(bank.family(q.id())),"one per family: "+bank.family(q.id()));
            long cats=pick.stream().map(q->q.category()).distinct().count();assertTrue(cats>=6,"categories "+cats);
            long lang=pick.stream().filter(q->bank.answerLang(q.id())!=null).count();assertTrue(lang<=1);
            Set<String> ids=new HashSet<>();for(var q:pick){ids.add(q.id());uses.merge(q.id(),1,Integer::sum);}
            for(var prev:recent.subList(Math.max(0,recent.size()-3),recent.size()))assertTrue(Collections.disjoint(prev,ids),"no repeats from the last 3 matches");
            recent.add(ids);}
        // after n/8 matches most of the bank has been seen and nothing was played much more than the rest
        System.out.printf("[selector] bank=%d matches=%d distinct used=%d max uses=%d%n",n,matches,uses.size(),Collections.max(uses.values()));
        // the reachable maximum: one question per family per match, so a family of 35 directors needs 35 matches
        Map<String,Integer> famSize=new HashMap<>();for(var q:bank.playableQuestions())famSize.merge(bank.family(q.id()),1,Integer::sum);
        int bound=0;for(int sz:famSize.values())bound+=Math.min(sz,matches);
        Map<String,Integer> catSize=new HashMap<>();for(var q:bank.playableQuestions())catSize.merge(q.category(),1,Integer::sum);
        int byCat=0;for(int sz:catSize.values())byCat+=Math.min(sz,matches); // distinct categories per match
        bound=Math.min(Math.min(bound,byCat),matches*8);
        System.out.printf("[selector] reachable distinct=%d%n",bound);
        assertTrue(uses.size()>=bound*0.85,"coverage "+uses.size()+"/"+bound);
        assertTrue(Collections.max(uses.values())<=3);
        // persisted: a restart continues the rotation
        var again=new QuestionSelector(bank,f);assertEquals(matches,again.matches());
    }
}
