package com.finalanswer.server.rarity;

import java.text.Normalizer;
import java.util.*;

/**
 * Question independent autocomplete over one general multilingual dictionary of entities.
 *
 * <p>It never receives the current question, so it cannot reveal which suggestions are correct, how rare they are or
 * how many points they give: autocomplete and answer validation are separate components (docs/rarity/AUTOCOMPLETE_ENGINE.md).
 *
 * <p>Index (all in memory, built once, immutable afterwards, safe for concurrent reads):
 * <ul><li>every label and alias normalised to a "search form" (lower case, ё→е, accents and punctuation removed,
 * words separated by one space), sorted, for whole phrase prefix search ("new yor" → New York) by binary search;</li>
 * <li>every distinct word, sorted, for word prefix search ("власт кол" → Властелин колец);</li>
 * <li>symmetric delete (SymSpell idea, one deletion stored per dictionary word) for typos in whole words, verified
 * with restricted Damerau–Levenshtein ("крокадил" → крокодил, "shakespear" → Shakespeare);</li>
 * <li>a rough phonetic Latin form of every word for the other alphabet ("krokodil" → крокодил);</li>
 * <li>keyboard layout swap EN↔RU, used only when it produces a clearly better match ("rhjrjlbk" → крокодил).</li></ul>
 * Ranking: exact match &gt; phrase prefix &gt; word prefixes &gt; transliteration &gt; typo &gt; layout; inside a kind, fewer
 * edits, then popularity, then the requested language. An exact match is always first.
 */
public final class SmartAutocomplete {
    public static final String VERSION="ac-1";
    public static final int MAX_QUERY=40;

    /** One dictionary entity: a stable id, display labels and every alias in any language. */
    public record Entry(String id,String labelEn,String labelRu,List<String> aliases,double popularity){}
    public enum Kind {EXACT,PREFIX,WORDS,TRANSLIT,TYPO,LAYOUT}
    /** @param from/to highlighted range inside {@code matched} (the alias that matched), -1 when none */
    public record Suggestion(String id,String label,String matched,Kind kind,int edits,double score,int from,int to){}

    private final Entry[] entries;
    private final String[] termText;   // search form of each term
    private final String[] termRaw;    // original spelling
    private final int[] termEntity;
    private final boolean[] termCyr,termLabel;
    private final Integer[] byText;    // term ids sorted by search form
    private final String[] words;      // distinct words, sorted
    private final int[][] wordTerms;   // word index -> term ids
    private final int[][] termWords;   // term id -> word indexes, in order
    private final String[] phon;       // phonetic forms, sorted
    private final int[][] phonWords;
    /** one-deletion index, packed: (44 bit hash of the deletion << 20) | word id, sorted. ~8 bytes per entry instead of
     *  a HashMap of Strings; a hash collision only adds a candidate that the edit distance check then rejects */
    private final long[] deletes;
    private static final int WORD_BITS=20;

