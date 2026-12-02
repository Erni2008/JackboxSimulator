# Data sources (rarity engine)

Only sources whose **data** licence allows commercial use are imported. Checked on 2026-12-02.

| Source | What we use | Data licence | Verified where | Status |
|---|---|---|---|---|
| Wikidata | items, en/ru labels, aliases, class membership, sitelink counts | CC0 1.0 (structured data) | wikidata.org/wiki/Wikidata:Licensing | **imported** |
| QLever Wikidata endpoint (qlever.dev, Univ. Freiburg) | only a faster query service over the same Wikidata data | data stays Wikidata CC0 | — | used for queries (WDQS timed out on taxon paths) |
| Wikidata QRank | popularity rank per item (aggregated Wikimedia pageviews) | data CC0 1.0, code MIT | github.com/brawer/wikidata-qrank README badges + licence section | **imported** (streamed; only our items kept) |
| Linguabase (IDEA.org) | `categories` (topic → member words, suitability, familiarity tiers) for everyday/food/animals… questions; `vocabulary.core` familiarity for English word tasks | CC0 1.0 ("no attribution required, commercial use welcome", dataset card) | huggingface.co/datasets/linguabase/linguabase | **imported** (members linked to Wikidata items by label + class vote) |
| Wikimedia Pageviews API | per language pageviews | CC0 for the data (Wikimedia analytics) | doc.wikimedia.org analytics API | **not used**: QRank already aggregates pageviews; per language calibration is a later step |
| Hunspell ru_RU lemmas | (already in the project, THINK OR DIE) | BSD style | server/src/main/resources/validation/words_ru_LICENSE.txt | not used here |

Never used: Krillion question/answer/rarity data (no permission), any scraped game data.

## Versions
* Wikidata via qlever.dev, retrieved 2026-12-02 (raw responses cached in `generated/rarity/raw/`, not committed).
* QRank `qrank.csv.gz` downloaded 2026-12-02 (120 MB, 34,290,997 items) to `/Volumes/WindowsVM/FinalAnswer_data/qrank/` (not committed).
* Both are recorded in the `data_sources` and `import_history` tables of the database.

## Attribution
CC0 needs none; we still credit "Data: Wikidata (CC0), QRank by Sascha Brawer (CC0)" in the credits.

| Code reference | Licence | Use |
|---|---|---|
| openkrillion.com-service | MIT | studied; mechanics re implemented, no code copied (if code is ever copied, keep its MIT notice in licenses/) |
| krillion-endless | none (all rights reserved) | read only for behaviour; nothing copied |
