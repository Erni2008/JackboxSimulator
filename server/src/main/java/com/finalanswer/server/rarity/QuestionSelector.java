package com.finalanswer.server.rarity;

import com.finalanswer.server.game.rareminds.RareQuestion;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

/**
 * Picks the questions of one match so that the bank stays fresh after dozens of matches.
 * <ul><li>never a repeat inside a match;</li>
 * <li>least recently played first: every question remembers the match number it last appeared in (persisted), and
 * questions seen in the last {@code cooldown} matches are skipped while enough others remain;</li>
 * <li>8 different categories when the bank allows it, and never two questions of one family (two directors, two
 * countries' cities, two "ends with" tasks);</li>
 * <li>difficulty balance: easy, medium and hard thirds of the bank are mixed 3 / 3 / 2;</li>
 * <li>at most one fixed language task (an English word or a Russian word task) per match.</li></ul>
 * Randomness only breaks ties inside these rules.
 */
public final class QuestionSelector {
    private final GeneratedBank bank;private final Path file;
    private final Map<String,Long> lastPlayed=new HashMap<>();private long match;

    public QuestionSelector(GeneratedBank bank,Path file){this.bank=bank;this.file=file;load();}

    public synchronized List<RareQuestion> pick(int count,Random random){
        List<RareQuestion> all=new ArrayList<>(bank.playableQuestions());
        if(all.size()<count)throw new IllegalStateException("bank has "+all.size()+" playable questions, need "+count);
        match++;
        long cooldown=Math.max(1,all.size()/count/2); // half a full rotation
        Collections.shuffle(all,random);
        all.sort(Comparator.comparingLong(q->lastPlayed.getOrDefault(q.id(),Long.MIN_VALUE/2))); // stable: shuffle breaks ties
        List<Double> d=new ArrayList<>();for(var q:all)d.add(bank.difficulty(q.id()));Collections.sort(d);
        double t1=d.get(d.size()/3),t2=d.get(2*d.size()/3);
        int[] want={3,3,count-6};int[] have=new int[3];
        List<RareQuestion> pick=new ArrayList<>();Set<String> cats=new HashSet<>(),fams=new HashSet<>();boolean lang=false;
        for(int pass=0;pass<4&&pick.size()<count;pass++)
            for(var q:all){if(pick.size()>=count)break;if(pick.contains(q))continue;
                boolean fresh=match-lastPlayed.getOrDefault(q.id(),Long.MIN_VALUE/2)>cooldown;
                double x=bank.difficulty(q.id());int band=x<t1?0:x<t2?1:2;
                boolean isLang=bank.answerLang(q.id())!=null;
                if(fams.contains(bank.family(q.id())))continue;                       // never two of one family
                // never a question from the last 3 matches (when the bank is big enough); then relax in this order:
                // difficulty balance, freshness (cooldown), categories, the one language task rule
                long ago=match-lastPlayed.getOrDefault(q.id(),Long.MIN_VALUE/2);
                if(ago<=3&&all.size()>=count*4)continue;
                if(pass<1&&have[band]>=want[band])continue;
                if(pass<2&&!fresh)continue;
                if(pass<3&&cats.contains(q.category()))continue;
                if(pass<3&&isLang&&lang)continue;
                pick.add(q);cats.add(q.category());fams.add(bank.family(q.id()));have[band]++;lang|=isLang;}
        Collections.shuffle(pick,random);
        for(var q:pick)lastPlayed.put(q.id(),match);
        save();
        return pick;
    }
    public synchronized long matches(){return match;}

    private void load(){
        if(file==null||!Files.isRegularFile(file))return;
        try{for(String line:Files.readAllLines(file,StandardCharsets.UTF_8)){String[] p=line.split("\t");if(p.length!=2)continue;
            if(p[0].equals("#match"))match=Long.parseLong(p[1]);else lastPlayed.put(p[0],Long.parseLong(p[1]));}}
        catch(IOException|RuntimeException e){System.out.println("[world-rarity] question usage unreadable, starting fresh");}
    }
    private void save(){
        if(file==null)return;
        try{Files.createDirectories(file.toAbsolutePath().getParent());StringBuilder b=new StringBuilder("#match\t"+match+"\n");
            for(var e:lastPlayed.entrySet())b.append(e.getKey()).append('\t').append(e.getValue()).append('\n');
            Path tmp=file.resolveSibling(file.getFileName()+".tmp");Files.writeString(tmp,b,StandardCharsets.UTF_8);
            Files.move(tmp,file,StandardCopyOption.REPLACE_EXISTING,StandardCopyOption.ATOMIC_MOVE);}
        catch(IOException e){System.out.println("[world-rarity] could not save question usage: "+e.getMessage());}
    }
}
