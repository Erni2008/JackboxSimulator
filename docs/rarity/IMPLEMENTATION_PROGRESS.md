# Rarity engine & smart autocomplete — implementation progress

Updated 2026-12-02. Resume from "Next".

| # | Stage | State |
|---|---|---|
| 1 | Project analysis | done: RARE MINDS (curated 32 questions, aliases, prior+stats rarity, SOULS) is the base; no autocomplete existed |
| 2 | Licences | done: Wikidata CC0, QRank CC0 imported; Linguabase CC0 (EN only) not yet; Pageviews covered by QRank — DATA_SOURCES.md |
| 3 | Krillion UX study | partial: daily already played, Unlimited/Archive paywalled; FAQ only — KRILLION_AUTOCOMPLETE_ANALYSIS.md |
| 4 | Unified DB | done: SQLite schema v1, 16 tables, FKs, indexes, provenance — DATABASE_SCHEMA.md |
| 5 | Import | done: 18,528 entities, 75,594 aliases, 9,867 question–answer links, QRank for all entities |
| 6 | Autocomplete engine | done: prefix, words, typo (SymSpell + Damerau), translit, layout, popularity ranking; p95 < 0.5 ms |
| 7 | UI integration | done in RARE MINDS phone (overlay list, arrows, Enter, Tab, Esc, touch, abort stale) — not yet browser tested on a phone |
| 8 | Validation | done: reuse of curated validator + SafeAnswerValidator (false accepts 0.27 % → 0.016 %) |
| 9 | Question generation | partial: 225 generated, 184 reviewed and playable (round 2: 35 directors, 25 countries' cities, rivers, taxa by family, leagues, publishers, objects); target 500 not reached |
| 10 | Initial rarity | done as a preliminary heuristic (QRank^1.7), clearly labelled |
| 11 | Adaptive rarity | done: engine, persistence (events.jsonl replayed at start, snapshot.json), recompute after each WORLD match |
| 12 | Multilingual | en/ru for every question and entity; same ids; one price for all languages |
| 13 | Codex files | done: localization/ (AGENTS, guide, exports, checked importer, progress, stats) |
| 14 | Tests | 30+ new tests green (autocomplete, benchmark, validation, leak, false accepts, adaptive, latency) |

| 15 | Mini mode RARE MINDS: WORLD | done: lobby entry, `START_RARE_MINDS {edition:WORLD}`, 8 questions from 8 categories, SafeAnswerValidator, prices from the adaptive snapshot fixed at match start, collisions (in match uniqueness) separate from global rarity, test matches never teach, player ids hashed with a server secret |

## Design of WORLD
It reuses the RARE MINDS host screen, phone UI, rules (collisions, ghosts, jackpot) and SOULS economy, so it is playable
now and the balance of the wallet stays unchanged. Global rarity = adaptive share; uniqueness = collision inside the
match (RareRules), two separate things. The 6 tier engine scale (10…100) maps onto the souls the RARE MINDS screen
shows (tier by share: ≥6 % Common 100, ≥2.5 % Rare 300, ≥0.8 % Epic 600, else Legendary 1000). A dedicated 6 tier
host visual is optional later work. Known limit: member ids are per room, so the "once per player per day" guard
only holds inside a room session until accounts exist.

Live check with the real host window (has sound): `python3 tools/dev/rare_minds_test.py --world --url http://localhost:18331`

## Next
1. More specs toward 500 questions; review the 10 held back.
2. Phone browser test of the autocomplete overlay (Poco X3 Pro, iPhone 15 Pro Max).
3. Linguabase familiarity for English word tasks; per language calibration.
4. Krillion: one person plays a fresh daily and fills the "Not observed" list.
