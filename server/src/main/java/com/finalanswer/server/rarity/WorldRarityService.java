package com.finalanswer.server.rarity;

import com.finalanswer.server.game.rareminds.*;
import com.google.gson.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;

/**
 * RARE MINDS: WORLD — the Wikidata bank played with safe validation and adaptive rarity.
 *
 * <p>Persistence (directory {@code -Dworld.rarity.dir}, env {@code WORLD_RARITY_DIR}, default {@code ~/.finalanswer/world_rarity}):
 * <ul><li>{@code events.jsonl}: every answer event, appended (one line, flushed); replayed at start, so deduplication and
 * all guards apply again on restart;</li>
 * <li>{@code snapshot.json}: the current prices (atomic write). A match takes the snapshot current at its start.</li></ul>
 * Recompute happens when a match ends, so prices change between matches only.
 */
public final class WorldRarityService {
    private final GeneratedBank bank;private final AdaptiveRarity engine;private final Path dir;
    private final CuratedAnswerValidator candidates;private final SafeAnswerValidator validator;
    private final byte[] salt;private final QuestionSelector selector;

    WorldRarityService(GeneratedBank bank,Path dir,AdaptiveRarity.Config config){
        this.bank=bank;this.dir=dir;
        Map<String,Map<String,Double>> prior=new HashMap<>();
        for(var q:bank.playableQuestions()){Map<String,Double> m=new HashMap<>();for(var a:q.answers())m.put(a.id(),a.prior());prior.put(q.id(),m);}
        engine=new AdaptiveRarity(prior,config,System.currentTimeMillis());
        candidates=new CuratedAnswerValidator(bank.playableQuestions());
        validator=new SafeAnswerValidator(candidates,GeneratedBank.autocomplete());
        selector=new QuestionSelector(bank,dir.resolve("question_usage.tsv"));
        salt=loadSalt();replay();
    }

    private static WorldRarityService instance;
    public static synchronized WorldRarityService get(){
        if(instance==null){String p=System.getProperty("world.rarity.dir",System.getenv().getOrDefault("WORLD_RARITY_DIR",""));
            instance=new WorldRarityService(GeneratedBank.load(),p.isBlank()?Path.of(System.getProperty("user.home"),".finalanswer","world_rarity"):Path.of(p),configured());}
        return instance;
    }
    /** -Dworld.rarity.mode=HYBRID|INITIAL|ADAPTIVE, -Dworld.rarity.learning=false switches learning off */
    static AdaptiveRarity.Config configured(){var d=AdaptiveRarity.Config.DEFAULT;
        return new AdaptiveRarity.Config(AdaptiveRarity.Mode.valueOf(System.getProperty("world.rarity.mode",d.mode().name())),d.n0(),d.minObservations(),d.maxStep(),!"false".equals(System.getProperty("world.rarity.learning")));}

    public AdaptiveRarity engine(){return engine;}
    public AnswerValidator validator(){return validator;}

    /** A new WORLD match: 8 distinct generated questions, safe validation, prices from the current snapshot. */
    public RareMindsSession newSession(List<String> seats,RarityStats stats,Random random,long now,RareMindsSession.Format format,boolean race,boolean testMatch){
        List<RareQuestion> pick=selector.pick(RareRules.QUESTIONS,random);
        AdaptiveRarity.Snapshot snap=engine.current();
        RareRules.Pricer pricer=(q,a)->{var s=snap.get(q.id(),a);return Rarity.ofShare(s==null?a(q,a):s.share());};
        var session=new RareMindsSession(seats,pick,validator,candidates,stats,pricer,RareMindsSession.Edition.WORLD,timing(),now,format,random,race);
        int version=snap.version();
        session.onResolved((sid,q,o,results,seated,startedAt,answeredAt)->{
            for(String p:seated){var r=results.get(p);var row=o.row(p);if(row==null)continue;
                AdaptiveRarity.Outcome oc=row.text().isEmpty()?AdaptiveRarity.Outcome.SKIPPED:r!=null&&r.valid()?AdaptiveRarity.Outcome.CORRECT:AdaptiveRarity.Outcome.WRONG;
                var ev=new AdaptiveRarity.Event(sid+"|"+q.id()+"|"+p,sid,hash(p),q.id(),1,oc==AdaptiveRarity.Outcome.CORRECT?r.answerId():null,oc,null,false,testMatch,inhuman(startedAt,answeredAt.get(p)),System.currentTimeMillis());
                if(engine.record(ev))append(ev,version);}
            if(o.question()==RareRules.QUESTIONS)recompute("after match "+sid);
        });
        return session;
    }
    /** an answer locked faster than a person can read the question and type is treated as a bot: never learned from */
    static final long MIN_HUMAN_MS=1500;
    static boolean inhuman(long startedAt,Long answeredAt){return answeredAt!=null&&answeredAt-startedAt<MIN_HUMAN_MS;}
    /** WORLD answer window: -Drareminds.world.answerMs (default 25 s, Krillion style: many tries per question) */
    static RareMindsSession.Timing timing(){var d=RareMindsSession.Timing.DEFAULT;long ms=Long.getLong("rareminds.world.answerMs",25000);
        return new RareMindsSession.Timing(d.introMs(),ms,d.lockedMs(),d.revealMs(),d.finalRevealMs(),d.resultsMs(),d.graceMs());}
    private static double a(RareQuestion q,String id){var x=q.answer(id);return x==null?1e-6:x.prior();}

