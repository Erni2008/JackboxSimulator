package com.finalanswer.server.rarity;

import com.finalanswer.server.game.rareminds.*;
import java.util.*;

/** Developer playground for WORLD questions (only routed with -Dworld.dev=true): the same validator and prices a match uses. */
public final class WorldPlayground {
    private WorldPlayground(){}
    private static final Random R=new Random();
    private static Map<String,RareQuestion> byId(){Map<String,RareQuestion> m=new HashMap<>();for(var q:GeneratedBank.load().playableQuestions())m.put(q.id(),q);return m;}

    public static Map<String,Object> next(){
        var bank=GeneratedBank.load();var qs=bank.playableQuestions();var q=qs.get(R.nextInt(qs.size()));
        return Map.of("id",q.id(),"ru",q.textRu(),"en",q.textEn(),"category",q.category(),"answers",q.answers().size(),"bank",qs.size(),
            "lang",Objects.requireNonNullElse(bank.answerLang(q.id()),""),"exact",q.typoTolerance()==0);
    }
    public static Map<String,Object> check(String id,String text){
        var q=byId().get(id);if(q==null)return Map.of("error","unknown question");
        var svc=WorldRarityService.get();
        var r=svc.validator().validate(q,text==null?"":text);
        Map<String,Object> m=new LinkedHashMap<>();m.put("status",r.status().name());
        if(r.valid()){var a=q.answer(r.answerId());var s=svc.engine().current().get(q.id(),a.id());double share=s==null?a.prior():s.share();
            var est=Rarity.ofShare(share);m.put("id",a.id());m.put("ru",a.labelRu());m.put("en",a.labelEn());m.put("share",share);
            m.put("tier",est.tier().name());m.put("tierRu",est.tier().ru);m.put("souls",est.tier().souls);m.put("corrected",r.status()==AnswerValidator.Status.VALID_TYPO);}
        return m;
    }
    public static Map<String,Object> top(String id){
        var q=byId().get(id);if(q==null)return Map.of("error","unknown question");
        List<Map<String,Object>> l=new ArrayList<>();
        q.answers().stream().sorted((a,b)->Double.compare(b.prior(),a.prior())).limit(15).forEach(a->l.add(Map.of("ru",a.labelRu(),"en",a.labelEn(),"share",a.prior(),"tier",Rarity.ofShare(a.prior()).tier().ru)));
        List<Map<String,Object>> rare=new ArrayList<>();
        q.answers().stream().sorted(Comparator.comparingDouble(RareQuestion.Answer::prior)).limit(5).forEach(a->rare.add(Map.of("ru",a.labelRu(),"en",a.labelEn(),"share",a.prior())));
        return Map.of("top",l,"rare",rare,"total",q.answers().size());
    }
}
