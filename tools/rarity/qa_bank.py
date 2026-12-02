#!/usr/bin/env python3
"""Automated quality gate for the rarity bank. Reads generated/rarity/rarity.db, writes generated/rarity/review/qa.json:
  pass        questions allowed into the playable bank (manually reviewed specs stay playable unless a hard check fails)
  suspicious  question -> reasons (kept out of play until fixed or reviewed by a person)
  answers     question -> suspicious answers (for manual review; they do not block the question)
Checks: >= 12 answers (hard) · >= 80 % of answers named in Russian unless the task fixes English (hard) · names shared
by several answers <= 5 % (synonym inflation, hard) · near duplicate of another question, answer sets overlapping
>= 60 % (the smaller one is held back) · top answer prior <= 60 % · Linguabase category: >= 50 % of its members
resolved to items of the voted classes · no blocklisted word in names · question text present in both languages.
Then: python3 -c "import sys;sys.path.insert(0,'tools/rarity');import build_rarity_db as b;b.export_bundle()"
"""
import json, os, re, sqlite3, sys, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_rarity_db as B
from words_import import BLOCK_EN, BLOCK_RU

REVIEW = os.path.join(B.OUT, 'review')


def key(s):
    return re.sub(r'[^\w+#]+', '', (s or '').lower().replace('ё', 'е'))


def main():
    con = sqlite3.connect(B.DB)
    lbrev = {}
    p = os.path.join(REVIEW, 'linguabase.json')
    if os.path.exists(p):
        lbrev = json.load(open(p, encoding='utf-8'))['questions']
    qs = {}
    for qid, spec in con.execute("SELECT id,spec FROM questions WHERE id NOT LIKE 'dict_%'"):
        qs[qid] = json.loads(spec)
    ans = collections.defaultdict(set)
    for qid, e in con.execute('SELECT question_id,entity_id FROM question_answers'):
        ans[qid].add(e)
    lab = collections.defaultdict(dict)
    for e, lang, l in con.execute('SELECT entity_id,lang,label FROM entity_translations'):
        lab[e][lang] = l
    tr = collections.defaultdict(dict)
    for q, lang, t in con.execute('SELECT question_id,lang,text FROM question_translations'):
        tr[q][lang] = t
    top = dict(con.execute('SELECT question_id,max(prior_share) FROM question_answers GROUP BY question_id'))
    sus, hard, answers = collections.defaultdict(list), set(), collections.defaultdict(list)
    for qid, spec in qs.items():
        a = ans.get(qid, set())
        if len(a) < 12:
            sus[qid].append(f'only {len(a)} answers'); hard.add(qid)
        if not tr[qid].get('en') or not tr[qid].get('ru'):
            sus[qid].append('question text missing in a language'); hard.add(qid)
        if spec.get('answerLang') != 'en' and not qid.startswith('w_'):
            ru = sum(1 for e in a if lab[e].get('ru'))
            if a and ru / len(a) < .8:
                sus[qid].append(f'only {ru}/{len(a)} answers named in Russian'); hard.add(qid)
            for e in a:
                if not lab[e].get('ru'):
                    answers[qid].append([e, lab[e].get('en'), 'no Russian name'])
        names = collections.Counter()
        for e in a:
            for l in {key(lab[e].get('en')), key(lab[e].get('ru'))} - {''}:
                names[l] += 1
        shared = sum(1 for n, c in names.items() if c > 1)
        if names and shared / len(names) > .05 and not spec.get('answerAliases'):
            sus[qid].append(f'{shared} names shared by several answers (possible synonym inflation)'); hard.add(qid)
        if top.get(qid, 0) > .6:
            sus[qid].append(f'top answer holds {top[qid]:.0%} of the prior')
        if qid in lbrev:
            r = lbrev[qid]
            if r['members'] and r['resolved'] / r['members'] < .5:
                sus[qid].append(f"weak category: {r['resolved']}/{r['members']} members resolved"); hard.add(qid)
        for e in a:
            en, ru = lab[e].get('en') or '', lab[e].get('ru') or ''
            if (en and BLOCK_EN.search(en.lower())) or (ru and BLOCK_RU.search(ru.lower())):
                answers[qid].append([e, en or ru, 'name contains a blocklisted fragment: check by hand'])  # real names (Ljubljana, Sussex) must not sink a question
    # near duplicates: answer sets overlapping >= 60 % of the smaller set; keep the reviewed or larger one
    ids = sorted(qs)
    inv = collections.defaultdict(set)
    for q in ids:
        for e in ans.get(q, ()):
            inv[e].add(q)
    seen = set()
    for q in ids:
        cnt = collections.Counter(o for e in ans.get(q, ()) for o in inv[e] if o != q)
        for o, c in cnt.items():
            if (o, q) in seen:
                continue
            seen.add((q, o))
            small = min(len(ans[q]), len(ans[o]))
            if small and c / small >= .6:
                keep, drop = sorted([q, o], key=lambda x: (not qs[x].get('reviewed'), -len(ans[x]), x))
                sus[drop].append(f'near duplicate of {keep} ({c}/{small} shared answers)'); hard.add(drop)
    passed = sorted(q for q in qs if q not in hard and (qs[q].get('reviewed') or not sus.get(q) or all(r.startswith('top answer') for r in sus[q])))
    os.makedirs(REVIEW, exist_ok=True)
    out = {'pass': passed, 'suspicious': dict(sus), 'answers': dict(answers),
           'stats': {'questions': len(qs), 'pass': len(passed), 'held_back': len(qs) - len(passed)}}
    json.dump(out, open(os.path.join(REVIEW, 'qa.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    by = collections.Counter(re.sub(r'\d+.*|only.*|near duplicate.*', lambda m: m.group(0).split(' ')[0], r)[:40] for q in qs if q not in passed for r in sus.get(q, []))
    print(json.dumps(out['stats']), file=sys.stderr)
    reasons = collections.Counter()
    for q in qs:
        if q not in passed:
            for r in sus.get(q, ['?']):
                reasons[re.sub(r'[0-9/%.]+', 'N', r.split('(')[0].split(' of ')[0])] += 1
    print(reasons.most_common(), file=sys.stderr)


if __name__ == '__main__':
    main()
