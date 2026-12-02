# Question generation

Specs: `tools/rarity/question_specs.json`. Each question selects a set of Wikidata items that are **all** valid answers,
via a template (`taxon`, `subclass`, `instance`, `countryIn`, `cityIn`, `filmBy`, `gamePublisher`, `riverIn`,
`occupation`, `writerOf`, `seriesFrom`) or a raw `q` SPARQL fragment, with:
* `minSitelinks` — floor so answers are nameable; `maxAnswers` — cap by QRank (default 1,500);
* `include` / `exclude` — explicit fixes (dog and cat have no taxon parent; birds are excluded from reptiles);
* `reviewed` — only reviewed questions are playable; `dictionaryOnly` — breadth for autocomplete, never played.

Rules: at least 12 answers (enforced), no single answer questions, no subjective sets, no rewordings of the same set.
Letter / rhyme / spelling questions must set `answer_lang`.

Current state (honest): 225 generated questions, 184 reviewed + playable; held back: occupations (Wikidata P106 lists
side occupations, e.g. Freddie Mercury as a painter) and object classes with wrong or offensive members; 31 specs
dropped automatically for < 12 answers. Templates by name (`filmByName`, `cityInName`, `gameByName`, `taxonName`, …)
resolve labels at query time, so new rows need no Wikidata ids. Target of 500 is
**not reached**; the pipeline scales by adding spec rows (each new template row is one query, a few seconds).
Next categories to add: plants, space, transport, everyday objects, professions by field, sport clubs per league,
more film directors and series by country, language tasks (letters) from the Hunspell lemma list.
