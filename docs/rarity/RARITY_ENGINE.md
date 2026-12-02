# Rarity engine

## Initial (prior) rarity — PRELIMINARY HEURISTIC, not a trained model
`tools/rarity/build_rarity_db.py`, algorithm id `prior-heuristic-v1`, recorded per answer (`question_answers.rarity_source='prior'`, snapshot row).

`P0(e | q) = pop(e)^α / Σ pop^α` over the answers of question q, with `pop` = QRank (aggregated pageviews) + 1, or
`50·(sitelinks+1)` when QRank is missing (an unknown item is *not* made the rarest), `α = 1.7` (rarity_tiers.json).
α was chosen so that the commonest answers of familiar sets land at 5–20 % (cat 8.9 % for "Name a mammal",
football 20 % for sports, Saint Petersburg/Moscow ≈ 6 % for Russian cities). This is calibrated by eye, because no
licensed labelled data of "what people answer" exists yet. Missing features (typicality, semantic distance, per
language popularity, Linguabase familiarity) are documented gaps, not silently faked.

Known weaknesses: pageviews over reward topical items (capybara, Neanderthal); Wikidata class noise (birds under
reptiles by cladistics — excluded explicitly; kimchi as a vegetable — that question is held back from play).

## Tiers (configurable: tools/rarity/rarity_tiers.json)
Common ≥5 % (10) · Uncommon ≥2 % (20) · Rare ≥0.8 % (40) · Epic ≥0.3 % (60) · Legendary ≥0.1 % (85) · Mythic (100).
Not equalised per question: a 1,500 answer question is mostly Mythic, because most of those answers really are.
RARE MINDS keeps its own 4 tiers and SOULS economy unchanged; this table is for the new mini mode.

## Adaptive rarity (`AdaptiveRarity.java`)
Posterior mean of a Dirichlet prior with concentration N0·P0: `P = (N0·P0 + C)/(N0 + N)` — the formula from the brief,
mathematically a proper distribution when N = number of valid answers (why not shows: see class Javadoc).
Modes INITIAL / HYBRID (default, N0 = 300) / ADAPTIVE (Jeffreys `(C+½)/(N+½K)` after minObservations) / MANUAL / LOCKED.
Guards: event id dedupe, one answer per match+player+question, one count per player+question per day, test matches
and bots dropped, no change below 40 observations, ≤×2 change per cycle, every recompute an immutable versioned
snapshot, rollback, learning switch. Per language counts are kept for diagnostics only; one global price.

## Matches never reprice
RARE MINDS now prices a whole match from `RarityStats.Frozen`, a copy taken when the match starts; answers recorded
during the match affect the next match only. The adaptive engine works the same way through snapshots.

## Still to do
Persist adaptive events/snapshots (SQLite tables exist in schema.sql; the server side store is next), wire the new
mini mode to `AdaptiveRarity` + `SafeAnswerValidator`, Linguabase familiarity for English word questions, per
language pageviews calibration, retrain α (or a logistic model) once real answer data exists.
