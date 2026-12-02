#!/usr/bin/env python3
"""Localization exchange for the rarity database (for a second agent such as Codex).

  export  -> localization/export/{questions,entities}.tsv, localization/TRANSLATION_PROGRESS.json, localization/STATS.json
  check   <file.jsonl>          validate a translation batch, change nothing
  import  <file.jsonl>          validate, then write into generated/rarity/rarity.db in ONE transaction

Batch format (JSON Lines, UTF-8, one object per line; see localization/TRANSLATION_GUIDE.md):
  {"type":"question","id":"wd_mammal","lang":"uk","text":"Назви ссавця","status":"machine"}
  {"type":"entity","id":"Q140","lang":"uk","label":"Лев","status":"human"}
  {"type":"alias","id":"Q140","lang":"ru","alias":"царь зверей"}
Rules enforced: ids must exist; lang is a 2-3 letter code; no rarity/points/tier/prior fields at all; no duplicate
(type,id,lang[,alias]) inside a batch; source rows (status 'source', the original Wikidata data) are never
overwritten; an alias may not equal another entity's label in the same question (it would merge two answers).
"""
import csv, json, os, re, sqlite3, sys, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DB = os.path.join(ROOT, 'generated', 'rarity', 'rarity.db')
LOC = os.path.join(ROOT, 'localization')
FORBIDDEN = {'rarity', 'points', 'tier', 'prior', 'prior_share', 'share', 'score'}
LANG = re.compile(r'^[a-z]{2,3}$')
STATUSES = {'machine', 'human', 'review'}


def norm(s):
    return re.sub(r'[^\w+#]+', '', s.lower().replace('ё', 'е'))