    public SmartAutocomplete(Collection<Entry> dictionary){
        entries=dictionary.toArray(Entry[]::new);
        List<String> tt=new ArrayList<>(),tr=new ArrayList<>();List<Integer> te=new ArrayList<>();List<Boolean> tl=new ArrayList<>();
        for(int e=0;e<entries.length;e++){Set<String> seen=new HashSet<>();Entry en=entries[e];
            List<String> all=new ArrayList<>();if(!en.labelEn().isEmpty())all.add(en.labelEn());if(!en.labelRu().isEmpty())all.add(en.labelRu());all.addAll(withoutArticles(en.aliases()));
            for(int i=0;i<all.size();i++){String s=search(all.get(i));if(s.isEmpty()||s.length()>60||!seen.add(s))continue;
                tt.add(s);tr.add(all.get(i));te.add(e);tl.add(i<2&&(all.get(i).equals(en.labelEn())||all.get(i).equals(en.labelRu())));}}
        int n=tt.size();termText=tt.toArray(String[]::new);termRaw=tr.toArray(String[]::new);termEntity=new int[n];termCyr=new boolean[n];termLabel=new boolean[n];
        for(int i=0;i<n;i++){termEntity[i]=te.get(i);termCyr[i]=cyr(termText[i]);termLabel[i]=tl.get(i);}
        byText=new Integer[n];for(int i=0;i<n;i++)byText[i]=i;Arrays.sort(byText,Comparator.comparing(i->termText[i]));
        TreeMap<String,List<Integer>> wm=new TreeMap<>();
        for(int i=0;i<n;i++)for(String w:termText[i].split(" "))if(!w.isEmpty()){List<Integer> l=wm.computeIfAbsent(w,k->new ArrayList<>());if(l.isEmpty()||l.get(l.size()-1)!=i)l.add(i);}
        words=wm.keySet().toArray(String[]::new);wordTerms=new int[words.length][];int k=0;for(var l:wm.values())wordTerms[k++]=l.stream().mapToInt(Integer::intValue).toArray();
        termWords=new int[n][];for(int i=0;i<n;i++){String[] ws=termText[i].split(" ");int[] ids=new int[ws.length];for(int j=0;j<ws.length;j++)ids[j]=Arrays.binarySearch(words,ws[j]);termWords[i]=ids;}
        if(words.length>=(1<<WORD_BITS))throw new IllegalStateException("too many distinct words for the packed index: "+words.length);
        TreeMap<String,List<Integer>> pm=new TreeMap<>();long[] packed=new long[16];int np=0;
        for(int w=0;w<words.length;w++){pm.computeIfAbsent(Phonetic.of(words[w]),x->new ArrayList<>()).add(w);
            if(words[w].length()>=4)for(String d:deletions(words[w],false)){if(np==packed.length)packed=Arrays.copyOf(packed,np*2);packed[np++]=(hash44(d)<<WORD_BITS)|w;}}
        phon=pm.keySet().toArray(String[]::new);phonWords=new int[phon.length][];k=0;for(var l:pm.values())phonWords[k++]=l.stream().mapToInt(Integer::intValue).toArray();
        packed=Arrays.copyOf(packed,np);Arrays.sort(packed);deletes=packed;
    }

    /** Ids of every entity that has a label or alias written exactly like {@code raw} (after normalisation). */
    public Set<String> exactEntities(String raw){
        String q=search(raw);Set<String> out=new TreeSet<>();if(q.isEmpty())return out;
        for(int p=lower(byText,q,i->termText[i]);p<byText.length&&termText[byText[p]].equals(q);p++)out.add(entries[termEntity[byText[p]]].id());
        return out;
    }

    /** English names written with a leading article also exist without it ("the USA" -> "USA"), as Wikidata often lists only the first */
    public static List<String> withoutArticles(List<String> names){
        List<String> out=new ArrayList<>(names);
        for(String n:names){String l=n.toLowerCase(Locale.ROOT);for(String a:new String[]{"the ","a ","an "})if(l.startsWith(a)&&n.length()>a.length()+1){out.add(n.substring(a.length()));break;}}
        return out;
    }

    public int entities(){return entries.length;}
    public int terms(){return termText.length;}
    public int distinctWords(){return words.length;}

