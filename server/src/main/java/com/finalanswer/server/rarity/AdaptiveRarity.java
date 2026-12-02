package com.finalanswer.server.rarity;

import java.util.*;

/**
 * Adaptive rarity: the preliminary prior gradually gives way to what players actually answer.
 *
 * <h2>Model</h2>
 * For one question the answers are a categorical distribution with a Dirichlet prior whose concentration is
 * {@code N0·P0(e)}. After {@code C(e)} valid answers e out of {@code N} valid answers the posterior mean is
 * <pre>P(e) = (N0·P0(e) + C(e)) / (N0 + N)</pre>
 * which is exactly the blend asked for in the brief, and it still sums to 1 over the answers. N counts VALID answers
 * (not shows): a wrong or skipped answer says nothing about which valid answer people think of, and counting it
 * would make every valid answer look rarer as a question gets harder. Shows, wrong and skipped answers are kept as
 * question statistics for diagnostics.
 *
 * <h2>Modes</h2> INITIAL (prior only), HYBRID (the blend above), ADAPTIVE (data only once a question has
 * {@code minObservations}: {@code (C+½)/(N+½K)}, Jeffreys smoothing; prior before that), MANUAL / LOCKED per answer
 * or question (fixed share, never touched by learning).
 *
 * <h2>Stability</h2> events are deduplicated (event id, and one answer per match+player+question), test matches
 * and bots are dropped, one player counts at most once per question per day, nothing moves below
 * {@code minObservations}, and one recompute cycle can move a share by at most ×{@code maxStep}. Every recompute
 * produces a new immutable {@link Snapshot}; a match keeps the snapshot it started with, earlier snapshots can be
 * restored with {@link #rollback}. Learning can be switched off entirely.
 */
public final class AdaptiveRarity {
    public enum Mode {INITIAL,HYBRID,ADAPTIVE,MANUAL,LOCKED}
    public enum Outcome {CORRECT,WRONG,SKIPPED}
    public record Config(Mode mode,double n0,int minObservations,double maxStep,boolean learning){
        public static final Config DEFAULT=new Config(Mode.HYBRID,300,40,2.0,true);
        public Config{if(n0<=0||minObservations<0||maxStep<1)throw new IllegalArgumentException("bad adaptive config");}
    }
    /** One player answer. {@code entityId} is null for wrong or skipped answers. */
    public record Event(String eventId,String matchId,String playerHash,String questionId,int questionVersion,String entityId,
                        Outcome outcome,String lang,boolean fromSuggestion,boolean testMatch,boolean bot,long at){}
    public record Share(double share,String source){}
    /** Immutable prices of one moment. */
    public record Snapshot(int version,long createdAt,String note,Map<String,Map<String,Share>> shares){
        public Share get(String q,String e){var m=shares.get(q);return m==null?null:m.get(e);}
    }
    public record QuestionStats(long shown,long correct,long wrong,long skipped){}

    private final Map<String,Map<String,Double>> prior;           // question -> entity -> P0 (sums to 1)
    private Config config;
    private final Map<String,Map<String,Long>> counts=new HashMap<>();
    private final Map<String,Map<String,Long>> countsByLang=new HashMap<>();
    private final Map<String,long[]> qstats=new HashMap<>();
    private final Set<String> seenEvents=new HashSet<>(),seenAnswers=new HashSet<>(),seenDaily=new HashSet<>();
    private final Map<String,Double> overrides=new HashMap<>();   // "q|e" or "q|*" -> fixed share
    private final Map<String,Mode> overrideMode=new HashMap<>();
    private final List<Snapshot> history=new ArrayList<>();
    private long rejected;

    public AdaptiveRarity(Map<String,Map<String,Double>> prior,Config config,long now){
        Map<String,Map<String,Double>> p=new HashMap<>();
        for(var q:prior.entrySet()){double sum=0;for(double v:q.getValue().values()){if(!(v>0))throw new IllegalArgumentException("prior must be > 0: "+q.getKey());sum+=v;}
            Map<String,Double> m=new HashMap<>();for(var e:q.getValue().entrySet())m.put(e.getKey(),e.getValue()/sum);p.put(q.getKey(),Map.copyOf(m));}
        this.prior=Map.copyOf(p);this.config=config;
        history.add(build(1,now,"initial prior",null));
    }

    public synchronized Config config(){return config;}
    public synchronized void configure(Config c){config=c;}
    public synchronized Snapshot current(){return history.get(history.size()-1);}
    public synchronized List<Snapshot> history(){return List.copyOf(history);}
    public synchronized long rejectedEvents(){return rejected;}

