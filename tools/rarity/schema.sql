-- Unified multilingual rarity database, schema version 1. One id space for every language.
-- Rarity belongs to (question, entity), never to a word. Documented in docs/rarity/DATABASE_SCHEMA.md.
PRAGMA journal_mode=WAL;
CREATE TABLE schema_version(version INTEGER NOT NULL);
INSERT INTO schema_version VALUES(1);

CREATE TABLE data_sources(id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL, license TEXT NOT NULL,
  license_url TEXT NOT NULL, scope TEXT NOT NULL, retrieved_at TEXT NOT NULL);
CREATE TABLE import_history(id INTEGER PRIMARY KEY, source_id TEXT NOT NULL REFERENCES data_sources(id),
  started_at TEXT NOT NULL, finished_at TEXT NOT NULL, questions INTEGER NOT NULL, entities INTEGER NOT NULL, note TEXT);

CREATE TABLE categories(id TEXT PRIMARY KEY);
CREATE TABLE rarity_tiers(code TEXT PRIMARY KEY, name_en TEXT NOT NULL, name_ru TEXT NOT NULL,
  points INTEGER NOT NULL CHECK(points>0), max_share REAL NOT NULL, sort INTEGER NOT NULL UNIQUE);

CREATE TABLE questions(id TEXT PRIMARY KEY, category_id TEXT NOT NULL REFERENCES categories(id),
  answer_lang TEXT,               -- NULL = any language; set for letter/spelling tasks
  version INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1,
  source_id TEXT NOT NULL REFERENCES data_sources(id), spec TEXT);
CREATE TABLE question_translations(question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  lang TEXT NOT NULL, text TEXT NOT NULL CHECK(length(text)>0),
  status TEXT NOT NULL CHECK(status IN('source','machine','human','review')), PRIMARY KEY(question_id,lang));

CREATE TABLE entities(id TEXT PRIMARY KEY, wikidata_id TEXT UNIQUE, source_id TEXT NOT NULL REFERENCES data_sources(id));
CREATE TABLE entity_translations(entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE, lang TEXT NOT NULL,
  label TEXT NOT NULL CHECK(length(label)>0), status TEXT NOT NULL CHECK(status IN('source','machine','human','review')),
  source_id TEXT REFERENCES data_sources(id), PRIMARY KEY(entity_id,lang));
CREATE TABLE entity_aliases(entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE, lang TEXT NOT NULL,
  alias TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN('alias','spelling','plural','translit','manual')),
  source_id TEXT REFERENCES data_sources(id), PRIMARY KEY(entity_id,lang,alias));
CREATE INDEX entity_aliases_alias ON entity_aliases(alias COLLATE NOCASE);
CREATE INDEX entity_translations_label ON entity_translations(label COLLATE NOCASE);

CREATE TABLE rarity_features(entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE, feature TEXT NOT NULL,
  value REAL NOT NULL, source_id TEXT NOT NULL REFERENCES data_sources(id), PRIMARY KEY(entity_id,feature));
CREATE TABLE rarity_snapshots(id INTEGER PRIMARY KEY, algorithm TEXT NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN('INITIAL','ADAPTIVE','HYBRID','MANUAL','LOCKED')), created_at TEXT NOT NULL, note TEXT);
CREATE TABLE question_answers(question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  entity_id TEXT NOT NULL REFERENCES entities(id), prior_share REAL NOT NULL CHECK(prior_share>0 AND prior_share<=1),
  tier TEXT NOT NULL REFERENCES rarity_tiers(code),
  rarity_source TEXT NOT NULL CHECK(rarity_source IN('prior','adaptive','manual','locked')),
  snapshot_id INTEGER NOT NULL REFERENCES rarity_snapshots(id), PRIMARY KEY(question_id,entity_id));
CREATE INDEX question_answers_entity ON question_answers(entity_id);

-- live statistics (the server writes its own copy at runtime; these tables receive periodic exports)
CREATE TABLE player_answer_events(event_id TEXT PRIMARY KEY, match_id TEXT NOT NULL, player_hash TEXT NOT NULL,
  question_id TEXT NOT NULL REFERENCES questions(id), question_version INTEGER NOT NULL, entity_id TEXT,
  outcome TEXT NOT NULL CHECK(outcome IN('correct','wrong','skipped')), lang TEXT NOT NULL,
  input_method TEXT NOT NULL CHECK(input_method IN('typed','suggestion')), rarity_snapshot INTEGER, autocomplete_version TEXT,
  test_match INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL, UNIQUE(match_id,player_hash,question_id));
CREATE TABLE question_statistics(question_id TEXT PRIMARY KEY REFERENCES questions(id), shown INTEGER NOT NULL DEFAULT 0,
  players INTEGER NOT NULL DEFAULT 0, correct INTEGER NOT NULL DEFAULT 0, wrong INTEGER NOT NULL DEFAULT 0, skipped INTEGER NOT NULL DEFAULT 0);
CREATE TABLE answer_statistics(question_id TEXT NOT NULL REFERENCES questions(id), entity_id TEXT NOT NULL REFERENCES entities(id),
  lang TEXT NOT NULL DEFAULT '*', count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(question_id,entity_id,lang));

CREATE TABLE translation_progress(lang TEXT PRIMARY KEY, questions_total INTEGER NOT NULL, questions_done INTEGER NOT NULL,
  entities_total INTEGER NOT NULL, entities_done INTEGER NOT NULL);