    /** Up to {@code limit} suggestions, best first. {@code lang} only picks the displayed label and breaks ties. */
    public List<Suggestion> suggest(String raw,String lang,int limit){
        if(raw==null)return List.of();
        if(raw.length()>MAX_QUERY*3)return List.of();
        String q=search(raw);if(q.isEmpty())return List.of();
        if(q.codePointCount(0,q.length())>MAX_QUERY)q=q.substring(0,q.offsetByCodePoints(0,MAX_QUERY));
        boolean ru="ru".equals(lang);
        Map<String,Suggestion> best=new HashMap<>();
        collect(q,ru,best,0);
        boolean strong=best.values().stream().anyMatch(s->s.kind().ordinal()<=Kind.WORDS.ordinal());
        if(!strong){ // other keyboard layout, converted from the RAW text: , . ; [ ' are letters on the Russian layout
            String low=Normalizer.normalize(raw,Normalizer.Form.NFKC).toLowerCase(Locale.ROOT).trim();
            for(String alt:new String[]{Layout.enToRu(low),Layout.ruToEn(low)}){String a=search(alt);if(a.isEmpty()||a.equals(q))continue;
                Map<String,Suggestion> m=new HashMap<>();collect(a,ru,m,0);
                for(var s:m.values())if(s.kind().ordinal()<=Kind.WORDS.ordinal())put(best,s.id(),new Suggestion(s.id(),s.label(),s.matched(),Kind.LAYOUT,s.edits(),s.score()-150,s.from(),s.to()));}
        }
        if(best.isEmpty()&&q.indexOf(' ')>0)collect(q.replace(" ",""),ru,best,0); // a space typed inside a word
        List<Suggestion> out=new ArrayList<>(best.values());
        out.sort(Comparator.comparingDouble(Suggestion::score).reversed().thenComparing(Suggestion::label));
        return out.size()>limit?List.copyOf(out.subList(0,limit)):List.copyOf(out);
    }

    /**
     * What the phone shows while typing: at most {@link #MAX_ITEMS} suggestions and, when one completion clearly leads,
     * the rest of its name as grey ghost text after what the player typed.
     * @param ghost text to show after the typed text ("" when nothing is confident); never decides anything by itself
     */
    public record Completion(String query,String ghost,List<Suggestion> items){}
    public static final int MAX_ITEMS=3,MIN_CHARS=2;
    /** a ghost is shown only when the leader is this far ahead of the next distinct thing (dynamic confidence) */
    static final double GHOST_MARGIN=45;
    public Completion complete(String raw,String lang){
        String q=search(raw);
        if(q.replace(" ","").length()<MIN_CHARS)return new Completion(raw==null?"":raw,"",List.of());
        List<Suggestion> all=suggest(raw,lang,8);
        if(all.isEmpty())return new Completion(raw,"",List.of());
        Suggestion top=all.get(0);
        // dynamic threshold: weak tails are dropped instead of padding the list (no long lists to mine)
        List<Suggestion> items=new ArrayList<>();
        Set<String> shown=new HashSet<>();
        for(var x:all){if(items.size()>=MAX_ITEMS)break;if(x.score()<top.score()-260)break;if(q.length()<4&&x.kind().ordinal()>=Kind.TYPO.ordinal())continue;if(!shown.add(search(x.label())))continue;items.add(x);} // one row per visible name
        String ghost="";
        boolean clean=top.kind()==Kind.EXACT||top.kind()==Kind.PREFIX||top.kind()==Kind.WORDS;
        double second=all.size()>1?all.get(1).score():-1e9;
        if(clean&&top.score()-second>=GHOST_MARGIN)ghost=ghostFor(raw,top.label());
        return new Completion(raw,ghost,List.copyOf(items));
    }
    /** the rest of {@code label} after the part that already reads as {@code raw} ("arnold schwar" + "zenegger") */
    static String ghostFor(String raw,String label){
        String q=search(raw);if(q.isEmpty())return "";
        if(!search(label).startsWith(q))return "";
        for(int i=1;i<=label.length();i++){String head=search(label.substring(0,i));
            if(head.equals(q)){String rest=label.substring(i);return rest.isEmpty()||raw.endsWith(" ")&&rest.startsWith(" ")?rest.stripLeading():rest;}
            if(head.length()>q.length())return "";}
        return "";
    }

    private void put(Map<String,Suggestion> best,String id,Suggestion s){Suggestion o=best.get(id);if(o==null||o.score()<s.score())best.put(id,s);}

