# Translation guide

## Batch format (JSON Lines, UTF-8)
```
{"type":"question","id":"wd_mammal","lang":"uk","text":"Назви ссавця","status":"machine"}
{"type":"entity","id":"Q140","lang":"uk","label":"Лев","status":"human"}
{"type":"alias","id":"Q140","lang":"ru","alias":"царь зверей"}
```
`status`: `machine` (you), `human` (checked by a person), `review` (doubtful). Example: `examples/uk_example.jsonl`.

## Meaning first
* A question must keep exactly the same set of valid answers in every language. "Name a mammal" → «Назови
  млекопитающее», not «Назови животное».
* Letter, rhyme and spelling tasks are not translated literally: they carry `answer_lang` and say in which language to answer.
* Imperative, short, no hyphens or dashes in host spoken lines (the host voice reads question texts).

## Entity names
* Use the name a player would type: «лев», not «Panthera leo». Scientific names already exist as aliases.
* Plural forms are aliases, not labels (label «хамелеон», alias «хамелеоны»).
* Ё is written where it belongs; matching treats Е and Ё as equal anyway.
* Do not transliterate when a native name exists (Germany → Германия, not Джермани).

## Checks the importer runs
unknown ids · bad language code · empty/too long text · duplicate rows · any rarity field · overwriting `source`
rows · an alias that already names another answer of the same question. Any problem refuses the whole batch.
