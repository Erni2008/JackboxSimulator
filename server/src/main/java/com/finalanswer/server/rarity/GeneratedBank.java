package com.finalanswer.server.rarity;

import com.finalanswer.server.game.rareminds.RareQuestion;
import com.finalanswer.server.game.rareminds.RareText;
import com.google.gson.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.GZIPInputStream;

/**
 * The runtime copy of the generated Wikidata bank ({@code /rarity/bank.json.gz}, built by tools/rarity/build_rarity_db.py).
 * Two products:
 * <ul><li>{@link #playableQuestions()}: reviewed questions as RARE MINDS questions (answer id = Wikidata item id,
 * prior share from the preliminary heuristic, every label and alias in every language);</li>
 * <li>{@link #autocomplete()}: the general dictionary over EVERY entity of the bank, reviewed or not, plus the curated
 * RARE MINDS answers — far wider than any one question, so typing letters never lists a question's answers.</li></ul>
 */
public final class GeneratedBank {
    public static final String RESOURCE="/rarity/bank.json.gz";
    private record Ent(String id,String en,String ru,long popularity,List<String> aliases){}
    private final Map<String,Ent> entities=new LinkedHashMap<>();
    private final List<RareQuestion> playable=new ArrayList<>();
    private final Map<String,String> family=new HashMap<>(),answerLang=new HashMap<>();
    private final Map<String,Double> difficulty=new HashMap<>();
    private final int questionsTotal;
    public final String algorithm;

    GeneratedBank(JsonObject root){
        algorithm=root.has("algorithm")?root.get("algorithm").getAsString():"?";
        for(JsonElement e:root.getAsJsonArray("entities")){JsonArray a=e.getAsJsonArray();List<String> al=new ArrayList<>();for(JsonElement x:a.get(4).getAsJsonArray())al.add(x.getAsString());
            entities.put(a.get(0).getAsString(),new Ent(a.get(0).getAsString(),a.get(1).getAsString(),a.get(2).getAsString(),a.get(3).getAsLong(),al));}
        JsonArray qs=root.getAsJsonArray("questions");questionsTotal=qs.size();
        for(JsonElement qe:qs){JsonObject q=qe.getAsJsonObject();if(!q.get("reviewed").getAsBoolean())continue;
            RareQuestion rq=question(q);if(rq!=null)playable.add(rq);}
    }

    /** Aliases claimed by two answers of the same question are dropped (never guessed); answers left without any are dropped. */
    private RareQuestion question(JsonObject q){
        JsonArray arr=q.getAsJsonArray("answers");
        // letter tasks accept only the names that meet the condition ("лиса" for 4 letters, not "лисица")
        JsonObject only=q.has("answerAliases")?q.getAsJsonObject("answerAliases"):null;
        java.util.function.Function<Ent,List<String>> namesOf=e->{if(only==null)return names(e);List<String> l=new ArrayList<>();if(only.has(e.id()))for(JsonElement n:only.getAsJsonArray(e.id()))l.add(n.getAsString());return l;};
        Map<String,Set<String>> owners=new HashMap<>();
        for(JsonElement x:arr){Ent e=entities.get(x.getAsJsonArray().get(0).getAsString());if(e==null)continue;for(String s:namesOf.apply(e))owners.computeIfAbsent(RareText.key(s),k->new HashSet<>()).add(e.id());}
        List<RareQuestion.Answer> out=new ArrayList<>();
        List<Double> shares=new ArrayList<>();for(JsonElement x:arr)shares.add(Math.max(1e-12,x.getAsJsonArray().get(1).getAsDouble())); // never a zero share (an old bundle rounded tiny ones to 0)
        List<Double> sorted=new ArrayList<>(shares);Collections.sort(sorted);
        int i=0;
        for(JsonElement x:arr){JsonArray a=x.getAsJsonArray();Ent e=entities.get(a.get(0).getAsString());double share=shares.get(i++);if(e==null)continue;
            List<String> keep=new ArrayList<>();for(String s:namesOf.apply(e)){String k=RareText.key(s);if(!k.isEmpty()&&owners.get(k).size()==1&&s.length()<=80)keep.add(s);}
            if(keep.isEmpty())continue;
            int pop=1+(int)Math.round(99.0*Collections.binarySearch(sorted,share)/Math.max(1,sorted.size()-1)); // percentile, a tie breaker only
            pop=Math.max(1,Math.min(100,pop));
            String en=e.en().isEmpty()?e.ru():e.en(),ru=e.ru().isEmpty()?e.en():e.ru();
            out.add(new RareQuestion.Answer(e.id(),en,ru,keep,pop,share));
        }
        if(out.size()<12)return null;
        String id=q.get("id").getAsString();
        family.put(id,q.has("family")?q.get("family").getAsString():id);
        if(q.has("answerLang"))answerLang.put(id,q.get("answerLang").getAsString());
        // difficulty 0..1: how much of the prior the 5 commonest answers hold (low = the obvious answers are few = hard)
        List<Double> sh=new ArrayList<>();for(var a:out)sh.add(a.prior());sh.sort(Collections.reverseOrder());double top=0,all=0;for(int k=0;k<sh.size();k++){all+=sh.get(k);if(k<5)top+=sh.get(k);}
        difficulty.put(id,Math.max(0,Math.min(1,1-top/Math.max(1e-9,all)))*.6+Math.min(1,12.0/out.size())*.4);
        return new RareQuestion(id,q.get("category").getAsString(),q.get("en").getAsString(),q.get("ru").getAsString(),out,q.has("typo")?q.get("typo").getAsInt():1);
    }
    private static List<String> names(Ent e){List<String> l=new ArrayList<>();if(!e.en().isEmpty())l.add(e.en());if(!e.ru().isEmpty())l.add(e.ru());l.addAll(SmartAutocomplete.withoutArticles(e.aliases()));return l;}

