# Rules for agents working on rarity localization

You translate and enrich data. You do **not** change ids, rarity, points, tiers, priors, engine code or source data.

## You may
* translate questions and entity labels into new languages (`uk`, `de`, …) and improve Russian/English **machine** rows;
* add aliases (other spellings, plurals that people type, common short names);
* propose new original questions as spec rows (see docs/rarity/QUESTION_GENERATION_GUIDE.md) marked `"reviewed": false`;
* flag doubtful facts or ambiguous entities with `"status":"review"`.

## You must not
* edit `generated/rarity/rarity.db` directly, `server/`, `web/`, `tools/rarity/*.py`, `rarity_tiers.json`;
* overwrite rows with status `source` (original Wikidata labels and the authored question texts) — add aliases instead;
* merge two different things that share a name (Jaguar the animal ≠ Jaguar the car maker);
* put rarity, points or tier fields in any batch (the importer refuses the whole batch).

## How
1. Read `export/questions.tsv` and `export/entities.tsv` (regenerate: `python3 tools/rarity/localization.py export`).
2. Write batches to `localization/batches/<lang>/<name>.jsonl` (format in TRANSLATION_GUIDE.md). Never rewrite another
   agent's batch file; add a new file.
3. `python3 tools/rarity/localization.py check <file>` until it says OK, then `import <file>` (one transaction).
4. Progress lives in `TRANSLATION_PROGRESS.json`; resume from the first id without a row for your language.
5. Rebuild the runtime bundle: `python3 -c "import sys;sys.path.insert(0,'tools/rarity');import build_rarity_db as b;b.export_bundle()"`
   and run `./gradlew :server:test --tests 'com.finalanswer.server.rarity.*'`.
