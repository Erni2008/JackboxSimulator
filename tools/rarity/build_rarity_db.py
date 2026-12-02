#!/usr/bin/env python3
"""Build the unified multilingual rarity database from Wikidata (CC0).

Pipeline (re-runnable, resumable through the raw cache):
  1. for every spec in question_specs.json run one SPARQL query -> items, en/ru labels, sitelinks
  2. fetch en/ru aliases for every entity in batches
  3. write SQLite (schema in tools/rarity/schema.sql) with provenance for every value
  4. compute the PRELIMINARY heuristic rarity prior (see docs/rarity/RARITY_ENGINE.md) per question+entity
  5. export the compact runtime bundle the Java server loads (server/src/main/resources/rarity/bank.json.gz)

Usage:  python3 tools/rarity/build_rarity_db.py [--offline] [--only wd_mammal,...]
Network: qlever.dev (Wikidata mirror) through curl (system certificates); a generic User-Agent, no personal data.
"""
import argparse, gzip, json, math, os, sqlite3, subprocess, sys, time, hashlib, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HERE = os.path.join(ROOT, 'tools', 'rarity')
OUT = os.path.join(ROOT, 'generated', 'rarity')
CACHE = os.path.join(OUT, 'raw')
DB = os.path.join(OUT, 'rarity.db')
BUNDLE = os.path.join(ROOT, 'server', 'src', 'main', 'resources', 'rarity', 'bank.json.gz')
ENDPOINT = 'https://qlever.dev/api/wikidata'   # QLever (Univ. Freiburg): the same CC0 Wikidata, fast on taxon paths
PREFIXES = ('PREFIX wd: <http://www.wikidata.org/entity/> PREFIX wdt: <http://www.wikidata.org/prop/direct/> '
            'PREFIX wikibase: <http://wikiba.se/ontology#> PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> '
            'PREFIX skos: <http://www.w3.org/2004/02/skos/core#> ')
UA = 'FinalAnswerDataBuilder/0.2 (offline game dataset builder; curl)'
ALGO = 'prior-heuristic-v1'
LANGS = ('en', 'ru')


def sparql(query, cache_key, offline):
    path = os.path.join(CACHE, cache_key + '.json')
    if os.path.exists(path):
        with open(path, encoding='utf-8') as f:
            cached = json.load(f)
        if 'results' in cached:
            return cached['results']['bindings']
        os.remove(path)  # an error response was cached by an older version: fetch again
    if offline:
        raise SystemExit('offline and no cache for ' + cache_key)
    for attempt in range(8):
        r = subprocess.run(['curl', '-sL', '--max-time', '120', '-G', ENDPOINT, '-H', 'Accept: application/sparql-results+json',
                            '-A', UA, '--data-urlencode', 'query=' + PREFIXES + query], capture_output=True)
        try:
            data = json.loads(r.stdout.decode('utf-8'))
            if 'results' not in data:
                raise KeyError('no results: ' + str(data.get('exception', ''))[:120])
            tmp = path + '.tmp'
            with open(tmp, 'w', encoding='utf-8') as f:
                json.dump(data, f, ensure_ascii=False)
            os.replace(tmp, path)
            time.sleep(1.5)  # polite pacing for a shared public endpoint
            return data['results']['bindings']
        except (ValueError, KeyError):
            print('  retry', cache_key, attempt + 1, r.stdout[:160], file=sys.stderr)
            time.sleep(min(60, 5 * (attempt + 1) ** 2))
    raise SystemExit('query failed: ' + cache_key)


QRANK = {}


def load_qrank(path):
    """Stream the QRank CSV (CC0, ~120 MB gz, tens of millions of rows) keeping only the numbers, never the file."""
    if not os.path.exists(path):
        print('QRank file missing, sitelinks only:', path, file=sys.stderr)
        return {}
    out = {}
    with gzip.open(path, 'rt', encoding='utf-8') as f:
        next(f)
        for line in f:
            q, _, v = line.partition(',')
            out[q] = int(v)
    print('qrank', len(out), 'items', file=sys.stderr)
    return out


