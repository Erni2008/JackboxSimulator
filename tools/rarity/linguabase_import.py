#!/usr/bin/env python3
"""Linguabase categories (CC0) -> answer sets linked to Wikidata items (CC0).

For every picked category (tools/rarity/linguabase_picks.tsv: category, group, en prompt, ru prompt):
  1. members_core of the category (the members Linguabase marks as clearly belonging) and their familiarity tier;
  2. each member resolved to Wikidata items by exact English label or alias (also lower case and singular forms);
  3. class vote: the P31/P279 classes shared by many members of the category; a member keeps only candidates of
     those classes (so "Jaguar" in a car category resolves to the car maker, not the cat), best by sitelinks;
  4. one entity per item (plural and singular forms collapse), unresolved members go to the review list;
  5. combined prior weight = tier weight (familiar 1, medium .25, hard .06, very hard .015) x (QRank+1)^0.35.
Output: generated/rarity/linguabase_specs.json (consumed by build_rarity_db.py) and generated/rarity/review/linguabase.json.
Data: /Volumes/WindowsVM/FinalAnswer_data/linguabase/categories.full.tsv.gz (download: see docs/rarity/DATA_SOURCES.md).
"""
import csv, gzip, json, os, re, sys, collections, hashlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_rarity_db as B

ROOT = B.ROOT
SRC = '/Volumes/WindowsVM/FinalAnswer_data/linguabase/categories.full.tsv.gz'
OUT = os.path.join(B.OUT, 'linguabase_specs.json')
REVIEW = os.path.join(B.OUT, 'review', 'linguabase.json')
TIER = {'familiar': 1.0, 'medium': .25, 'hard': .06, 'very_hard': .015}


def split_members(s):
    if not s or s == '-':
        return []
    return [m.strip() for m in s.split(',') if m.strip()]


def tiers(fam):
    out = {}
    for part in fam.split(';'):
        if '=' in part:
            t, ms = part.split('=', 1)
            for m in ms.split(','):
                out.setdefault(m.strip().lower(), t.strip())
    return out


def variants(m):
    v = {m, m.lower(), m[:1].upper() + m[1:]}
    low = m.lower()
    for a, b in (('ies', 'y'), ('es', ''), ('s', '')):
        if low.endswith(a) and len(low) > len(a) + 2:
            s = low[:-len(a)] + b
            v |= {s, s[:1].upper() + s[1:]}
    return v


def esc(s):
    return s.replace('\\', '\\\\').replace('"', '\\"')


def resolve(strings):
    """label/alias string -> [(qid, sitelinks)]"""
    out = collections.defaultdict(list)
    strings = sorted(strings)
    for n in range(0, len(strings), 150):
        chunk = strings[n:n + 150]
        for pred in ('rdfs:label', 'skos:altLabel'):
            q = ('SELECT ?s ?i ?sl WHERE { VALUES ?s { ' + ' '.join('"%s"@en' % esc(s) for s in chunk) + ' } '
                 '?i ' + pred + ' ?s . ?i wikibase:sitelinks ?sl . FILTER(?sl >= 3) }')
            for b in B.sparql(q, 'lb_res_' + hashlib.sha1(q.encode()).hexdigest()[:12], False):
                out[b['s']['value']].append((B.qid(b['i']['value']), int(b['sl']['value'])))
        print('resolved', min(n + 150, len(strings)), '/', len(strings), file=sys.stderr)
    return out


def classes(qids):
    """item -> its P31 and P279 classes plus the parents of its P31 classes; light queries, the class hop done locally"""
    def direct(ids, pred, tag):
        out = collections.defaultdict(set)
        ids = sorted(ids)
        for n in range(0, len(ids), 150):
            chunk = ids[n:n + 150]
            q = 'SELECT ?i ?c WHERE { VALUES ?i { ' + ' '.join('wd:' + x for x in chunk) + ' } ?i wdt:' + pred + ' ?c }'
            for b in B.sparql(q, 'lb_' + tag + '_' + hashlib.sha1(q.encode()).hexdigest()[:12], False):
                out[B.qid(b['i']['value'])].add(B.qid(b['c']['value']))
            print(tag, min(n + 150, len(ids)), '/', len(ids), file=sys.stderr)
        return out
    p31 = direct(qids, 'P31', 'p31')
    p279 = direct(qids, 'P279', 'p279')
    parents = direct({c for cs in p31.values() for c in cs}, 'P279', 'up')
    out = collections.defaultdict(set)
    for q in qids:
        cs = p31.get(q, set()) | p279.get(q, set())
        for c in p31.get(q, set()):
            cs |= parents.get(c, set())
        out[q] = cs
    return out


def main():
    picks = list(csv.DictReader(open(os.path.join(B.HERE, 'linguabase_picks.tsv'), encoding='utf-8'), delimiter='\t'))
    want = {p['category'].lower(): p for p in picks}
    csv.field_size_limit(10 ** 9)
    cats = {}
    for row in csv.DictReader(gzip.open(SRC, 'rt', encoding='utf-8'), delimiter='\t'):
        k = row['category'].lower()
        if k in want and k not in cats:
            cats[k] = row
    missing = sorted(set(want) - set(cats))
    strings = set()
    for row in cats.values():
        for m in split_members(row['members_core']):
            strings |= variants(m)
    cand = resolve(strings)
    allq = {q for lst in cand.values() for q, _ in lst}
    cls = classes(allq)
    B.QRANK = B.load_qrank('/Volumes/WindowsVM/FinalAnswer_data/qrank/qrank.csv.gz')
    specs, review = [], {'missing_categories': missing, 'questions': {}}
    for k, row in cats.items():
        p = want[k]
        members = split_members(row['members_core'])
        tier = tiers(row['familiarity'])
        mc = {}
        for m in members:
            seen = {}
            for v in variants(m):
                for q, sl in cand.get(v, []):
                    seen[q] = max(sl, seen.get(q, 0))
            mc[m] = seen
        vote = collections.Counter()
        for m, seen in mc.items():
            for c in set().union(*[cls.get(q, set()) for q in seen]) if seen else ():
                vote[c] += 1
        floor = max(3, int(.15 * len(members)))
        good = {c for c, n in vote.items() if n >= floor}
        chosen, dropped = {}, []
        for m, seen in mc.items():
            ok = [(sl, q) for q, sl in seen.items() if cls.get(q, set()) & good]
            if not ok:
                dropped.append(m)
                continue
            sl, q = max(ok)
            t = tier.get(m.lower(), '')
            w = TIER.get(t, .1) * (B.QRANK.get(q, 50 * (sl + 1)) + 1) ** .35
            if q not in chosen or chosen[q][0] < w:
                chosen[q] = (w, m)
        sid = 'lb_' + re.sub(r'[^a-z0-9]+', '_', k).strip('_')
        review['questions'][sid] = {'category': row['category'], 'members': len(members), 'resolved': len(chosen),
                                    'dropped': dropped, 'classes': [c for c, _ in vote.most_common(6)]}
        specs.append({'id': sid, 'category': p['group'], 'en': p['en'], 'ru': p['ru'], 'source': 'linguabase',
                      'linguabaseCategory': row['category'], 'entities': sorted(chosen),
                      'weights': {q: round(w, 6) for q, (w, _) in chosen.items()}, 'family': 'lb:' + p['group']})
    os.makedirs(os.path.dirname(REVIEW), exist_ok=True)
    json.dump(specs, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    json.dump(review, open(REVIEW, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('linguabase specs', len(specs), 'missing categories', len(missing), missing[:20], file=sys.stderr)


if __name__ == '__main__':
    main()
