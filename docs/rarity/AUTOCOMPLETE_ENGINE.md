# Smart autocomplete engine

Code: `server/src/main/java/com/finalanswer/server/rarity/SmartAutocomplete.java`, endpoint `GET /suggest?q=&lang=ru|en`,
phone UI in `web/rare-minds.js` (`suggest` block). Version string `ac-1` (returned as `v`).

## Choice of structures (why not Lucene/FST/FTS5)
The dictionary is ~100k names / 72k distinct words. Everything fits in a few tens of MB of heap, so an in memory
index beats a database round trip and needs no dependency:
* sorted array of normalised names → phrase prefix by binary search (`new yor` → New York);
* sorted distinct words → word prefixes in order (`власт кол` → Властелин колец);
* symmetric delete (SymSpell idea): one deletion per dictionary word stored, up to two deletions of the query →
  candidates verified by restricted Damerau–Levenshtein; plus a same first letter scan for two substitutions;
* phonetic Latin form of every word → other alphabet (`krokodil` → крокодил);
* keyboard layout swap from the raw text (`,.;['` are Russian letters) when nothing direct matched.
Lucene or FSTs would be the next step only past several million names.

## Ranking
`EXACT 1000 > PREFIX 700 > WORDS 560 > TRANSLIT 470 > TYPO 430−90·edits > LAYOUT (match−150)`, then
`+220·popularity (log QRank, normalised) +80 main label +35 requested alphabet −0.6·extra length`.
An exact match therefore always wins; aliases rank below main names.

## Safety
* No question parameter: it cannot leak answers, rarity, points or validity. Test `autocompleteDoesNotLeakAQuestionsAnswers`:
  for the commonest two letter starts no single question supplies more than 15 % of suggestions.
* 3 letter and shorter words never get typo suggestions; 4–7 letters one edit, 8+ two.
* Rate limit 40 burst / 15 per second per IP; query capped at 40 characters.
* The client debounces 60 ms, aborts the previous request, drops stale responses, never replaces text by itself.

## Measured (MacBook, JUnit, 18,671 entities)
p50 0.03 ms, p95 0.37–0.44 ms per query (target 30 ms). Quality: see KRILLION_AUTOCOMPLETE_ANALYSIS.md.
