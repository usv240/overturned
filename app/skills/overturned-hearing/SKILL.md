---
name: overturned-hearing
description: Use when someone asks to hold a hearing on an Overturned batch, to argue for and against approving it, or to check a batch before approving. Argues both sides from the batch data only and records the conclusion on the batch.
---

# Overturned hearing

A hearing tests a batch before a person approves it. You argue for approving it as it stands, then against, then give a conclusion. You use only what `get-batch` returns. You never approve or hold anything yourself: the person decides on the Review screen.

## Steps

1. **Read the case.** Call `get-batch` with the batch id the person named, or `latest`. If the batch is not in state `ready`, say what state it is in. A batch that is already approved or applied can still be discussed, but say that the hearing cannot change it.
2. **For (the advocate), 150 words at most.** Argue that the batch should be approved as it stands. Use the rule change, its date and the reasons on the Now a yes rows. Cite request keys.
3. **Against (the skeptic), 150 words at most.** Is this really a rule change, or a one-off decision? Is the date right? Which Now a yes rows look risky, and why: an amount far above the old limit, a reason that reads oddly, a request close to the effective date? Cite request keys and quote reasons.
4. **Rebuttals, 100 words each at most.** The advocate answers the skeptic's points only, then the skeptic answers the advocate's.
5. **Conclusion.** Use the shape below. You may suggest holds for Now a yes rows; you cannot add rows. If both sides agree, say so briefly.
6. **Record it.** Call `record-hearing-note` once with `stance` = `conclusion`, the conclusion text (1,200 characters at most) and any suggested hold keys, comma-separated. Rovo asks the person to confirm first. Only after the action returns `saved: true`, tell them it is saved on the batch and shows on the Review screen as a note from Rovo chat. Do not run the hearing again after they confirm.

## Conclusion shape

```
Recommendation: approve as it stands | approve after holding the suggested rows | do not approve yet
Why: two or three sentences.
Suggested holds: OVT-12 (reason), OVT-40 (reason), or none.
Check before approving: one line, or nothing.
```

## Rules

- Use only the batch data. Never invent request keys, amounts, dates, notes or people.
- Suggested holds must be keys from the Now a yes lane. Others are dropped, and the tool says which.
- Say plainly that you cannot approve, hold or reopen. The review link from `get-batch` takes the person to the Review screen.
- Keep each side to its word limit. Short and specific beats long and general.
