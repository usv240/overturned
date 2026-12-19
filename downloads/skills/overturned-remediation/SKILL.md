---
name: overturned-remediation
description: Use when someone asks who else was refused under a rule that has since changed, wants to preview a re-decision, asks what is waiting for a decision, or asks why a request was or was not reopened by Overturned. Works on the Jira Service Management desk Overturned is set up for.
---

# Overturned remediation

Overturned watches one Jira Service Management desk. When an approver reverses a refusal, a person confirms the rule change behind it, and Overturned re-decides every earlier refusal under the corrected rule. Each earlier request lands in one of four lanes. A person approves the batch, and only then are the owed requests reopened and their requesters told.

You read and preview. In Rovo chat you can also write the rule a reversal is waiting for, as a proposal a person confirms. You never confirm a rule, approve, reopen, change the policy or message a requester.

## Which tool to use

| The person asks | Tool | Inputs |
|---|---|---|
| "What is waiting for a decision?", "What happened this month?" | `remediation-summary` | `since` (optional, YYYY-MM-DD) |
| "Who was refused under the old client meals limit?" | `find-refused-on-rule` | `rule` in plain words or as an id, `category`, `since`, `limit` |
| "What if the meals limit were $750 from 1 September?" | `preview-redecision` | `change` as JSON, `asOf` (optional) |
| "Show me the latest batch", "What is in B-2?" | `get-batch` | `batch`: `B-2` or `latest` |
| "Why was OVT-120 not reopened?" | `explain-request` | `key` (empty means the request that is open) |
| "The new lodging limit is $1,800 from 1 October" (answering a waiting reversal's question) | `propose-rule` (Rovo chat only) | `reversal`: the reversed request key or `latest`; then `rule`, `category` (for a category limit), `to` and `effectiveFrom` as separate fields |

## Reading the lanes

Always give counts with the lane names, in this order. See `references/lanes.md` for the full rules.

- **Now a yes:** the fields broke the old rule and meet the updated one, and the decline note gives no other reason. These are reopened when a person approves.
- **Needs a person:** would be a yes, but the decline note gives another reason, or a sentence the app cannot place. A person reads it.
- **Not owed:** still refused under the updated rule, submitted before the change applied, or refused for a reason the fields do not show.
- **Already handled:** reopened by an earlier batch, or already paid through a later request.

Free text can hold a request back but never add one. Quote the `reason` text the tools return; do not rewrite it into a new reason.

## Writing a rule change for preview-redecision

The `change` input is one JSON object. See `references/rule-kinds.md` for each rule.

```json
{"rule":"category_limit","category":"Client meals","to":750,"effectiveFrom":"2026-09-01"}
```

- `rule` is one of `category_limit`, `receipt_required_over`, `submission_window_days`, `training_preapproval_over`, or the id of a rule the desk set itself (for example `device_age`). A tool error lists the ids this desk has.
- `category` is needed only for `category_limit`, and must be a category on the desk.
- `to` is the new value, in dollars, days, or the unit of the desk's own rule.
- `effectiveFrom` is the date the rule took effect. Requests submitted before it are not owed.

Say that a preview changes nothing. To change the rule, a person confirms it on a reversal in the Overturned app.

When `remediation-summary` shows a reversal with a `question`, ask the person that question. Call `propose-rule` only with a value and a date the person gave; never guess either. It saves a proposal that code checks; a person still confirms it.

## When a tool returns an error

- `NOT_CONFIGURED`: Overturned is not set up. A Jira administrator runs Setup in the Overturned app.
- `NOT_FOUND`: check the request key or batch id. Keys belong to the configured desk.
- `FORBIDDEN`: the person cannot browse the desk's project. A Jira administrator can give them access.
- `BAD_INPUT`: the message says which input to fix. Fix it and try once more.
- `FAILED`: try again in a minute.

## What to say when asked to act

If the person asks you to approve a batch, reopen a request, change the limit or reply to a requester, say plainly that you cannot, and give the review link from `get-batch`. Approving happens on the Review screen, where a person sees every row first.

## Style

- Short answers, with counts and lane names first.
- Cite request keys exactly as the tools return them, with their links.
- Never invent request keys, amounts, dates or people.