def backfill_labels(entities, wd_ids, aliases, offline):
    """QLever sometimes returns no English or Russian label (Christopher Nolan came back Russian only). Fill the gaps
    from the official Wikidata API (wbgetentities, the same CC0 data), 50 items a request, cached like the queries."""
    missing = [e for e in wd_ids if not entities[e].get('en') or not entities[e].get('ru')]
    print('label backfill for', len(missing), 'items', file=sys.stderr)
    for n in range(0, len(missing), 50):
        chunk = missing[n:n + 50]
        path = os.path.join(CACHE, 'wbl_' + hashlib.sha1('|'.join(chunk).encode()).hexdigest()[:12] + '.json')
        data = None
        if os.path.exists(path):
            data = json.load(open(path, encoding='utf-8'))
        elif not offline:
            for attempt in range(5):
                r = subprocess.run(['curl', '-sL', '--max-time', '60', '-A', UA, 'https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels%7Caliases&languages=en%7Cru%7Cmul&ids=' + '%7C'.join(chunk)], capture_output=True)
                try:
                    data = json.loads(r.stdout.decode('utf-8'))
                    if 'entities' in data:
                        json.dump(data, open(path, 'w', encoding='utf-8'), ensure_ascii=False)
                        break
                except ValueError:
                    pass
                data = None; time.sleep(3 * (attempt + 1))
            time.sleep(.5)
        if not data:
            continue
        for e, ent in data.get('entities', {}).items():
            if e not in entities:
                continue
            mul = ent.get('labels', {}).get('mul', {}).get('value')
            if mul and not entities[e].get('en'):
                entities[e]['en'] = mul  # Wikidata moved many names to "mul" (default for all languages): English falls back to it
            for a in ent.get('aliases', {}).get('mul', []):
                aliases.setdefault(e, []).append(('en', a['value']))
            for lang in LANGS:
                lab = ent.get('labels', {}).get(lang, {}).get('value')
                if lab and not entities[e].get(lang):
                    entities[e][lang] = lab
                for a in ent.get('aliases', {}).get(lang, []):
                    aliases.setdefault(e, []).append((lang, a['value']))
        if n % 1000 == 0:
            print('backfill', min(n + 50, len(missing)), '/', len(missing), file=sys.stderr)


def popularity_of(e, ent):
    """QRank when known; otherwise a cautious stand in from sitelinks (an unknown item is NOT treated as the rarest)."""
    if e in QRANK:
        return QRANK[e] + 1.0
    return 50.0 * (ent['sl'] + 1)


def qid(uri):
    return uri.rsplit('/', 1)[-1]