    private void collect(String q,boolean ru,Map<String,Suggestion> best,int depth){
        int lo=lower(byText,q,i->termText[i]);
        // 1. exact and whole phrase prefix
        for(int p=lo,scanned=0;p<byText.length&&scanned<4000;p++,scanned++){int t=byText[p];if(!termText[t].startsWith(q))break;
            boolean exact=termText[t].length()==q.length();
            add(best,t,exact?Kind.EXACT:Kind.PREFIX,0,ru,q.length(),0,q.length());}
        String[] tok=q.split(" ");
        // 2. token alignment: every typed word is matched to its own word of the name, exactly, as a word start, or
        //    with a typo; any order (a small penalty out of order). Covers "власт кол", "christoper nolan",
        //    "new zeland", "пингвин импер", a surname alone ("шварцнегер"), and an unfinished word with a typo.
        align(tok,ru,best,q.length());
        boolean strong=best.values().stream().anyMatch(s->s.kind()==Kind.EXACT||s.kind()==Kind.PREFIX);
        if(strong&&best.size()>=6)return;
        // 3. the other alphabet, phonetically ("krokodil", "shekspir")
        String last=tok[tok.length-1];
        if(tok.length==1&&q.length()>=3){String ph=Phonetic.of(q);int pl=lower(phon,ph);
            for(int p=pl,c=0;p<phon.length&&c<200&&phon[p].startsWith(ph);p++,c++)for(int w:phonWords[p])for(int t:wordTerms[w])if(termText[t].startsWith(words[w]))add(best,t,Kind.TRANSLIT,0,ru,q.length(),-1,-1);}
    }