    public List<RareQuestion> playableQuestions(){return List.copyOf(playable);}
    /** questions of one family are near variants (one director, one country's cities): one per match */
    public String family(String questionId){return family.getOrDefault(questionId,questionId);}
    public String answerLang(String questionId){return answerLang.get(questionId);}
    public double difficulty(String questionId){return difficulty.getOrDefault(questionId,.5);}
    public int questionsTotal(){return questionsTotal;}
    public int entityCount(){return entities.size();}

    /** Dictionary entries for autocomplete: every generated entity plus the curated answers. */
    public List<SmartAutocomplete.Entry> dictionary(Collection<RareQuestion> curated){
        double max=1;for(Ent e:entities.values())max=Math.max(max,Math.log1p(e.popularity()));
        List<SmartAutocomplete.Entry> out=new ArrayList<>(entities.size()+1024);
        // plain words of letter tasks stay out of the dictionary: suggestions are for things, and words would only bloat memory
        for(Ent e:entities.values())if(!e.id().startsWith("w:"))out.add(new SmartAutocomplete.Entry(e.id(),e.en(),e.ru(),e.aliases(),Math.log1p(e.popularity())/max));
        Set<String> have=new HashSet<>();for(Ent e:entities.values())if(!e.id().startsWith("w:"))for(String s:names(e))have.add(SmartAutocomplete.search(s));
        for(RareQuestion q:curated)for(var a:q.answers()){
            if(entities.containsKey(a.id()))continue;
            if(have.contains(SmartAutocomplete.search(a.labelEn()))||have.contains(SmartAutocomplete.search(a.labelRu())))continue; // already known through Wikidata
            out.add(new SmartAutocomplete.Entry("rm:"+a.id(),a.labelEn(),a.labelRu(),a.aliases(),.35+.4*a.popularity()/100.0));
        }
        return out;
    }

    private static GeneratedBank cached;private static SmartAutocomplete ac;
    public static synchronized GeneratedBank load(){
        if(cached!=null)return cached;
        try(InputStream in=GeneratedBank.class.getResourceAsStream(RESOURCE)){
            if(in==null){System.out.println("[rarity] no generated bank on the classpath");return cached=new GeneratedBank(empty());}
            try(Reader r=new InputStreamReader(new GZIPInputStream(in),StandardCharsets.UTF_8)){return cached=new GeneratedBank(JsonParser.parseReader(r).getAsJsonObject());}
        }catch(IOException e){throw new UncheckedIOException(e);}
    }
    /** The shared autocomplete over the general dictionary (built once, read concurrently). */
    public static synchronized SmartAutocomplete autocomplete(){
        if(ac==null)ac=new SmartAutocomplete(load().dictionary(com.finalanswer.server.game.rareminds.RareQuestionBank.load().questions()));
        return ac;
    }
    private static JsonObject empty(){JsonObject o=new JsonObject();o.add("entities",new JsonArray());o.add("questions",new JsonArray());return o;}
}
