#!/usr/bin/env python3
"""Word and letter tasks ("Name a word ending in HOOD", "Назови слово с двумя Н", "an animal with five letters").

Sources: English words and familiarity from Linguabase vocabulary.core (CC0); Russian lemmas from the Hunspell ru_RU
list already shipped with the server (BSD style, server/src/main/resources/validation/words_ru_LICENSE.txt);
derived entity tasks from the generated Wikidata bank. Every task fixes the answer language (answerLang) and is
validated exactly (typo 0): a typo changes the word, so it is never forgiven.
Prior (PRELIMINARY): English 1/rank^0.9 by Linguabase familiarity rank; Russian has no licensed frequency list, so
1/len^2, multiplied by (QRank+1)^0.3 when the word is the name of a known Wikidata item (кошка, город, ...).
Output: generated/rarity/word_specs.json
"""
import gzip, json, os, re, sys, sqlite3
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_rarity_db as B

EN_SRC = '/Volumes/WindowsVM/FinalAnswer_data/linguabase/vocabulary.core.tsv.gz'
RU_SRC = os.path.join(B.ROOT, 'server/src/main/resources/validation/words_ru.txt.gz')
OUT = os.path.join(B.OUT, 'word_specs.json')
BLOCK_EN = re.compile(r'fuck|shit|cunt|porn|nigg|^(dick|cock|rape|anal|anus|tits?|cum|crap|weed|heroin)$|^(pussy|whore|slut|bitch|bastard|fag|rapist|sex|penis|vagin|orgasm|nazi|titty|boob|jizz|wank|piss|crappy|dildo|horny|nude|naked|kill|suicid|cocaine|hitler)')
BLOCK_RU = re.compile(r'ху[йеёяи]|пизд|^(вы|за|до|на|от|по|у|раз|об|под|про|съ|из)?[её]б[аеиклнуыо]|долбо|бля|^муд[ао]|залуп|^сук[аи]|пид[оа]р|гандон|шлюх|дроч|жоп|^сра[нт]|говн|педик|секс|порн|нацис|гитлер|наркот|убий|самоуб')

EN_RULES = [
    ('hood', 'end', 'hood'), ('ship', 'end', 'ship'), ('ness', 'end', 'ness'), ('ology', 'end', 'ology'), ('ism', 'end', 'ism'),
    ('able', 'end', 'able'), ('ward', 'end', 'ward'), ('less', 'end', 'less'), ('phobia', 'end', 'phobia'), ('ette', 'end', 'ette'),
    ('ock', 'end', 'ock'), ('ight', 'end', 'ight'),
    ('therm', 'has', 'therm'), ('graph', 'has', 'graph'), ('phon', 'has', 'phon'), ('port', 'has', 'port'), ('struct', 'has', 'struct'),
    ('scope', 'has', 'scope'), ('aqua', 'has', 'aqua'), ('cycl', 'has', 'cycl'), ('bio', 'has', 'bio'), ('ough', 'has', 'ough'),
    ('over', 'start', 'over'), ('under', 'start', 'under'), ('micro', 'start', 'micro'), ('auto', 'start', 'auto'), ('tele', 'start', 'tele'),
    ('super', 'start', 'super'), ('inter', 'start', 'inter'), ('sub', 'start', 'sub'),
    ('zz2', 'count', 'z'), ('xx', 'has', 'x'), ('oo', 'has', 'oo'), ('ee', 'has', 'ee'), ('qu', 'has', 'qu'), ('kn', 'start', 'kn'),
]
RU_RULES = [
    ('ость', 'end', 'ость'), ('ник', 'end', 'ник'), ('тель', 'end', 'тель'), ('ция', 'end', 'ция'), ('изм', 'end', 'изм'), ('ство', 'end', 'ство'),
    ('онок', 'end', 'онок'), ('ушка', 'end', 'ушка'), ('арь', 'end', 'арь'), ('ница', 'end', 'ница'), ('ок', 'end', 'ок'),
    ('пере', 'start', 'пере'), ('при', 'start', 'при'), ('без', 'start', 'без'), ('само', 'start', 'само'), ('водо', 'start', 'водо'),
    ('под', 'start', 'под'), ('рас', 'start', 'рас'), ('авто', 'start', 'авто'),
    ('вод', 'has', 'вод'), ('свет', 'has', 'свет'), ('ход', 'has', 'ход'), ('лес', 'has', 'лес'), ('кот', 'has', 'кот'), ('мир', 'has', 'мир'),
    ('нн', 'has', 'нн'), ('сс', 'has', 'сс'), ('лл', 'has', 'лл'), ('ъ', 'has', 'ъ'), ('ф', 'has', 'ф'), ('щ', 'start', 'щ'), ('э', 'start', 'э'),
    ('ё', 'has', 'ё'), ('аа', 'samefl', ''), ('ую', 'end', 'ую'),
]


