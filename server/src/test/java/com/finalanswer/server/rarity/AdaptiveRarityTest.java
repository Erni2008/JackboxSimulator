package com.finalanswer.server.rarity;

import static org.junit.jupiter.api.Assertions.*;

import com.finalanswer.server.rarity.AdaptiveRarity.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class AdaptiveRarityTest {
    static final Map<String,Map<String,Double>> PRIOR=Map.of("q",Map.of("cat",.5,"dog",.3,"okapi",.2));
    static int n=0;
    static Event ok(String match,String player,String e,String lang,long at){return new Event("ev"+(n++),match,player,"q",1,e,Outcome.CORRECT,lang,false,false,false,at);}

    @Test void startsFromThePriorAndSharesSumToOne(){
        var r=new AdaptiveRarity(PRIOR,Config.DEFAULT,0);
        assertEquals(.5,r.current().get("q","cat").share(),1e-9);
        assertEquals("prior",r.current().get("q","cat").source());
    }
    @Test void hybridBlendFollowsTheFormulaAndStaysADistribution(){
        var r=new AdaptiveRarity(PRIOR,new Config(Mode.HYBRID,10,0,1e9,true),0);
        for(int i=0;i<30;i++)r.record(ok("m"+i,"p"+i,"okapi","en",0));
        var s=r.recompute(1,"t");
        assertEquals((10*.2+30)/(10+30.0),s.get("q","okapi").share(),1e-9);
        double sum=s.shares().get("q").values().stream().mapToDouble(Share::share).sum();assertEquals(1,sum,1e-9);
    }
    @Test void nothingMovesBelowTheMinimumAndStepsAreBounded(){
        var r=new AdaptiveRarity(PRIOR,new Config(Mode.HYBRID,10,50,2,true),0);
        for(int i=0;i<49;i++)r.record(ok("m"+i,"p"+i,"okapi","en",0));
        assertEquals(.2,r.recompute(1,"few").get("q","okapi").share(),1e-9);
        for(int i=49;i<400;i++)r.record(ok("m"+i,"p"+i,"okapi","en",0));
        assertEquals(.4,r.recompute(2,"capped").get("q","okapi").share(),1e-9); // ×2 at most per cycle
    }
    @Test void duplicatesTestsBotsAndStuffingAreRejected(){
        var r=new AdaptiveRarity(PRIOR,Config.DEFAULT,0);
        Event e=ok("m1","p1","dog","ru",0);
        assertTrue(r.record(e));assertFalse(r.record(e));                                    // same event again
        assertFalse(r.record(ok("m1","p1","cat","ru",0)));                                    // second answer in one match
        assertFalse(r.record(ok("m2","p1","dog","ru",1000)));                                 // same player, same question, same day
        assertTrue(r.record(ok("m3","p1","dog","ru",2*86_400_000L)));                         // next day counts again
        assertFalse(r.record(new Event("x1","m4","p9","q",1,"dog",Outcome.CORRECT,"en",false,true,false,0)));  // test match
        assertFalse(r.record(new Event("x2","m5","p8","q",1,"dog",Outcome.CORRECT,"en",false,false,true,0)));  // bot
        assertFalse(r.record(ok("m6","p7","unicorn","en",0)));                                // not an answer of the question
        assertEquals(6,r.rejectedEvents());
    }
    @Test void allLanguagesShareOnePrice(){
        var r=new AdaptiveRarity(PRIOR,new Config(Mode.HYBRID,10,0,1e9,true),0);
        r.record(ok("m1","a","dog","ru",0));r.record(ok("m2","b","dog","en",0));
        var s=r.recompute(1,"t");
        assertEquals((10*.3+2)/12.0,s.get("q","dog").share(),1e-9);
        assertEquals(1L,r.countsByLang("q","ru").get("dog"));assertEquals(1L,r.countsByLang("q","en").get("dog"));
    }
    @Test void aMatchKeepsItsSnapshotAndRollbackRestores(){
        var r=new AdaptiveRarity(PRIOR,new Config(Mode.HYBRID,10,0,1e9,true),0);
        Snapshot match=r.current();
        for(int i=0;i<20;i++)r.record(ok("m"+i,"p"+i,"okapi","en",0));
        Snapshot next=r.recompute(1,"after");
        assertEquals(.2,match.get("q","okapi").share(),1e-9);                                // the running match does not move
        assertNotEquals(match.get("q","okapi").share(),next.get("q","okapi").share());
        Snapshot back=r.rollback(1,2);
        assertEquals(.2,back.get("q","okapi").share(),1e-9);assertEquals(3,back.version());
    }
    @Test void manualLockedAndDisabledLearning(){
        var r=new AdaptiveRarity(PRIOR,new Config(Mode.HYBRID,10,0,1e9,true),0);
        r.setManual("q","cat",.01);r.lock("q","dog");
        for(int i=0;i<50;i++)r.record(ok("m"+i,"p"+i,"dog","en",0));
        var s=r.recompute(1,"t");
        assertEquals(.01,s.get("q","cat").share(),1e-12);assertEquals("manual",s.get("q","cat").source());
        assertEquals(.3,s.get("q","dog").share(),1e-12);assertEquals("locked",s.get("q","dog").source());
        r.configure(new Config(Mode.HYBRID,10,0,1e9,false));
        assertEquals(.2,r.recompute(2,"off").get("q","okapi").share(),1e-12);
    }
    @Test void adaptiveModeUsesDataOnly(){
        var r=new AdaptiveRarity(PRIOR,new Config(Mode.ADAPTIVE,10,10,1e9,true),0);
        for(int i=0;i<10;i++)r.record(ok("m"+i,"p"+i,"cat","en",0));
        assertEquals((10+.5)/(10+1.5),r.recompute(1,"t").get("q","cat").share(),1e-9);
    }
    @Test void tiersComeFromConfiguration(){
        var tiers=List.of(new Tier("COMMON",10,.05),new Tier("RARE",40,.008),new Tier("MYTHIC",100,0));
        assertEquals("COMMON",AdaptiveRarity.tierOf(.2,tiers).code());assertEquals("RARE",AdaptiveRarity.tierOf(.01,tiers).code());assertEquals("MYTHIC",AdaptiveRarity.tierOf(1e-6,tiers).code());
    }
}