def spec_query(spec, templates):
    sel = spec.get('q')
    if not sel:
        sel = templates[spec['t']]
        for k, v in spec.items():
            if isinstance(v, str):
                sel = sel.replace('{' + k + '}', v)
    if spec.get('exclude'):
        sel += ' FILTER NOT EXISTS { ' + spec['exclude'] + ' }'
    if spec.get('include'):
        sel = '{ ' + sel + ' } UNION { VALUES ?i { ' + ' '.join('wd:' + x for x in spec['include']) + ' } }'
    return ('SELECT ?i ?en ?ru ?sl WHERE { ' + sel + ' ?i wikibase:sitelinks ?sl. FILTER(?sl >= %d) '
            'OPTIONAL { ?i rdfs:label ?en FILTER(lang(?en)="en") } OPTIONAL { ?i rdfs:label ?ru FILTER(lang(?ru)="ru") } '
            'OPTIONAL { ?i wdt:P225 ?tn } }'
            % spec['minSitelinks'])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--offline', action='store_true')
    ap.add_argument('--only', default='')
    ap.add_argument('--qrank', default='/Volumes/WindowsVM/FinalAnswer_data/qrank/qrank.csv.gz')
    args = ap.parse_args()
    os.makedirs(CACHE, exist_ok=True)
    with open(os.path.join(HERE, 'question_specs.json'), encoding='utf-8') as f:
        specs = json.load(f)
    with open(os.path.join(HERE, 'rarity_tiers.json'), encoding='utf-8') as f:
        tiers_cfg = json.load(f)
    only = set(filter(None, args.only.split(',')))
    global QRANK
    QRANK = load_qrank(args.qrank)

    tmp_db = DB + '.building'
    if os.path.exists(tmp_db):
        os.remove(tmp_db)
    con = sqlite3.connect(tmp_db)
    con.execute('PRAGMA foreign_keys=ON')
    with open(os.path.join(HERE, 'schema.sql'), encoding='utf-8') as f:
        con.executescript(f.read())
    started = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')
    con.execute("INSERT INTO data_sources(id,name,url,license,license_url,scope,retrieved_at) VALUES"
                "('wikidata','Wikidata','https://www.wikidata.org/','CC0 1.0','https://creativecommons.org/publicdomain/zero/1.0/',"
                "'structured data: items, labels, aliases, sitelink counts',?)", (started,))
    if QRANK:
        con.execute("INSERT INTO data_sources(id,name,url,license,license_url,scope,retrieved_at) VALUES"
                    "('qrank','Wikidata QRank','https://qrank.toolforge.org/','CC0 1.0','https://creativecommons.org/publicdomain/zero/1.0/',"
                    "'aggregated Wikimedia pageview rank per Wikidata item',?)", (started,))
    for t in tiers_cfg['tiers']:
        con.execute('INSERT INTO rarity_tiers(code,name_en,name_ru,points,max_share,sort) VALUES(?,?,?,?,?,?)',
                    (t['code'], t['en'], t['ru'], t['points'], t['maxShare'], t['sort']))

    for extra_id, name, url, lic, scope in (
            ('linguabase', 'Linguabase (IDEA.org)', 'https://huggingface.co/datasets/linguabase/linguabase', 'CC0 1.0', 'English vocabulary familiarity and topic categories'),
            ('hunspell_ru', 'Hunspell ru_RU dictionary (lemmas)', 'https://github.com/LibreOffice/dictionaries', 'BSD style (see words_ru_LICENSE.txt)', 'Russian word list for letter tasks')):
        con.execute('INSERT INTO data_sources(id,name,url,license,license_url,scope,retrieved_at) VALUES(?,?,?,?,?,?,?)', (extra_id, name, url, lic, url, scope, started))
    entities = {}  # qid -> dict(en, ru, sl)
    kept = []
    # extra specs: Linguabase categories linked to Wikidata, and word / letter tasks (see linguabase_import.py, words_import.py)
    for fname in ('linguabase_specs.json', 'word_specs.json'):
        path = os.path.join(OUT, fname)
        if not os.path.exists(path):
            continue
        for x in json.load(open(path, encoding='utf-8')):
            if 'words' in x:
                ans = []
                for wid, en, ru, w in x['words']:
                    entities.setdefault(wid, {'en': en or None, 'ru': ru or None, 'sl': 0, 'word': True, 'src': 'linguabase' if wid.startswith('w:en:') else 'hunspell_ru'})
                    ans.append(wid)
                x['weights'] = {wid: w for wid, _, _, w in x['words']}
                del x['words']
                kept.append((x, sorted(set(ans))))
            else:
                x = dict(x)
                x['q'] = 'VALUES ?i { ' + ' '.join('wd:' + e for e in x['entities']) + ' }'
                x['minSitelinks'] = 0
                specs['questions'].append(x)
    for spec in specs['questions']:
        if only and spec['id'] not in only:
            continue
        if spec.get('retired'):
            continue  # removed formats stay documented in question_specs.json but are never built
        q = spec_query(spec, specs['templates'])
        key = spec['id'] + '_' + hashlib.sha1(q.encode()).hexdigest()[:8]
        print('query', spec['id'], file=sys.stderr)
        rows = sparql(q, key, args.offline)
        answers = {}
        for b in rows:
            e = qid(b['i']['value'])
            ent = entities.setdefault(e, {'en': None, 'ru': None, 'sl': int(b['sl']['value']), 'cand': {'en': set(), 'ru': set()}, 'tn': set()})
            for lang in LANGS:
                if lang in b:
                    ent['cand'][lang].add(b[lang]['value'])
            if 'tn' in b:
                ent['tn'].add(b['tn']['value'])
            answers[e] = ent
        for e in list(answers):
            ent = answers[e]
            for lang in LANGS:
                # a vernacular name beats the scientific one ("polar bear", not "Ursus maritimus")
                c = sorted(ent['cand'][lang], key=lambda x: (x in ent['tn'], len(x), x))
                if c:
                    ent[lang] = c[0]
                    ent.setdefault('extra', set()).update((lang, x) for x in c[1:])
            for t in ent['tn']:
                ent.setdefault('extra', set()).add(('la', t))
            if not ent['en'] and not ent['ru']:
                del answers[e]
        cap = spec.get('maxAnswers', 1500)
        if len(answers) > cap:
            answers = dict(sorted(answers.items(), key=lambda kv: -popularity_of(kv[0], kv[1]))[:cap])
        if len(answers) < 12:
            print('  SKIP', spec['id'], 'only', len(answers), 'answers', file=sys.stderr)
            continue
        kept.append((spec, sorted(answers)))

    # aliases in batches (both languages, one query per batch)
    ids = sorted(entities)
    wd_ids = [e for e in ids if not entities[e].get('word')]
    aliases = {}
    for n in range(0, len(wd_ids), 250):
        batch = wd_ids[n:n + 250]
        q = ('SELECT ?i ?a WHERE { VALUES ?i { ' + ' '.join('wd:' + x for x in batch) +
             ' } ?i skos:altLabel ?a FILTER(lang(?a)="en" || lang(?a)="ru") }')
        key = 'aliases_' + hashlib.sha1(q.encode()).hexdigest()[:12]
        for b in sparql(q, key, args.offline):
            aliases.setdefault(qid(b['i']['value']), []).append((b['a']['xml:lang'], b['a']['value']))
        print('aliases', min(n + 250, len(wd_ids)), '/', len(wd_ids), file=sys.stderr)

    backfill_labels(entities, wd_ids, aliases, args.offline)
    cur = con.cursor()
    for e in ids:
        d = entities[e]
        if d.get('word'):
            cur.execute('INSERT INTO entities(id,wikidata_id,source_id) VALUES(?,?,?)', (e, None, d['src']))
            for lang in LANGS:
                if d[lang]:
                    cur.execute('INSERT INTO entity_translations(entity_id,lang,label,status,source_id) VALUES(?,?,?,?,?)', (e, lang, d[lang], 'source', d['src']))
            continue
        cur.execute('INSERT INTO entities(id,wikidata_id,source_id) VALUES(?,?,?)', (e, e, 'wikidata'))
        for lang in LANGS:
            if d[lang]:
                cur.execute('INSERT INTO entity_translations(entity_id,lang,label,status,source_id) VALUES(?,?,?,?,?)',
                            (e, lang, d[lang], 'source', 'wikidata'))
        seen = set()
        for lang, a in sorted(d.get('extra', ())) + aliases.get(e, []):
            if len(a) > 80 or (lang, a.lower()) in seen:
                continue
            seen.add((lang, a.lower()))
            cur.execute('INSERT OR IGNORE INTO entity_aliases(entity_id,lang,alias,kind,source_id) VALUES(?,?,?,?,?)',
                        (e, lang, a, 'alias', 'wikidata'))
        cur.execute('INSERT INTO rarity_features(entity_id,feature,value,source_id) VALUES(?,?,?,?)',
                    (e, 'sitelinks', d['sl'], 'wikidata'))
        if e in QRANK:
            cur.execute('INSERT INTO rarity_features(entity_id,feature,value,source_id) VALUES(?,?,?,?)',
                        (e, 'qrank', QRANK[e], 'qrank'))

    cats = sorted({s['category'] for s, _ in kept})
    for c in cats:
        cur.execute('INSERT INTO categories(id) VALUES(?)', (c,))
    snap = cur.execute('INSERT INTO rarity_snapshots(algorithm,mode,created_at,note) VALUES(?,?,?,?)',
                       (ALGO, 'INITIAL', started, 'preliminary heuristic prior from Wikidata sitelinks; not a trained model')).lastrowid
    alpha = tiers_cfg['prior']['alpha']
    for spec, ans in kept:
        src = spec.get('source') or ('linguabase' if spec['id'].startswith('w_en_') else 'hunspell_ru' if spec['id'].startswith('w_ru_') else 'wikidata')
        cur.execute('INSERT OR IGNORE INTO categories(id) VALUES(?)', (spec['category'],))
        cur.execute('INSERT INTO questions(id,category_id,answer_lang,source_id,spec) VALUES(?,?,?,?,?)',
                    (spec['id'], spec['category'], spec.get('answerLang'), src, json.dumps(spec, ensure_ascii=False)))
        for lang in LANGS:
            cur.execute('INSERT INTO question_translations(question_id,lang,text,status) VALUES(?,?,?,?)',
                        (spec['id'], lang, spec[lang], 'source'))
        if spec.get('weights'):  # combined prior computed by the importer (familiarity tier x QRank, or word frequency)
            weights = {e: max(1e-12, spec['weights'].get(e, 0)) for e in ans}
        else:
            weights = {e: popularity_of(e, entities[e]) ** alpha for e in ans}
        total = sum(weights.values())
        for e in ans:
            p = weights[e] / total
            tier = next(t['code'] for t in sorted(tiers_cfg['tiers'], key=lambda t: t['sort']) if p >= t['minShare'])
            cur.execute('INSERT INTO question_answers(question_id,entity_id,prior_share,tier,rarity_source,snapshot_id) VALUES(?,?,?,?,?,?)',
                        (spec['id'], e, p, tier, 'prior', snap))
    for lang in LANGS:
        cur.execute("INSERT INTO translation_progress(lang,questions_total,questions_done,entities_total,entities_done) "
                    "SELECT ?,(SELECT count(*) FROM questions),(SELECT count(*) FROM question_translations WHERE lang=?),"
                    "(SELECT count(*) FROM entities),(SELECT count(*) FROM entity_translations WHERE lang=?)", (lang, lang, lang))
    cur.execute('INSERT INTO import_history(source_id,started_at,finished_at,questions,entities,note) VALUES(?,?,?,?,?,?)',
                ('wikidata', started, datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
                 len(kept), len(ids), 'build_rarity_db.py'))
    con.commit()
    con.execute('VACUUM')
    con.close()
    os.replace(tmp_db, DB)
    export_bundle()


