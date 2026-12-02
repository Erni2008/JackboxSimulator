package com.finalanswer.server.rarity;

import com.finalanswer.server.game.rareminds.*;
import com.finalanswer.server.validation.WordDictionary;
import java.util.*;

/**
 * Answer validation for the generated bank: the curated validator's rules plus two guards that matter for questions
 * with hundreds of answers. A typo correction is refused when the text as typed is
 * <ol><li>the exact name of another known thing ("курица" is never "куница"), or</li>
 * <li>a real word of the language, or a form of one, that is not a form of the answer itself ("stockroom" is never
 * Stockholm, "noon" never neon, "экономите" (экономить) never "экономист"; but "приливам" is still "приливы").</li></ol>
 * Similar spelling is not the same meaning. Exact matches are untouched. Word lists: English Webster 1934 (public
 * domain), Russian Hunspell lemmas (BSD style) — the lists THINK OR DIE already ships.
 */
public final class SafeAnswerValidator implements AnswerValidator {
    private final CuratedAnswerValidator inner;private final SmartAutocomplete dictionary;private final WordDictionary words;
    private static final WordDictionary SHARED=new WordDictionary();
    public SafeAnswerValidator(CuratedAnswerValidator inner,SmartAutocomplete dictionary){this(inner,dictionary,SHARED);}
    public SafeAnswerValidator(CuratedAnswerValidator inner,SmartAutocomplete dictionary,WordDictionary words){this.inner=inner;this.dictionary=dictionary;this.words=words;}

    @Override public Result validate(RareQuestion q,String typed){
        Result r=inner.validate(q,typed);
        if(r.status()!=Status.VALID_TYPO)return r;
        Set<String> exact=dictionary.exactEntities(typed);
        if(!exact.isEmpty()&&!exact.contains(r.answerId())&&!exact.contains("rm:"+r.answerId()))return new Result(Status.INVALID,"",r.key());
        if(realOtherWord(typed,q.answer(r.answerId())))return new Result(Status.INVALID,"",r.key());
        return r;
    }

    /** the typed text is one real word (or its form) and that word is not a form of any name of the answer */
    boolean realOtherWord(String typed,RareQuestion.Answer answer){
        String t=SmartAutocomplete.search(typed);if(t.isEmpty()||t.indexOf(' ')>=0||answer==null)return false;
        boolean cyr=SmartAutocomplete.cyr(t);
        String lemma=cyr?ruLemma(t):(words.knows("en",t)?t:null);
        if(lemma==null)return false;
        String stem=cyr?ruStem(lemma):enStem(lemma);
        for(String alias:answer.aliases()){String a=SmartAutocomplete.search(alias);if(a.isEmpty())continue;
            String last=a.substring(a.lastIndexOf(' ')+1);
            if(a.equals(t)||(cyr?ruStem(last):enStem(last)).equals(stem))return false;}  // a form of the answer itself
        return true;
    }
    private String ruLemma(String w){
        if(words.knows("ru",w))return w;
        for(String end:RU_ENDINGS)if(w.endsWith(end)&&w.length()-end.length()>=3){String stem=w.substring(0,w.length()-end.length());
            for(String le:RU_LEMMA_ENDINGS){String c=stem+le;if(words.knows("ru",c))return c;}}
        return null;
    }
    private static final String[] RU_ENDINGS={"ями","ами","иться","аться","ться","ть","ите","ете","ишь","ешь","ит","ет","ят","ут","ют","ам","ям","ах","ях","ов","ев","ей","ой","ый","ий","ая","яя","ое","ее","ые","ие","ом","ем","ую","юю","ого","его","ому","ему","а","я","о","е","ы","и","у","ю","ь","й"};
    private static final String[] RU_LEMMA_ENDINGS={"","а","я","о","е","ь","й","ы","и","ть","ить","ать","еть","ый","ий","ой"};
    static String ruStem(String w){for(String end:RU_ENDINGS)if(w.endsWith(end)&&w.length()-end.length()>=3)return w.substring(0,w.length()-end.length());return w;}
    static String enStem(String w){for(String s:new String[]{"ies","es","s","ed","ing","ly"})if(w.endsWith(s)&&w.length()-s.length()>=3)return w.substring(0,w.length()-s.length());return w;}
}