def export():
    con = sqlite3.connect(DB)
    os.makedirs(os.path.join(LOC, 'export'), exist_ok=True)
    langs = [r[0] for r in con.execute('SELECT DISTINCT lang FROM question_translations UNION SELECT DISTINCT lang FROM entity_translations ORDER BY 1')]
    with open(os.path.join(LOC, 'export', 'questions.tsv'), 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f, delimiter='\t', lineterminator='\n')
        w.writerow(['question_id', 'category', 'answer_lang', 'reviewed', 'answers'] + ['text_' + l for l in langs])
        for qid, cat, al, spec in con.execute('SELECT id,category_id,answer_lang,spec FROM questions ORDER BY id'):
            sp = json.loads(spec)
            if sp.get('dictionaryOnly'):
                continue
            tr = dict(con.execute('SELECT lang,text FROM question_translations WHERE question_id=?', (qid,)))
            n = con.execute('SELECT count(*) FROM question_answers WHERE question_id=?', (qid,)).fetchone()[0]
            w.writerow([qid, cat, al or '', int(bool(sp.get('reviewed'))), n] + [tr.get(l, '') for l in langs])
    with open(os.path.join(LOC, 'export', 'entities.tsv'), 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f, delimiter='\t', lineterminator='\n')
        w.writerow(['entity_id'] + ['label_' + l for l in langs] + ['aliases', 'questions'])
        for (eid,) in con.execute('SELECT id FROM entities ORDER BY id'):
            lab = dict(con.execute('SELECT lang,label FROM entity_translations WHERE entity_id=?', (eid,)))
            al = ' | '.join(a for (a,) in con.execute('SELECT alias FROM entity_aliases WHERE entity_id=? ORDER BY lang,alias', (eid,)))
            qs = ','.join(q for (q,) in con.execute("SELECT question_id FROM question_answers WHERE entity_id=? AND question_id NOT LIKE 'dict_%'", (eid,)))
            w.writerow([eid] + [lab.get(l, '') for l in langs] + [al, qs])
    prog = {'generated_at': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'), 'languages': {}}
    for lang, qt, qd, et, ed in con.execute('SELECT lang,questions_total,questions_done,entities_total,entities_done FROM translation_progress'):
        prog['languages'][lang] = {'questions': [qd, qt], 'entities': [ed, et]}
    json.dump(prog, open(os.path.join(LOC, 'TRANSLATION_PROGRESS.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    stats = {k: con.execute(q).fetchone()[0] for k, q in {
        'questions_playable_reviewed': "SELECT count(*) FROM questions WHERE spec LIKE '%\"reviewed\": true%'",
        'questions_total': "SELECT count(*) FROM questions WHERE id NOT LIKE 'dict_%'",
        'dictionary_only_sets': "SELECT count(*) FROM questions WHERE id LIKE 'dict_%'",
        'entities': 'SELECT count(*) FROM entities',
        'entity_aliases': 'SELECT count(*) FROM entity_aliases',
        'question_answer_links': "SELECT count(*) FROM question_answers WHERE question_id NOT LIKE 'dict_%'",
        'entities_with_qrank': "SELECT count(*) FROM rarity_features WHERE feature='qrank'",
        'categories': 'SELECT count(*) FROM categories'}.items()}
    stats['tiers'] = dict(con.execute("SELECT tier,count(*) FROM question_answers WHERE question_id NOT LIKE 'dict_%' GROUP BY tier"))
    stats['db_bytes'] = os.path.getsize(DB)
    stats['sources'] = [dict(zip(('id', 'license', 'retrieved_at'), r)) for r in con.execute('SELECT id,license,retrieved_at FROM data_sources')]
    json.dump(stats, open(os.path.join(LOC, 'STATS.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(json.dumps(stats, ensure_ascii=False))


def load(path):
    rows, errors, seen = [], [], set()
    with open(path, encoding='utf-8') as f:
        for n, line in enumerate(f, 1):
            if not line.strip():
                continue
            try:
                o = json.loads(line)
            except ValueError as e:
                errors.append(f'line {n}: not JSON ({e})'); continue
            bad = FORBIDDEN & set(o)
            if bad:
                errors.append(f'line {n}: rarity data may not be changed by translation ({", ".join(sorted(bad))})')
            t, i, lang = o.get('type'), o.get('id'), o.get('lang', '')
            if t not in ('question', 'entity', 'alias'):
                errors.append(f'line {n}: type must be question, entity or alias'); continue
            if not LANG.match(lang or ''):
                errors.append(f'line {n}: bad lang {lang!r}')
            val = o.get({'question': 'text', 'entity': 'label', 'alias': 'alias'}[t], '')
            if not isinstance(val, str) or not val.strip() or len(val) > 200:
                errors.append(f'line {n}: empty or too long value')
            if t != 'alias' and o.get('status', 'machine') not in STATUSES:
                errors.append(f'line {n}: status must be one of {sorted(STATUSES)}')
            key = (t, i, lang, norm(val) if t == 'alias' else '')
            if key in seen:
                errors.append(f'line {n}: duplicate {key}')
            seen.add(key)
            rows.append((n, o))
    return rows, errors


def validate(con, rows, errors):
    for n, o in rows:
        t, i, lang = o['type'], o['id'], o.get('lang')
        table = 'questions' if t == 'question' else 'entities'
        if not con.execute(f'SELECT 1 FROM {table} WHERE id=?', (i,)).fetchone():
            errors.append(f'line {n}: unknown {t} id {i}'); continue
        if t == 'question':
            r = con.execute('SELECT status FROM question_translations WHERE question_id=? AND lang=?', (i, lang)).fetchone()
            if r and r[0] == 'source':
                errors.append(f'line {n}: {i}/{lang} is original source text and is never overwritten')
        if t == 'entity':
            r = con.execute('SELECT status FROM entity_translations WHERE entity_id=? AND lang=?', (i, lang)).fetchone()
            if r and r[0] == 'source':
                errors.append(f'line {n}: {i}/{lang} is an original Wikidata label and is never overwritten (add an alias instead)')
        if t in ('entity', 'alias'):
            val = norm(o.get('label') or o.get('alias'))
            clash = con.execute('''SELECT DISTINCT qa2.entity_id FROM question_answers qa1 JOIN question_answers qa2 ON qa1.question_id=qa2.question_id
                                   AND qa2.entity_id<>qa1.entity_id WHERE qa1.entity_id=?''', (i,)).fetchall()
            others = {e for (e,) in clash}
            if others:
                names = con.execute('SELECT entity_id,label FROM entity_translations WHERE entity_id IN (%s) UNION ALL SELECT entity_id,alias FROM entity_aliases WHERE entity_id IN (%s)'
                                    % (','.join('?' * len(others)), ','.join('?' * len(others))), list(others) * 2).fetchall()
                hit = [e for e, l in names if norm(l) == val]
                if hit:
                    errors.append(f'line {n}: {val!r} already names {hit[0]} in the same question; it would merge two answers')


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ('export', 'check', 'import'):
        print(__doc__); sys.exit(2)
    if sys.argv[1] == 'export':
        export(); return
    rows, errors = load(sys.argv[2])
    con = sqlite3.connect(DB)
    con.execute('PRAGMA foreign_keys=ON')
    validate(con, rows, errors)
    if errors:
        print('\n'.join(errors)); print(f'REFUSED: {len(errors)} problem(s), nothing written'); sys.exit(1)
    if sys.argv[1] == 'check':
        print(f'OK: {len(rows)} rows would be imported'); return
    with con:  # one transaction: all or nothing
        for _, o in rows:
            if o['type'] == 'question':
                con.execute('INSERT INTO question_translations(question_id,lang,text,status) VALUES(?,?,?,?) ON CONFLICT(question_id,lang) DO UPDATE SET text=excluded.text,status=excluded.status',
                            (o['id'], o['lang'], o['text'].strip(), o.get('status', 'machine')))
            elif o['type'] == 'entity':
                con.execute('INSERT INTO entity_translations(entity_id,lang,label,status) VALUES(?,?,?,?) ON CONFLICT(entity_id,lang) DO UPDATE SET label=excluded.label,status=excluded.status',
                            (o['id'], o['lang'], o['label'].strip(), o.get('status', 'machine')))
            else:
                con.execute("INSERT OR IGNORE INTO entity_aliases(entity_id,lang,alias,kind) VALUES(?,?,?,'manual')", (o['id'], o['lang'], o['alias'].strip()))
        for (lang,) in con.execute('SELECT DISTINCT lang FROM question_translations UNION SELECT DISTINCT lang FROM entity_translations').fetchall():
            con.execute('INSERT OR REPLACE INTO translation_progress VALUES(?,(SELECT count(*) FROM questions),(SELECT count(*) FROM question_translations WHERE lang=?),'
                        '(SELECT count(*) FROM entities),(SELECT count(*) FROM entity_translations WHERE lang=?))', (lang, lang, lang))
    print(f'IMPORTED: {len(rows)} rows (rarity untouched)')


if __name__ == '__main__':
    main()
