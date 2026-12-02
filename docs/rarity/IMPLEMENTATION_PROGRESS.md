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
| 9 | Question generation | partial: 55 generated, 44 playable (target 500 not reached) |
| 10 | Initial rarity | done as a preliminary heuristic (QRank^1.7), clearly labelled |
| 11 | Adaptive rarity | engine + tests done; persistence and wiring into a mode: next |
| 12 | Multilingual | en/ru for every question and entity; same ids; one price for all languages |
| 13 | Codex files | done: localization/ (AGENTS, guide, exports, checked importer, progress, stats) |
| 14 | Tests | 30+ new tests green (autocomplete, benchmark, validation, leak, false accepts, adaptive, latency) |

## Next
1. New mini mode on the server: draw from `GeneratedBank.playableQuestions()`, validate with `SafeAnswerValidator`,
   price from an `AdaptiveRarity` snapshot fixed per match, uniqueness inside the match separate from global rarity,
   configurable scoring; persist events (player_answer_events) and snapshots.
2. More specs toward 500 questions; review the 10 held back.
3. Phone browser test of the autocomplete overlay (Poco X3 Pro, iPhone 15 Pro Max).
4. Linguabase familiarity for English word tasks; per language calibration.
5. Krillion: one person plays a fresh daily and fills the "Not observed" list.
