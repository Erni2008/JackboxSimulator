# Rarity database schema (v1)

File: `generated/rarity/rarity.db` (SQLite, built by `python3 tools/rarity/build_rarity_db.py`, ~17 MB, not committed;
rebuild offline from the cache with `--offline`). DDL: `tools/rarity/schema.sql`. Runtime copy for the server:
`server/src/main/resources/rarity/bank.json.gz` (~1 MB).

One id space for all languages: question ids (`wd_mammal`) and entity ids (Wikidata `Q140`) are the same in every
language; translations hang off them. Rarity belongs to `(question_id, entity_id)`.

| Table | Purpose | Key |
|---|---|---|
| data_sources, import_history | provenance, licences, versions | id |
| categories | 16 categories | id |
| rarity_tiers | tier code, names, points, share bounds | code |
| questions | stable id, category, `answer_lang` (set for letter/spelling tasks), version, active, generating spec | id |
| question_translations | text per language, status source/machine/human/review | (question_id, lang) |
| entities | stable id = Wikidata id | id |
| entity_translations | main label per language | (entity_id, lang) |
| entity_aliases | alternative names (kind alias/spelling/plural/translit/manual) | (entity_id, lang, alias) |
| question_answers | valid answer links + prior share, tier, rarity_source, snapshot | (question_id, entity_id) |
| rarity_features | sitelinks, qrank, … with source | (entity_id, feature) |
| rarity_snapshots | algorithm, mode, time | id |
| player_answer_events | dedupe UNIQUE(match, player, question) | event_id |
| question_statistics, answer_statistics | aggregates (per language rows for diagnostics) | |
| translation_progress | per language counts | lang |

Different things with one name stay different entities (Jaguar the animal Q35694 ≠ Jaguar Cars); an alias shared by
two answers of one question is dropped at load time rather than guessed.
Backups/restore: the build writes `rarity.db.building` and atomically renames; translation imports run in one
transaction. Migrations: bump `schema_version` and add a numbered `ALTER` script next to schema.sql.