def export_bundle():
    """Compact runtime bundle: questions with their answers, and a general dictionary of every entity."""
    con = sqlite3.connect(DB)
    retired = {q['id'] for q in json.load(open(os.path.join(HERE, 'question_specs.json'), encoding='utf-8'))['questions'] if q.get('retired')}
    qa_file = os.path.join(OUT, 'review', 'qa.json')
    qa_pass = set(json.load(open(qa_file, encoding='utf-8')).get('pass', [])) if os.path.exists(qa_file) else set()
    label = {}
    for e, lang, l in con.execute('SELECT entity_id,lang,label FROM entity_translations'):
        label.setdefault(e, {})[lang] = l
    al = {}
    for e, a in con.execute('SELECT entity_id,alias FROM entity_aliases'):
        al.setdefault(e, []).append(a)
    sl = dict(con.execute("SELECT entity_id,value FROM rarity_features WHERE feature='sitelinks'"))
    qr = dict(con.execute("SELECT entity_id,value FROM rarity_features WHERE feature='qrank'"))
    # popularity for autocomplete ranking: QRank, else a cautious stand in from sitelinks (same rule as the prior)
    ents = [[e, label[e].get('en', ''), label[e].get('ru', ''), int(qr.get(e, 50 * (sl.get(e, 0) + 1))), al.get(e, [])] for e in sorted(label)]
    qs = []
    for qid_, cat in con.execute('SELECT id,category_id FROM questions ORDER BY id').fetchall():
        tr = dict(con.execute('SELECT lang,text FROM question_translations WHERE question_id=?', (qid_,)))
        answers = [[e, float('%.6g' % max(p, 1e-12))] for e, p in con.execute('SELECT entity_id,prior_share FROM question_answers WHERE question_id=? ORDER BY entity_id', (qid_,))]
        spec = json.loads(con.execute('SELECT spec FROM questions WHERE id=?', (qid_,)).fetchone()[0])
        if spec.get('dictionaryOnly') or qid_ in retired:
            continue  # dictionary only sets are already in the entity list; retired formats never play
        cat = {'geo': 'geography', 'film': 'films', 'games': 'videogames', 'tech': 'technology', 'series': 'films', 'space': 'science', 'plants': 'animals', 'transport': 'technology'}.get(cat, cat)  # one name per category group (selector diversity)
        q = {'id': qid_, 'category': cat, 'en': tr.get('en'), 'ru': tr.get('ru'), 'reviewed': (qid_ in qa_pass) if qa_pass else bool(spec.get('reviewed')),  # with a QA run, only what passed the gate plays
             'family': spec.get('family') or spec.get('t') or qid_, 'answers': answers}
        for k in ('answerLang', 'typo', 'answerAliases'):
            if k in spec:
                q[k] = spec[k]
        qs.append(q)
    con.close()
    os.makedirs(os.path.dirname(BUNDLE), exist_ok=True)
    data = json.dumps({'version': 1, 'algorithm': ALGO, 'source': 'Wikidata CC0', 'entities': ents, 'questions': qs},
                      ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    with gzip.GzipFile(BUNDLE, 'wb', mtime=0) as f:
        f.write(data)
    print('bundle', BUNDLE, len(qs), 'questions', len(ents), 'entities', os.path.getsize(BUNDLE), 'bytes', file=sys.stderr)


if __name__ == '__main__':
    main()
