# Rule kinds

Overturned re-decides requests only on rules their own form fields can show.

| Rule id | Plain words | The field it reads | `to` means | Example change |
|---|---|---|---|---|
| `category_limit` | "client meals limit", "cap on lodging" | Amount, per category | new limit in dollars | `{"rule":"category_limit","category":"Client meals","to":750,"effectiveFrom":"2026-09-01"}` |
| `receipt_required_over` | "receipt threshold", "receipt needed over" | Amount and Receipt | new threshold in dollars | `{"rule":"receipt_required_over","to":75,"effectiveFrom":"2026-10-01"}` |
| `submission_window_days` | "submission window", "late claims" | Expense date and Submitted on | new window in days | `{"rule":"submission_window_days","to":90,"effectiveFrom":"2026-08-01"}` |
| `training_preapproval_over` | "training pre-approval threshold", "reference needed over" | Amount, category Training, and Pre-approval reference | new threshold in dollars | `{"rule":"training_preapproval_over","to":1500,"effectiveFrom":"2026-07-01"}` |

## Rules a desk sets itself

A desk can add up to five rules of its own in Setup: a number field at most or at least a limit, or the days between two date fields, optionally for one category. Each has an id.

| Example | Reads | `to` means | Example change |
|---|---|---|---|
| Device age, at least 36 months, Laptop refresh | a number field | the new limit, in the rule's unit | `{"rule":"device_age","to":30,"effectiveFrom":"2026-04-01"}` |
| Security training age, at most 365 days, Admin access | days between two date fields | the new limit in days | `{"rule":"security_training","to":730,"effectiveFrom":"2026-05-01"}` |

`{"rule":"field_rule","id":"device_age","to":30}` also works. A request whose field is empty is never put in Now a yes by these rules.

Notes:

- A category limit needs a category that exists on the desk. Ask the person which one if it is unclear.
- `effectiveFrom` matters: a rule that changed on 1 September does not cover a request submitted in July.
- A value equal to the current one is refused: nothing would change.
- A rule the fields cannot show, such as "managers may approve their own team's travel", is not a rule change Overturned can apply. Say so.