    public synchronized AdaptiveRarity.Snapshot recompute(String note){
        var s=engine.recompute(System.currentTimeMillis(),note);writeSnapshot(s);return s;
    }

    // ------------------------------------------------------------------ persistence
    private Path events(){return dir.resolve("events.jsonl");}
    private synchronized void append(AdaptiveRarity.Event e,int snapshot){
        try{Files.createDirectories(dir);JsonObject o=new JsonObject();
            o.addProperty("id",e.eventId());o.addProperty("match",e.matchId());o.addProperty("player",e.playerHash());o.addProperty("q",e.questionId());
            o.addProperty("qv",e.questionVersion());if(e.entityId()!=null)o.addProperty("e",e.entityId());o.addProperty("out",e.outcome().name());
            o.addProperty("test",e.testMatch());o.addProperty("at",e.at());o.addProperty("snapshot",snapshot);o.addProperty("ac",SmartAutocomplete.VERSION);o.addProperty("algo",bank.algorithm);
            Files.writeString(events(),o+"\n",StandardCharsets.UTF_8,StandardOpenOption.CREATE,StandardOpenOption.APPEND);
        }catch(IOException ex){System.out.println("[world-rarity] could not append event: "+ex.getMessage());}
    }
    private void replay(){
        if(!Files.isRegularFile(events()))return;int n=0;
        try(BufferedReader r=Files.newBufferedReader(events(),StandardCharsets.UTF_8)){String line;while((line=r.readLine())!=null){if(line.isBlank())continue;
            try{JsonObject o=JsonParser.parseString(line).getAsJsonObject();
                engine.record(new AdaptiveRarity.Event(o.get("id").getAsString(),o.get("match").getAsString(),o.get("player").getAsString(),o.get("q").getAsString(),o.get("qv").getAsInt(),
                    o.has("e")?o.get("e").getAsString():null,AdaptiveRarity.Outcome.valueOf(o.get("out").getAsString()),null,false,o.get("test").getAsBoolean(),false,o.get("at").getAsLong()));n++;}
            catch(RuntimeException bad){System.out.println("[world-rarity] skipped a corrupt event line");}}}
        catch(IOException e){System.out.println("[world-rarity] events unreadable: "+e.getMessage());}
        if(n>0){var s=engine.recompute(System.currentTimeMillis(),"replayed "+n+" events at start");writeSnapshot(s);}
    }
    private void writeSnapshot(AdaptiveRarity.Snapshot s){
        try{Files.createDirectories(dir);JsonObject root=new JsonObject();root.addProperty("version",s.version());root.addProperty("createdAt",s.createdAt());root.addProperty("note",s.note());
            JsonObject qs=new JsonObject();for(var q:s.shares().entrySet()){JsonObject m=new JsonObject();for(var e:q.getValue().entrySet()){JsonArray a=new JsonArray();a.add(e.getValue().share());a.add(e.getValue().source());m.add(e.getKey(),a);}qs.add(q.getKey(),m);}
            root.add("shares",qs);Path tmp=dir.resolve("snapshot.json.tmp");Files.writeString(tmp,root.toString(),StandardCharsets.UTF_8);
            Files.move(tmp,dir.resolve("snapshot.json"),StandardCopyOption.REPLACE_EXISTING,StandardCopyOption.ATOMIC_MOVE);
        }catch(IOException e){System.out.println("[world-rarity] could not save snapshot: "+e.getMessage());}
    }
    /** Player ids are hashed with a server secret before they are stored. */
    private String hash(String player){
        try{MessageDigest d=MessageDigest.getInstance("SHA-256");d.update(salt);byte[] h=d.digest(player.getBytes(StandardCharsets.UTF_8));
            StringBuilder b=new StringBuilder();for(int i=0;i<12;i++)b.append(String.format("%02x",h[i]));return b.toString();}
        catch(java.security.NoSuchAlgorithmException e){throw new IllegalStateException(e);}
    }
    private byte[] loadSalt(){
        Path f=dir.resolve("salt");
        try{if(Files.isRegularFile(f))return Files.readAllBytes(f);byte[] s=new byte[32];new java.security.SecureRandom().nextBytes(s);Files.createDirectories(dir);Files.write(f,s);return s;}
        catch(IOException e){byte[] s=new byte[32];new java.security.SecureRandom().nextBytes(s);return s;}
    }
}