    /** @return true when the event was counted */
    public synchronized boolean record(Event ev){
        if(ev.eventId()==null||!seenEvents.add(ev.eventId())){rejected++;return false;}           // repeated delivery
        if(ev.testMatch()||ev.bot()){rejected++;return false;}                                   // never learn from tests or bots
        if(!prior.containsKey(ev.questionId())){rejected++;return false;}
        if(!seenAnswers.add(ev.matchId()+"|"+ev.playerHash()+"|"+ev.questionId())){rejected++;return false;} // one answer per match
        long[] s=qstats.computeIfAbsent(ev.questionId(),k->new long[4]);s[0]++;
        switch(ev.outcome()){case CORRECT->s[1]++;case WRONG->s[2]++;case SKIPPED->s[3]++;}
        if(ev.outcome()!=Outcome.CORRECT||ev.entityId()==null)return true;
        if(!prior.get(ev.questionId()).containsKey(ev.entityId())){rejected++;return false;}
        long day=Math.floorDiv(ev.at(),86_400_000L);
        if(!seenDaily.add(ev.playerHash()+"|"+ev.questionId()+"|"+day)){rejected++;return false;} // replaying a question all day counts once
        counts.computeIfAbsent(ev.questionId(),k->new HashMap<>()).merge(ev.entityId(),1L,Long::sum);
        countsByLang.computeIfAbsent(ev.questionId()+"|"+(ev.lang()==null?"?":ev.lang()),k->new HashMap<>()).merge(ev.entityId(),1L,Long::sum);
        return true;
    }

    public synchronized QuestionStats stats(String q){long[] s=qstats.getOrDefault(q,new long[4]);return new QuestionStats(s[0],s[1],s[2],s[3]);}
    /** Diagnostics only: per language counts never change points (one global price for every language). */
    public synchronized Map<String,Long> countsByLang(String q,String lang){return Map.copyOf(countsByLang.getOrDefault(q+"|"+lang,Map.of()));}

    public synchronized void setManual(String q,String e,double share){overrides.put(q+"|"+e,share);overrideMode.put(q+"|"+e,Mode.MANUAL);}
    public synchronized void lock(String q,String e){Share s=current().get(q,e);if(s!=null){overrides.put(q+"|"+e,s.share());overrideMode.put(q+"|"+e,Mode.LOCKED);}}
    public synchronized void clearOverride(String q,String e){overrides.remove(q+"|"+e);overrideMode.remove(q+"|"+e);}

    /** New snapshot from the current statistics (no change when learning is off, apart from overrides). */
    public synchronized Snapshot recompute(long now,String note){
        Snapshot s=build(current().version()+1,now,note,current());history.add(s);return s;
    }
    /** Make an earlier snapshot current again (a copy with a new version number, so history only grows). */
    public synchronized Snapshot rollback(int version,long now){
        for(Snapshot s:history)if(s.version()==version){Snapshot r=new Snapshot(current().version()+1,now,"rollback to v"+version,s.shares());history.add(r);return r;}
        throw new IllegalArgumentException("no snapshot v"+version);
    }

    private Snapshot build(int version,long now,String note,Snapshot prev){
        Map<String,Map<String,Share>> out=new HashMap<>();
        for(var q:prior.entrySet()){String qid=q.getKey();Map<String,Long> c=counts.getOrDefault(qid,Map.of());
            long n=0;for(long v:c.values())n+=v;int k=q.getValue().size();
            boolean learn=config.learning()&&n>=config.minObservations();
            Map<String,Share> m=new HashMap<>();
            for(var e:q.getValue().entrySet()){String eid=e.getKey();double p0=e.getValue();long ce=c.getOrDefault(eid,0L);
                String key=qid+"|"+eid;
                if(overrides.containsKey(key)){m.put(eid,new Share(overrides.get(key),overrideMode.get(key).name().toLowerCase(Locale.ROOT)));continue;}
                double target;String src;
                if(!learn||config.mode()==Mode.INITIAL){target=p0;src="prior";}
                else if(config.mode()==Mode.ADAPTIVE){target=(ce+.5)/(n+.5*k);src="adaptive";}
                else{target=(config.n0()*p0+ce)/(config.n0()+n);src="hybrid";}
                Share old=prev==null?null:prev.get(qid,eid);
                if(old!=null&&learn){double lo=old.share()/config.maxStep(),hi=old.share()*config.maxStep();target=Math.max(lo,Math.min(hi,target));}
                m.put(eid,new Share(target,src));}
            out.put(qid,Map.copyOf(m));}
        return new Snapshot(version,now,note,Map.copyOf(out));
    }

    /** Tier boundaries (lower share bounds, rarest last) — loaded from configuration, not code. */
    public record Tier(String code,int points,double minShare){}
    public static Tier tierOf(double share,List<Tier> tiers){for(Tier t:tiers)if(share>=t.minShare())return t;return tiers.get(tiers.size()-1);}
}
