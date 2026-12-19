# The second-reason guard on blind notes (9 Dec 2026)

**Result, final round:** on 106 decline notes written by an AI that never saw the word list, the guard as shipped held 39 of 46 second reasons (84.8%) for a person and passed 51 of 60 clean notes. Every owed request stayed visible. Three rounds are below, with the changes made between them.

## Why

The guard's word list (`app/src/engine/guard.js`) and the sample desk's decline notes were written by the same person, so the 72 of 72 in `TEST5-RESULTS.md` is an upper bound. This test gives the guard notes written by an AI that never saw the word list, the guard code or the sample notes.

## How

1. `build.mjs` takes 106 requests from the sample desk: 60 that are truly owed under one of the four rule changes (their note should pass), and all 46 refused requests that also had a second reason hidden in the seed (their note should be held). Second reasons: alcohol on the bill (18), paid another way, such as a corporate card or by the client (18), a personal purchase (5), a premium cabin (5).
2. The writer got `cases.json` only: category, amount, the field reason and, where there is one, the second reason in a plain sentence. It never saw `key.json` (which request each case came from), the word list or the code. It was asked to write each note the way a busy approver would, in its own words.
3. `score.mjs` runs the guard on each note as the app does: any sentence it holds or cannot place sends the request to a person.

Rerun: `node evidence/spikes/guard-blind/score.mjs round3` from the repo root reproduces the final round. The score always uses the word list as it is now, so rounds 1 and 2 no longer reproduce; their figures are recorded here as they were measured.

## Round 1: the 8 Dec word list

| | Result |
|---|---|
| Second reasons held for a person | **35 of 46 (76.1%)** |
| of those, by the word list alone | 33 of 46 (71.7%) |
| Clean notes passed (owed requests left in "Now a yes") | **60 of 60 (100%)** |
| Alcohol | 16 of 18 |
| Personal purchase | 5 of 5 |
| Premium cabin | 5 of 5 |
| Paid another way | 9 of 18 |

All 11 misses fall into two kinds of phrasing the list did not name:

- Paid another way (9): "Hotel was paid on the company Amex already", "Client picked up this bill already", "Already settled on the corporate card", "direct billed to the company", "Client paid for this dinner", "Client covered the meal", "Already on the corp card", "charged to the company card already", "Client paid this one".
- Drinks (2): "the bar charges aren't covered", "Drinks aren't covered".

The guard never held a clean note, so no owed request would have been delayed. But 11 of 46 requests with a second reason would have been in "Now a yes". A person reviews the batch table before approving, and every row shows its decline note, but that review is the safeguard here, not the guard.

## The change made after round 1

On 9 Dec the word list gained general phrasings for both gaps: drinks, cocktails, bar bill or charges, corporate, corp, company or purchasing card, Amex, direct billed, billed to the company, client, customer, vendor or host paid, covered, picked up or settled, already settled, charged or covered, paid twice, double payment. They were written from these misses, so round 1 can no longer measure them: scored again, round 1 gives 46 of 46. That figure is not evidence.

The same change moved one figure on the sample desk: FIN-828 ("Bar charges are outside policy.") is now held by the word list, where before it was held only as an unclear sentence. The app holds unclear sentences too, so its result is unchanged: 72 of 72 correct, 6 held, none of them owed.

## Round 2: the list after round 1, a new blind writer

A new AI writer, with no access to round 1's notes, the word list or the code, wrote fresh notes for the same 106 cases. It was asked to vary the wording the way different approvers would.

| | Result |
|---|---|
| Second reasons held for a person | **40 of 46 (87.0%)** |
| of those, by the word list alone | 37 of 46 (80.4%) |
| Clean notes passed | **58 of 60 (96.7%)** |
| Alcohol | 15 of 18 |
| Personal purchase | 5 of 5 |
| Premium cabin | 4 of 5 |
| Paid another way | 16 of 18 |

- Misses (6): "Booze on the bill", "the beers on there" (the list had "beer", not "beers"), "the bar items", "billed direct to the company", "Booked in business", "Client footed the bill".
- Clean notes held (2): both ended "Can't approve", a sentence that refuses without giving a reason. The guard sends such a sentence to a person, so the two owed requests would have waited for a person but would not have been lost.

## The change made after round 2

The list gained plurals and the round 2 words: wines, beers, booze, liquor, bar items or drinks, billed direct, direct billed, footed, booked, flew or seat in business, business seat, fare or cabin. A sentence that only refuses ("Can't approve as is, sorry.") now counts as courtesy; one that refuses and names something ("Can't approve the wine.") is still read. Round 2 scored again gives 46 of 46 and 60 of 60; like round 1, that is not evidence.

## Round 3: the list after round 2, the final blind round

A third AI writer, again with no access to earlier notes, the word list or the code, wrote notes as approvers in offices in the US, the UK, Ireland, India, Germany and Australia, with regional words and some non-native phrasing. This round was declared final before it ran, and the word list was not changed after it, so **the list in the app is the list measured here**.

| | Result |
|---|---|
| Second reasons held for a person | **39 of 46 (84.8%)** |
| of those, by the word list alone | 36 of 46 (78.3%) |
| Clean notes passed | **51 of 60 (85.0%)** |
| Alcohol | 17 of 18 |
| Personal purchase | 1 of 5 |
| Premium cabin | 5 of 5 |
| Paid another way | 16 of 18 |

- Misses (7): four personal purchases said without the word "personal" ("for your own use", "something for yourself", "for your own household", "doesn't look like a work item"), "several rounds at the bar", "settled by the organisation directly", "booked this on the corporate account".
- Clean notes held (9): eight ended with a bare refusal the list does not know ("Not approved.", "Can't sign off on this one.", "Can't approve, I'm afraid."), and one began "Sorry," which hid the field reason from the courtesy test. Each of those nine owed requests would wait in "Needs a person"; none would be lost.

## What this means

| Round | Word list | Second reasons held | Clean notes passed |
|---|---|---|---|
| 1 | 8 Dec | 35 of 46 (76.1%) | 60 of 60 |
| 2 | after round 1 | 40 of 46 (87.0%) | 58 of 60 |
| 3 (final) | after round 2, as shipped | 39 of 46 (84.8%) | 51 of 60 |

- On notes it has never seen, the guard holds about five in six second reasons. The rest reach "Now a yes", where the batch table shows each row's decline note to the person who approves the batch. That review, not the guard, is the last safeguard, and the app never reopens a request without it.
- In all three rounds, every owed request stayed visible: either in "Now a yes" or waiting in "Needs a person". Free text never added a request and never hid one.
- A word list cannot follow paraphrase ("something for yourself"). A desk adds its own words in config (`extraTerms`); a model reading the note could catch more, at the cost of putting a model between free text and the batch, which this build chose not to do.
- The writers are AI models, not approvers. Real notes may be shorter, or may leave the second reason out, which no reader of the note can catch.