    private static long hash44(String s){long h=0xcbf29ce484222325L;for(int i=0;i<s.length();i++){h^=s.charAt(i);h*=0x100000001b3L;}return h>>>20;}
    /** word ids whose one-deletion forms include {@code d} */
    private void deleted(String d,Map<Integer,Integer> hits){
        long key=hash44(d)<<WORD_BITS;int lo=0,hi=deletes.length;
        while(lo<hi){int m=(lo+hi)>>>1;if(deletes[m]<key)lo=m+1;else hi=m;}
        for(int i=lo;i<deletes.length&&(deletes[i]>>>WORD_BITS)==(key>>>WORD_BITS);i++)hits.putIfAbsent((int)(deletes[i]&((1<<WORD_BITS)-1)),0);
    }
    /** cost of matching typed token {@code tok} to each dictionary word: 0 exact, .25 word start, 1..2 edits, 1.4 word start with one edit */
    private Map<Integer,Double> tokenCands(String tok,boolean last,boolean multi){
        Map<Integer,Double> c=new HashMap<>();int L=tok.length();
        if(L>=3||last&&multi&&L>=1||L>=1&&multi){int lo=lower(words,tok);
            for(int w=lo,n=0;w<words.length&&n<6000&&words[w].startsWith(tok);w++,n++){boolean eq=words[w].length()==L;
                if(eq)c.put(w,0.0);else if(last||L>=3)c.merge(w,.25,Math::min);}}
        if(L>=4){int tol=L>=8?2:1;Map<Integer,Integer> hits=new HashMap<>();
            for(String d:deletions(tok,L>=8))deleted(d,hits);deleted(tok,hits);
            boolean any=false;
            for(int w:hits.keySet()){int dd=RareDistance.of(tok,words[w],tol);if(dd>0&&dd<=tol){c.merge(w,(double)dd,Math::min);any=true;}}
            if(tol==2){int from=lower(words,tok.substring(0,1));                             // two substitutions (always: a popular 2 edit word may beat an obscure 1 edit one)
                for(int w=from;w<words.length&&words[w].charAt(0)==tok.charAt(0);w++){String ww=words[w];if(Math.abs(ww.length()-L)>2)continue;
                    if(RareDistance.of(tok,ww,2)==2)c.merge(w,2.0,Math::min);}}
            if(last&&L>=5&&c.values().stream().noneMatch(v->v<1)){int from=lower(words,tok.substring(0,1)); // unfinished word with a typo
                for(int w=from;w<words.length&&words[w].charAt(0)==tok.charAt(0);w++){String ww=words[w];if(ww.length()<=L)continue;
                    if(RareDistance.of(tok,ww.substring(0,L),1)==1)c.merge(w,1.4,Math::min);}}
        }
        return c;
    }
    private void align(String[] tok,boolean ru,Map<String,Suggestion> best,int qlen){
        int n=tok.length;if(n>6)return;
        List<Map<Integer,Double>> cands=new ArrayList<>();
        for(int i=0;i<n;i++){Map<Integer,Double> c=tokenCands(tok[i],i==n-1,n>1);if(c.isEmpty())return;cands.add(c);}
        int pivot=0;long bestSize=Long.MAX_VALUE;
        for(int i=0;i<n;i++){long sz=0;for(int w:cands.get(i).keySet())sz+=wordTerms[w].length;if(sz<bestSize){bestSize=sz;pivot=i;}}
        Set<Integer> seen=new HashSet<>();int budget=8000;
        for(int w:cands.get(pivot).keySet())for(int t:wordTerms[w]){if(--budget<0)return;if(!seen.add(t))continue;
            int[] tw=termWords[t];if(tw.length<n)continue;boolean[] used=new boolean[tw.length];
            double cost=0;int fuzzy=0;int prev=-1;boolean ordered=true;int firstAt=-1;
            boolean ok=true;
            for(int i=0;i<n;i++){Map<Integer,Double> c=cands.get(i);int bj=-1;double bc=9;
                for(int j=0;j<tw.length;j++){if(used[j]||tw[j]<0)continue;Double v=c.get(tw[j]);if(v!=null&&(v<bc||v==bc&&bj>=0&&Math.abs(j-prev-1)<Math.abs(bj-prev-1))){bc=v;bj=j;}}
                if(bj<0){ok=false;break;}
                used[bj]=true;cost+=bc;if(bc>=1)fuzzy+=(int)Math.ceil(bc);if(bj<prev)ordered=false;prev=bj;if(i==0)firstAt=bj;}
            if(!ok)continue;
            double penalty=(ordered?0:40)+(firstAt==0?0:25)+(tw.length-n)*6;
            if(fuzzy==0)add(best,t,Kind.WORDS,0,ru,qlen,-1,-1,penalty);
            else add(best,t,Kind.TYPO,fuzzy,ru,qlen,-1,-1,penalty);
        }
    }
    private void add(Map<String,Suggestion> best,int t,Kind kind,int edits,boolean ru,int qlen,int from,int to){add(best,t,kind,edits,ru,qlen,from,to,0);}
    private void add(Map<String,Suggestion> best,int t,Kind kind,int edits,boolean ru,int qlen,int from,int to,double penalty){
        Entry e=entries[termEntity[t]];
        double base=switch(kind){case EXACT->1000;case PREFIX->700;case WORDS->560;case TRANSLIT->470;case TYPO->430-90*edits;case LAYOUT->440;};
        double score=base+e.popularity()*(kind==Kind.EXACT?600:220)+(termLabel[t]&&kind!=Kind.EXACT?80:0)+ // exact ties: the better known thing wins (USA = United States, not the river Usa)
            (termCyr[t]==ru?35:0)-Math.min(60,Math.max(0,termText[t].length()-qlen))*.6-penalty;
        String label=ru?(e.labelRu().isEmpty()?e.labelEn():e.labelRu()):(e.labelEn().isEmpty()?e.labelRu():e.labelEn());
        put(best,e.id(),new Suggestion(e.id(),label,termRaw[t],kind,edits,score,from,to));
    }