def ok_rule(w, kind, s):
    if kind == 'end': return w.endswith(s) and len(w) > len(s) + 1
    if kind == 'start': return w.startswith(s) and len(w) > len(s) + 1
    if kind == 'has': return s in w and w != s
    if kind == 'count': return w.count(s) >= 2
    if kind == 'samefl': return len(w) >= 4 and w[0] == w[-1]
    return False


def phrase(lang, rid, kind, s):
    if lang == 'en':
        S = s.upper()
        return {'end': f'Name a word ending in {S}', 'start': f'Name a word starting with {S}', 'has': f'Name a word containing {S}',
                'count': f'Name a word with at least two letters {S}'}[kind] if rid != 'xx' else 'Name a word containing the letter X'
    S = s.upper()
    if kind == 'samefl': return 'Назови русское слово, которое начинается и заканчивается на одну и ту же букву'
    return {'end': f'Назови русское слово, которое заканчивается на «{S}»', 'start': f'Назови русское слово, которое начинается на «{S}»',
            'has': f'Назови русское слово, в котором есть «{S}»'}[kind]


def phrase_other(lang, rid, kind, s):
    """the same task worded in the other UI language, still asking for the same answer language"""
    S = s.upper()
    if lang == 'en':
        return {'end': f'Назови английское слово, которое заканчивается на {S}', 'start': f'Назови английское слово, которое начинается на {S}',
                'has': f'Назови английское слово, в котором есть {S}', 'count': f'Назови английское слово, где минимум две буквы {S}'}[kind] if rid != 'xx' else 'Назови английское слово с буквой X'
    if kind == 'samefl': return 'Name a Russian word that starts and ends with the same letter'
    return {'end': f'Name a Russian word ending in «{S}»', 'start': f'Name a Russian word starting with «{S}»', 'has': f'Name a Russian word containing «{S}»'}[kind]


def main():
    en = []
    with gzip.open(EN_SRC, 'rt', encoding='utf-8') as f:
        next(f)
        for line in f:
            w, score, rank, core, crank, mwe, nch, nw = line.rstrip('\n').split('\t')
            if core != 'true' or mwe == 'true' or not re.fullmatch(r'[a-z]{4,18}', w) or BLOCK_EN.search(w) or int(rank) > 150000:
                continue
            en.append((w, int(rank)))
    ru = []
    with gzip.open(RU_SRC, 'rt', encoding='utf-8') as f:
        for line in f:
            w = line.strip()
            if re.fullmatch(r'[а-яё]{4,16}', w) and not BLOCK_RU.search(w):
                ru.append(w)
    # Wikidata names of known things boost Russian words (кошка, город)
    con = sqlite3.connect(B.DB)
    qr = dict(con.execute("SELECT lower(t.label), max(f.value) FROM entity_translations t JOIN rarity_features f ON f.entity_id=t.entity_id AND f.feature='qrank' WHERE t.lang='ru' GROUP BY lower(t.label)"))
    specs = []
    for rid, kind, s in EN_RULES:
        ws = [(w, r) for w, r in en if ok_rule(w, kind, s)]
        ws = sorted(ws, key=lambda x: x[1])[:3000]
        if len(ws) < 12: continue
        specs.append({'id': 'w_en_' + rid, 'category': 'language', 'en': phrase('en', rid, kind, s), 'ru': phrase_other('en', rid, kind, s),
                      'answerLang': 'en', 'typo': 0, 'family': 'words:en:' + kind,
                      'words': [['w:en:' + w, w, '', round((1.0 / r) ** .9 * 1e4, 6)] for w, r in ws]})
    for rid, kind, s in RU_RULES:
        ws = [w for w in ru if ok_rule(w, kind, s)]
        weighted = sorted(((w, (1.0 / len(w)) ** 2 * (qr.get(w, 0) + 1) ** .3) for w in ws), key=lambda x: -x[1])[:3000]
        if len(weighted) < 12: continue
        specs.append({'id': 'w_ru_' + rid, 'category': 'language', 'en': phrase_other('ru', rid, kind, s), 'ru': phrase('ru', rid, kind, s),
                      'answerLang': 'ru', 'typo': 0, 'family': 'words:ru:' + kind,
                      'words': [['w:ru:' + w, '', w, round(x, 8)] for w, x in weighted]})
    specs += derived(con)
    json.dump(specs, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False)
    print('word specs', len(specs), [ (s['id'], len(s.get('words') or s.get('entities'))) for s in specs ], file=sys.stderr)


