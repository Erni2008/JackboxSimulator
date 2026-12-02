package com.finalanswer.server.rarity;

import com.finalanswer.server.game.rareminds.*;
import java.util.Set;

/**
 * Answer validation for the generated bank: the curated validator's rules, plus one guard that matters for questions
 * with hundreds of answers. A typo correction is refused when the text as typed is itself the exact name of another
 * known thing: "курица" (chicken) is never a typo of "куница" (marten), "sea donkey" is never "sea monkey".
 * Similar spelling is not the same meaning. Exact matches and corrections of non words are untouched.
 */
public final class SafeAnswerValidator implements AnswerValidator {
    private final CuratedAnswerValidator inner;private final SmartAutocomplete dictionary;
    public SafeAnswerValidator(CuratedAnswerValidator inner,SmartAutocomplete dictionary){this.inner=inner;this.dictionary=dictionary;}

    @Override public Result validate(RareQuestion q,String typed){
        Result r=inner.validate(q,typed);
        if(r.status()!=Status.VALID_TYPO)return r;
        Set<String> exact=dictionary.exactEntities(typed);
        if(exact.isEmpty()||exact.contains(r.answerId())||exact.contains("rm:"+r.answerId()))return r;
        return new Result(Status.INVALID,"",r.key());
    }
}