    // ------------------------------------------------------------------ text helpers
    /** Search form: NFKC, lower case, ё→е, accents removed (й kept), anything not a letter/digit/+/# becomes one space. */
    public static String search(String raw){
        if(raw==null)return "";
        String s=Normalizer.normalize(raw,Normalizer.Form.NFKC).toLowerCase(Locale.ROOT).replace('ё','е');
        String d=Normalizer.normalize(s,Normalizer.Form.NFD);StringBuilder b=new StringBuilder(d.length());boolean sp=false;
        for(int i=0;i<d.length();i++){char c=d.charAt(i);
            if(Character.getType(c)==Character.NON_SPACING_MARK){if(c=='̆'&&b.length()>0&&b.charAt(b.length()-1)=='и')b.setCharAt(b.length()-1,'й');continue;}
            if(c=='\''||c=='’'||c=='`')continue; // apostrophes join: "o'neill" = "oneill"
            if(Character.isLetterOrDigit(c)||c=='+'||c=='#'){if(sp&&b.length()>0)b.append(' ');sp=false;b.append(c);}else sp=true;}
        return b.toString();
    }
    public static boolean cyr(String s){for(int i=0;i<s.length();i++){char c=s.charAt(i);if(c>='а'&&c<='я')return true;}return false;}
    /** one deletion everywhere (and two when {@code two}) */
    static Set<String> deletions(String w,boolean two){Set<String> out=new HashSet<>();
        for(int i=0;i<w.length();i++){String d=w.substring(0,i)+w.substring(i+1);out.add(d);if(two&&d.length()>=4)for(int j=0;j<d.length();j++)out.add(d.substring(0,j)+d.substring(j+1));}
        return out;}
    private static int lower(Integer[] a,String key,java.util.function.IntFunction<String> f){int lo=0,hi=a.length;while(lo<hi){int m=(lo+hi)>>>1;if(f.apply(a[m]).compareTo(key)<0)lo=m+1;else hi=m;}return lo;}
    private static int lower(String[] a,String key){int lo=0,hi=a.length;while(lo<hi){int m=(lo+hi)>>>1;if(a[m].compareTo(key)<0)lo=m+1;else hi=m;}return lo;}

    /** Restricted Damerau–Levenshtein with an early exit. */
    static final class RareDistance{static int of(String a,String b,int limit){return com.finalanswer.server.game.rareminds.RareText.distance(a,b,limit);}}

    /** Keyboard layout swap (ЙЦУКЕН ↔ QWERTY). */
    public static final class Layout{
        static final String EN="`qwertyuiop[]asdfghjkl;'zxcvbnm,.",RU="ёйцукенгшщзхъфывапролджэячсмитьбю";
        public static String enToRu(String s){return swap(s,EN,RU);}
        public static String ruToEn(String s){return swap(s,RU,EN);}
        private static String swap(String s,String from,String to){StringBuilder b=new StringBuilder(s.length());for(char c:s.toCharArray()){int k=from.indexOf(c);b.append(k>=0?to.charAt(k):c);}return b.toString();}
    }

    /** One rough phonetic Latin form for Cyrillic and Latin words alike, so "krokodil" and "крокодил" meet. */
    public static final class Phonetic{
        private static final String[] CYR={"a","b","v","g","d","e","zh","z","i","i","k","l","m","n","o","p","r","s","t","u","f","h","ts","ch","sh","sh","","i","","e","yu","ya"};
        public static String of(String w){
            StringBuilder b=new StringBuilder(w.length()+4);
            for(int i=0;i<w.length();i++){char c=w.charAt(i);if(c>='а'&&c<='я')b.append(CYR[c-'а']);else b.append(c);}
            String s=b.toString().replace("ph","f").replace("th","t").replace("ck","k").replace("x","ks").replace("q","k").replace("w","v").replace("y","i").replace("j","i");
            s=s.replaceAll("c(?=[ei])","ts").replace("c","k").replace("ea","i").replace("ee","i").replace("oo","u");
            return s.replaceAll("(.)\\1+","$1");
        }
    }
}
