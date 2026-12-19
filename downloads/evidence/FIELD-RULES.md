# Rules a desk sets itself: the IT request desk

17 Dec 2026. Do Overturned's engine and its decline-note guard work on a desk they were not built for, with rules the four built-in kinds cannot express?

## What was added

A policy can carry up to five rules of the desk's own (`policy.field_rules`, `app/src/engine/policy.js`). Each is a written threshold on one field:

- a number field at most or at least a limit (device age at least 36 months, hotel nights at most 3), or
- the days between two date fields at most or at least a limit (security training within 365 days of the request),
- optionally for one category only.

A rule of the desk's own goes through the same path as the built-in rules: the proposer check, the Rovo and MCP tools (`{"rule":"device_age","to":30}`), the rule card, the batch build, Setup on your own desk, and both sandboxes. A request whose field is empty fails the rule in a way no change can clear, so it never moves into Now a yes. The proposer prompt measured on the sample desk is unchanged; a desk with rules of its own gets a short addendum (`FIELD_RULE_ADDENDUM` in `engine/proposal.js`).

Setup also gained a field for the desk's own words for other reasons (`config.guard.extraOtherReasonTerms`). The batch build already read it, but before today it could not be set from the app.

## The desk

`seed/it-desk/generate.mjs` builds a constructed IT request desk: 370 requests, 198 refused, four categories. Two rules no expense rule can express:

| Rule | Reads | Limit | Category |
|---|---|---|---|
| Device age | `device_age_months` | at least 36 months | Laptop refresh |
| Security training age | days from `security_training` to `submitted` | at most 365 days | Admin access |

Two rule changes are re-decided, each with a reversed request picked by the generator:

| Change | From | Reversed |
|---|---|---|
| C1: device age minimum 36 to 30 months | 1 Apr 2026 | ITR-462, 1 Dec 2026 |
| C2: training window 365 to 730 days | 1 May 2026 | ITR-463, 1 Dec 2026 |

**Truth is the generator's, not the engine's.** Each refused request gets its causes when it is generated: the rule it broke, its value, and in 42 cases a second reason no field shows (leaving the company, a lease ending, a contractor, the line manager must ask, a duplicate, a device under investigation, an open security exception, a role that does not need access). A request is truly owed under a change when it was refused only for that rule, meets the new limit, was submitted on or after the change applied and before the reversal. 13 requests are truly owed under C1 and 27 under C2: 40 in all. 13 refusals have the rule's field empty.

**Decline notes were written blind.** For each of the 160 Laptop refresh and Admin access refusals, a fresh AI writer saw only the request and its reasons in plain words (`seed/it-desk/cases.json`), never the guard, the engine or the word lists, and wrote the comment an IT approver would post. Two rounds, two writers who did not see each other's notes. Monitor and Software licence refusals carry one template line; no change in this test touches them.

## What was measured

The engine as the app runs it: second-reason guard on, unclear sentences held for a person. Each round twice: with the built-in word list only, and with 14 desk words an admin would list for this desk (`seed/it-desk/score.mjs`, list v1), chosen from the kinds of second reason before any note was read.

| | Put in Now a yes | Truly owed | Precision | Recall | Second-reason rows held |
|---|---|---|---|---|---|
| Round 1, built-in words | 49 | 38 | 77.6% | 95.0% | 1 of 12 |
| Round 1, desk words | 41 | 38 | 92.7% | 95.0% | 9 of 12 |
| Round 2, built-in words | 43 | 36 | 83.7% | 90.0% | 5 of 12 |
| Round 2, desk words | 36 | 36 | 100% | 90.0% | 12 of 12 |

"Second-reason rows" are refusals with a hidden second reason whose fields alone would put them in Now a yes: 12 per round (3 under C1, 9 under C2). Recall below 100% is truly owed requests held for a person because a sentence in their note read as an unclear refusal (2 in round 1, 4 in round 2); a person releases them in the batch.

Every request put in Now a yes, in every run, failed only the changed rule and passes the new one (`engine/test/fieldRules.test.js`). No approved request is ever touched.

## What it shows, and what it does not

- **The rule engine generalises.** Field reasons were right on every request in both rounds: no request was put in Now a yes that its fields did not support.
- **The guard does not, on its own.** Its built-in list knows expense reasons (alcohol, a corporate card, a premium cabin). On an IT desk it missed most second reasons: 11 of 49 in Now a yes had one in round 1, 7 of 43 in round 2. The misses were sentences that state the field reason and the other reason together, such as "No new equipment for leavers, and the laptop is 32 months old anyway".
- **The desk's own words close most of the gap.** With 14 words chosen before reading any note, 3 of 41 in round 1 and 0 of 36 in round 2. Round 1's three misses were "leavers" and "another open request"; list v2 adds "leaver" and "open request", and scores 38 of 38 on round 1 and 36 of 36 on round 2. v2 was written after reading round 1, so only round 2 tests it fairly, and round 2 needed none of its additions.
- **This is a constructed desk.** It shows the method runs on rules the desk writes itself, and that the guard needs the desk's vocabulary. It does not show how often either is right on a real IT desk. 12 second-reason rows per round is a small sample.
- **The proposer, on four notes.** Run P-2 on Forge LLM (17 Dec 2026) asked about four IT reversals with the field-rule addendum: the two recorded changes, a one-off that must change nothing, and a note with no value or date that must get a question. 4 of 4 decisions matched and 2 of 2 rules were exact in value and date; the question named the Device age rule. The four approver notes and their labels were written by the same AI that built the desk, before the run, and are in `app/src/seed/itProposer.json`. Four notes written knowing the answer is a check that the addendum works, not a measure of accuracy. Details in `PROPOSER-FORGE-LLM.md`.

## Files

- `app/src/seed/itDesk.json`: the desk as shipped, with round 2 notes; also on the site as `downloads/itDesk.json` and `downloads/it-desk.csv`.
- `seed/it-desk/generate.mjs`, `key.json` (truth), `cases.json` (what the writers saw), `round1/` and `round2/` (notes), `merge.mjs`, `score.mjs`.
- `evidence/spikes/field-rules/round1-v1.json`, `round1-v2.json`, `round2-v1.json`, `round2-v2.json`: every count, and each false yes with its note.

Reproduce, from the repo root: `node seed/it-desk/merge.mjs round2 && node seed/it-desk/score.mjs round2 v1`.
