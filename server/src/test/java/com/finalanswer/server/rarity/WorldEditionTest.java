package com.finalanswer.server.rarity;

import static org.junit.jupiter.api.Assertions.*;

import com.finalanswer.server.game.rareminds.*;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;

/** A whole RARE MINDS: WORLD match on the real generated bank, with persistence and frozen prices. */
class WorldEditionTest {
    @Test void fullMatchLearnsOnlyAfterItEndsAndSurvivesARestart() throws Exception{
        Path dir=Files.createTempDirectory("world-rarity");
        var cfg=new AdaptiveRarity.Config(AdaptiveRarity.Mode.HYBRID,5,0,1e9,true);
        var svc=new WorldRarityService(GeneratedBank.load(),dir,cfg);
        int v0=svc.engine().current().version();
        var s=svc.newSession(List.of("a","b","c"),new RarityStats.Memory(),new Random(3),0,RareMindsSession.Format.CLASSIC,false,false);
        assertEquals(RareMindsSession.Edition.WORLD,s.edition);
        Set<String> cats=new HashSet<>();long t=0;
        s.tick(t+=RareMindsSession.Timing.DEFAULT.introMs());
        for(int q=1;q<=RareRules.QUESTIONS;q++){
            RareQuestion cur=s.currentQuestion();cats.add(cur.category());
            var top=cur.answers().stream().filter(x->x.aliases().contains(x.labelEn())&&x.aliases().contains(x.labelRu())&&!x.labelEn().equals(x.labelRu())).max(Comparator.comparingDouble(RareQuestion.Answer::prior)).get(); // both names unambiguous
            String en=top.labelEn(),ru=top.labelRu();
            s.submit("a","r"+q+"a",q,en,false,t+2010);     // English
            s.submit("b","r"+q+"b",q,ru,false,t+2020);     // Russian, same entity -> a collision
            s.submit("c","r"+q+"c",q,"qqqzzz",false,t+2030); // wrong
            s.tick(t+=RareMindsSession.Timing.DEFAULT.answerMs()+1);
            var o=s.outcomes().get(q-1);
            assertEquals(o.row("a").answerId(),o.row("b").answerId(),"en/ru are one entity: "+en+" / "+ru);
            assertTrue(o.row("a").collided()&&o.row("b").collided());
            assertFalse(o.row("c").valid());
            assertEquals(v0,svc.engine().current().version()+(q==RareRules.QUESTIONS?-1:0),"prices only move after the match");
            s.tick(t+=RareMindsSession.Timing.DEFAULT.lockedMs());
            s.tick(t+=q==RareRules.QUESTIONS?RareMindsSession.Timing.DEFAULT.finalRevealMs():RareMindsSession.Timing.DEFAULT.revealMs());
        }
        assertEquals(RareRules.QUESTIONS,cats.size(),"8 different categories");
        assertTrue(Files.size(dir.resolve("events.jsonl"))>0);assertTrue(Files.isRegularFile(dir.resolve("snapshot.json")));
        assertFalse(Files.readString(dir.resolve("events.jsonl")).contains("\"player\":\"a\""),"player ids are hashed");
        // a restart replays the events: the same 16 correct answers, duplicates refused
        var again=new WorldRarityService(GeneratedBank.load(),dir,cfg);
        for(var q:s.outcomes()){String qid=svc.engine().current().shares().keySet().stream().filter(k->again.engine().stats(k).shown()>0&&svc.engine().stats(k).shown()==again.engine().stats(k).shown()).findAny().orElse(null);assertNotNull(qid);}
        assertEquals(svc.engine().current().shares().keySet().stream().mapToLong(k->svc.engine().stats(k).correct()).sum(),
                     again.engine().current().shares().keySet().stream().mapToLong(k->again.engine().stats(k).correct()).sum());
        assertEquals(16,again.engine().current().shares().keySet().stream().mapToLong(k->again.engine().stats(k).correct()).sum());
    }
    @Test void testMatchesNeverTeach() throws Exception{
        Path dir=Files.createTempDirectory("world-rarity");
        var svc=new WorldRarityService(GeneratedBank.load(),dir,new AdaptiveRarity.Config(AdaptiveRarity.Mode.HYBRID,5,0,1e9,true));
        var s=svc.newSession(List.of("a","b"),new RarityStats.Memory(),new Random(1),0,RareMindsSession.Format.CLASSIC,false,true);
        long t=RareMindsSession.Timing.DEFAULT.introMs();s.tick(t);
        String ans=s.currentQuestion().answers().get(0).labelEn();s.submit("a","x",1,ans,false,t+5);
        s.tick(t+RareMindsSession.Timing.DEFAULT.answerMs()+1);
        assertEquals(2,svc.engine().rejectedEvents()); // both players' events refused: test match
        assertFalse(Files.exists(dir.resolve("events.jsonl"))&&Files.size(dir.resolve("events.jsonl"))>0);
    }
    @Test void instantAnswersCountAsBots(){
        assertTrue(WorldRarityService.inhuman(0,300L));assertFalse(WorldRarityService.inhuman(0,4000L));assertFalse(WorldRarityService.inhuman(0,null));
    }
}
