# Krillion autocomplete: what could and could not be observed

## What was done (2026-12-02, Claude in Chrome, the public site only)
* `krillion.io` (daily dive): today's dive was **already completed** in this browser profile, so the answer field was not
  shown and could not be typed into. Replaying is not offered.
* `/unlimited/classic` and `/archive`: both show a **$5 paywall** ("THE OCEAN CONTINUES · UNLOCK UNLIMITED"). Not bought, not bypassed.
* `/faq`: read. It is the only first hand information gathered.

## Facts from the FAQ (paraphrased)
* Answer sets are aggregated from dictionaries, wiki pages and encyclopedias per question.
* Rarity is sometimes computed mechanically against a word familiarity dataset, sometimes curated; the top
  "Krillion" answer is not chosen on rarity alone.
* The author calls the autocorrect **"generous"**: questions have thousands of answers with aliases, so a typo can land
  on an alias of a different answer (their example: "sea donkey" alias one letter from "sea monkey"). They try to
  prevent such matches but they happen.
* Tiers seen on the home page: Plankton, Schooler, Rare, Deep cut, One in a Krillion (+ "Too clever").

## Not observed (do not treat as known)
First letter behaviour, minimum characters, update speed, keyboard navigation, Enter/Tab behaviour, multi word input,
question dependence of the suggestion list, mobile behaviour. These need a fresh daily dive played by a person
(the next daily in a browser where it is not yet played); results should be added here by hand.

## Design consequences for Final Answer
| Topic | Krillion (per FAQ) | Final Answer |
|---|---|---|
| Fuzzy acceptance | generous, accepts alias neighbours | **safe**: a typo correction is refused when the typed text is itself the exact name of another known thing (`SafeAnswerValidator`); measured 0.016 % false accepts on 12,845 foreign names vs 0.27 % with plain edit distance |
| Suggestions | unknown | general dictionary (18.5k entities, 100k names), never question aware, shows nothing about validity/rarity |
| Replacement | unknown | never automatic: tap / arrow+Enter / Tab chooses; next Enter submits |

## Comparison with the previous Final Answer input
Before: RARE MINDS had **no suggestions**; THINK OR DIE expands a known answer's prefix on the first Enter.
Now (benchmark `AutocompleteBenchmarkTest`, 460 generated queries from real answers):

| query kind | new P@1 | new R@5 | prefix only P@1 / R@5 |
|---|---|---|---|
| unfinished word | 0.716 | 1.000 | 0.716 / 1.000 |
| one substitution | 0.961 | 1.000 | 0.039 / 0.039 |
| swapped letters | 0.951 | 1.000 | 0.039 / 0.039 |
| missing letter | 0.902 | 0.990 | 0.000 / 0.000 |
| wrong keyboard layout | 1.000 | 1.000 | 0.058 / 0.058 |

## Open source Krillion style games (read 2026-12-02)
| Repository | Licence | What the code does |
|---|---|---|
| github.com/VulcanEon/openkrillion.com-service | **MIT** (code; its optional snapshots of original puzzles are excluded and not used) | `public/rules.mjs`: `normalize` (NFKD, accents stripped, `&`→and, alphanumerics only), `distance` (plain Levenshtein with a limit), `matchAnswer` (exact alias match; else allowance 0/1/2 by length <4/<8, accepted only when the closest answer is strictly closer than the next). `src/worker.mjs` `/api/answer`: checked on the server; a near miss returns `correction` and the client shows "“x” → corrects to “y” · submit again to confirm"; a miss returns "no echo. try again" (keep trying until time is up). No suggestions while typing. |
| github.com/rufus-gh/krillion-endless | **no licence file** (all rights reserved by default: read only, nothing copied) | `game.js`: `normalize` (articles and plural s dropped), `editDistance` (Damerau), `typoAllowance` 0/1/2/3, `suggest` (typos, a single word of a multi word title, the start of a long name), `judge` + `offerSuggestion` ("Did you mean …? press enter"). Matching runs **in the browser against the question's answer file**, so the suggestion itself reveals right answers (the README says it is for friendly games). |

### Mechanics taken (re implemented, no code copied)
* Enter never sends a name that the dictionary reads differently: it first shows the full name ("USA" → "United States
  of America", "united sta" → the same, a typo → its correction); the second Enter sends it (both clones' confirm step).
* In WORLD a miss is not locked: "not on the list, try again" until the clock runs out (both clones), capped at 8 misses.
* Single words inside multi word names are searchable (krillion-endless idea), now through token alignment.

### What we do differently (safety)
* The confirmation and the suggestions come from the **general dictionary** on the server, never from the question's
  answers, so they do not reveal what is right; validity and rarity are only known after sending.
* Letter and word tasks (exact spelling) show no suggestions and no confirmation.