def derived(con):
    """letter conditions on known answer sets; only the aliases that meet the condition are accepted"""
    out = []
    def entity_names(qids_sql, lang):
        rows = con.execute(f"SELECT DISTINCT qa.entity_id FROM question_answers qa WHERE qa.question_id IN ({qids_sql})").fetchall()
        names = {}
        for (e,) in rows:
            ns = [l for (l,) in con.execute('SELECT label FROM entity_translations WHERE entity_id=? AND lang=?', (e, lang))]
            ns += [a for (a,) in con.execute('SELECT alias FROM entity_aliases WHERE entity_id=? AND lang=?', (e, lang))]
            names[e] = ns
        return names
    animals = "SELECT id FROM questions WHERE id IN ('wd_mammal','wd_bird','wd_reptile','wd_amphibian','wd_insect','wd_fish') OR id LIKE 'wd_tax_%'"
    countries = "SELECT id FROM questions WHERE id LIKE 'wd_country_%'"
    caps = "SELECT 'wd_capital'"
    letters_ru = re.compile(r'^[а-яё]+$', re.I)
    letters_en = re.compile(r'^[a-z]+$', re.I)
    def add(sid, en, ru, lang, src, cond, family):
        names = entity_names(src, lang)
        keep = {}
        for e, ns in names.items():
            good = sorted({n for n in ns if cond(n)})
            if good: keep[e] = good
        if len(keep) >= 12:
            out.append({'id': sid, 'category': 'language', 'en': en, 'ru': ru, 'answerLang': lang, 'typo': 0, 'family': family,
                        'entities': sorted(keep), 'answerAliases': keep})
    for n in (4, 5, 6):
        add(f'd_animal_len{n}_ru', f'Name an animal whose Russian name has exactly {n} letters', f'Назови животное, в названии которого ровно {n} букв', 'ru', animals,
            lambda s, n=n: bool(letters_ru.match(s)) and len(s) == n, 'derived:len')
        add(f'd_animal_len{n}_en', f'Name an animal whose English name has exactly {n} letters', f'Назови животное, в английском названии которого ровно {n} букв', 'en', animals,
            lambda s, n=n: bool(letters_en.match(s)) and len(s) == n, 'derived:len')
    for L in 'КМБСАТ':
        add(f'd_country_ru_{L}', f'Name a country whose Russian name starts with {L}', f'Назови страну на букву «{L}»', 'ru', countries, lambda s, L=L: s[:1].upper() == L, 'derived:letter')
    for L in 'SMBCGP':
        add(f'd_country_en_{L}', f'Name a country starting with {L}', f'Назови страну, английское название которой начинается на {L}', 'en', countries, lambda s, L=L: s[:1].upper() == L, 'derived:letter')
    for n in (4, 5, 6):
        add(f'd_capital_len{n}_ru', f'Name a capital city whose Russian name has {n} letters', f'Назови столицу, в названии которой {n} букв', 'ru', caps,
            lambda s, n=n: bool(letters_ru.match(s)) and len(s) == n, 'derived:len')
    return out


if __name__ == '__main__':
    main()
