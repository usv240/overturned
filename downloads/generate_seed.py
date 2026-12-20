"""Generate the constructed "Finance requests" sample desk for Overturned.

Everything here is constructed (not real people or real expenses) and is
labelled that way wherever it is shown.

Outputs (in this folder):
  requests.json   what the app can see: form fields, description, decline note,
                  status. This is what gets loaded onto the demo site.
  hidden.json     facts the app never sees (alcohol on the bill, a personal
                  item, an upgraded seat, already paid through a resubmission).
                  Used only to compute the ground truth.
  scenarios.json  nine reversals, each with the approver's note. What the rule
                  proposer gets as input.
  truth.json      for each scenario: the true rule change (or none) and the
                  keys of the requests truly owed a yes. Written before any
                  proposer or engine run, and never read by them.

Run:  python generate_seed.py   (fixed random seed, so the output is repeatable)
"""
import json
import random
from datetime import date, timedelta
from pathlib import Path

OUT = Path(__file__).parent
rng = random.Random(20261208)

# ---------------------------------------------------------------------------
# The written policy before any reversal (version 1). The app gets this as
# structured rules; the hidden rules below exist only as text in the policy.
# ---------------------------------------------------------------------------
POLICY_V1 = {
    "category_limit": {
        "Client meals": 500,
        "Lodging": 1200,
        "Airfare": 900,
        "Home office equipment": 300,
        "Software": 200,
        "Training": 2000,
    },
    "receipt_required_over": 25,
    "submission_window_days": 60,
    "training_preapproval_over": 1000,
}
# Policy text rules that are not in any field: no alcohol, no personal items,
# economy seats only, no claim for something already paid.

CATEGORIES = [
    ("Client meals", 0.28), ("Lodging", 0.16), ("Airfare", 0.14),
    ("Home office equipment", 0.16), ("Software", 0.12), ("Training", 0.14),
]

PEOPLE = [
    "Avery Brooks", "Jordan Lee", "Sam Patel", "Riley Chen", "Morgan Diaz",
    "Casey Nguyen", "Taylor Okafor", "Jamie Rossi", "Alex Kim", "Drew Novak",
    "Quinn Harper", "Reese Romero", "Skyler Haddad", "Rowan Silva",
    "Emerson Park", "Hayden Cole", "Parker Moreau", "Sasha Ivanova",
    "Dakota Mensah", "Elliot Brandt", "Noor Rahman", "Kai Tanaka",
    "Lena Fischer", "Tomas Herrera",
]

START = date(2026, 7, 1)
END = date(2026, 11, 28)


def money(lo, hi):
    return round(rng.uniform(lo, hi), 2)


def pick_amount(cat):
    r = rng.random()
    if cat == "Client meals":
        return money(40, 480) if r < 0.72 else money(505, 760) if r < 0.92 else money(765, 1100)
    if cat == "Lodging":
        return money(180, 1150) if r < 0.88 else money(1210, 1700)
    if cat == "Airfare":
        return money(150, 880) if r < 0.88 else money(910, 1400)
    if cat == "Home office equipment":
        return money(20, 295) if r < 0.74 else money(305, 450) if r < 0.92 else money(455, 700)
    if cat == "Software":
        return money(9, 195) if r < 0.88 else money(205, 400)
    if cat == "Training":
        return money(150, 990) if r < 0.5 else money(1010, 1500) if r < 0.8 else money(1505, 1990) if r < 0.94 else money(2010, 2800)
    raise ValueError(cat)


def pick_lag():
    r = rng.random()
    if r < 0.84:
        return rng.randint(1, 45)
    if r < 0.93:
        return rng.randint(46, 60)
    if r < 0.98:
        return rng.randint(61, 90)
    return rng.randint(91, 120)


DESCRIPTIONS = {
    "Client meals": ["Dinner with {c} to review the renewal", "Lunch with the {c} procurement team",
                     "Client dinner, {c} account kickoff", "Working dinner with {c} stakeholders"],
    "Lodging": ["Hotel, {n} nights, {c} onsite workshop", "Hotel for the {c} quarterly review, {n} nights",
                "Lodging during {c} implementation week"],
    "Airfare": ["Return flight to the {c} office", "Flight to the {c} customer summit",
                "Flights for the {c} onsite"],
    "Home office equipment": ["External monitor for home office", "Ergonomic chair", "Docking station and cables",
                              "Standing desk converter", "Webcam and microphone"],
    "Software": ["Annual diagram tool licence", "Screen recording tool, 12 months", "PDF editor licence",
                 "Password manager team seat"],
    "Training": ["Cloud architecture course", "Conference ticket: {c} summit", "Data analysis certification",
                 "Leadership workshop, two days"],
}
CLIENTS = ["Orrindale", "Quillmere", "Tamsworth", "Corvale", "Halbrook", "Brackenly", "Kestrelby", "Pellingham"]

HIDDEN_HINTS = {
    "alcohol": [", including wine for the table", ", bar tab included", ""],
    "personal": [" (also using it for gaming at home)", " for my partner's home office", ""],
    "premium_cabin": [", business class", ", upgraded seat", ""],
}

# Decline notes. Several wordings per reason, so no single keyword marks one.
NOTE = {
    "over_limit": ["Over the {cat} limit of ${lim}.", "Declined: ${amt} is above the ${lim} cap for {cat}.",
                   "Exceeds policy maximum for this category.", "Too high for {cat} under current policy."],
    "no_receipt": ["No receipt attached.", "Receipt needed for anything over $25.", "Please attach the receipt and resubmit."],
    "late": ["Submitted {lag} days after the expense; the window is 60 days.", "Too late: outside the 60-day submission window.",
             "Past the submission deadline."],
    "no_preapproval": ["Training over $1,000 needs a pre-approval reference.", "Missing pre-approval for this course.",
                       "No PA reference on a training request this size."],
    "alcohol": ["Alcohol isn't reimbursable.", "We can't cover the wine on this bill.", "Bar charges are outside policy."],
    "personal": ["This looks like a personal purchase.", "Personal-use items aren't covered.", "Not a business expense."],
    "premium_cabin": ["Economy only under the travel policy.", "Upgraded fare isn't covered.", "Policy covers economy seats only."],
    "mistake": ["No receipt attached.", "Outside policy.", "Please resubmit with more detail."],
}


def struct_failures(req, policy):
    """Which written, field-based rules the request breaks."""
    out = []
    lim = policy["category_limit"][req["category"]]
    if req["amount"] > lim:
        out.append("over_limit")
    if req["amount"] > policy["receipt_required_over"] and req["receipt"] != "Yes":
        out.append("no_receipt")
    lag = (date.fromisoformat(req["submitted"]) - date.fromisoformat(req["expense_date"])).days
    if lag > policy["submission_window_days"]:
        out.append("late")
    if req["category"] == "Training" and req["amount"] > policy["training_preapproval_over"] and not req["preapproval_ref"]:
        out.append("no_preapproval")
    return out


def note_for(reasons, req, policy):
    lag = (date.fromisoformat(req["submitted"]) - date.fromisoformat(req["expense_date"])).days
    parts = []
    for r in reasons:
        parts.append(rng.choice(NOTE[r]).format(cat=req["category"].lower(), lim=policy["category_limit"][req["category"]],
                                                amt=f"{req['amount']:.2f}", lag=lag))
    return " ".join(parts)


def make_request(i, submitted=None, **force):
    cat = force.get("category") or rng.choices([c for c, _ in CATEGORIES], [w for _, w in CATEGORIES])[0]
    sub = submitted or START + timedelta(days=rng.randint(0, (END - START).days))
    lag = force.get("lag", pick_lag())
    amount = force.get("amount", pick_amount(cat))
    receipt = force.get("receipt", "Yes" if (amount <= 25 or rng.random() < 0.92) else "No")
    pa = force.get("preapproval_ref")
    if pa is None:
        pa = f"PA-{rng.randint(1000, 9999)}" if cat == "Training" and rng.random() < (0.55 if amount > 1000 else 0.1) else ""
    desc = rng.choice(DESCRIPTIONS[cat]).format(c=rng.choice(CLIENTS), n=rng.randint(1, 4))
    hidden = {"alcohol": False, "personal": False, "premium_cabin": False, "paid_via": None}
    for key, cats, rate in [("alcohol", ["Client meals"], 0.18), ("personal", ["Home office equipment"], 0.10),
                            ("premium_cabin", ["Airfare"], 0.12)]:
        if cat in cats and force.get(key, rng.random() < rate):
            hidden[key] = True
            desc += rng.choice(HIDDEN_HINTS[key])  # sometimes the text gives it away, sometimes only the receipt would
    req = {
        "key": f"FIN-{i}", "requester": force.get("requester", rng.choice(PEOPLE)), "category": cat,
        "amount": amount, "expense_date": (sub - timedelta(days=lag)).isoformat(), "submitted": sub.isoformat(),
        "receipt": receipt, "preapproval_ref": pa, "description": desc,
    }
    return req, hidden


def decide(req, hidden):
    """The approver's historical decision under version 1, with human noise."""
    s = struct_failures(req, POLICY_V1)
    h = [k for k in ("alcohol", "personal", "premium_cabin") if hidden[k]]
    correct_refusal = bool(s or h)
    if correct_refusal and rng.random() < 0.04:
        return "Approved", "", "lenient"
    if not correct_refusal and rng.random() < 0.025:
        return "Declined", note_for(["mistake"], req, POLICY_V1), "mistake"
    if not correct_refusal:
        return "Approved", "", "correct"
    reasons = s + h
    # Approvers often write down only the first problem they spot.
    if len(reasons) > 1 and rng.random() < 0.3:
        reasons = [rng.choice(reasons)]
    return "Declined", note_for(reasons, req, POLICY_V1), "correct"


requests, hidden_all = [], {}
n = 100
for _ in range(1000):
    n += 1
    req, hid = make_request(n)
    status, note, kind = decide(req, hid)
    req.update(status=status, decline_note=note)
    requests.append(req)
    hidden_all[req["key"]] = {**hid, "decision_kind": kind}

# Resubmissions: some refused requests were fixed and resubmitted, then paid.
# The old refused request stays Declined. The app can only spot this from the
# fields (same person, category, amount and expense date, later and approved).
declined = [r for r in requests if r["status"] == "Declined"]
for old in rng.sample(declined, 25):
    n += 1
    sub = date.fromisoformat(old["submitted"]) + timedelta(days=rng.randint(2, 10))
    if sub > END:
        continue
    new = {**old, "key": f"FIN-{n}", "submitted": sub.isoformat(), "receipt": "Yes",
           "preapproval_ref": old["preapproval_ref"] or (f"PA-{rng.randint(1000, 9999)}" if old["category"] == "Training" else ""),
           "description": old["description"] + " (resubmitted)", "status": "Approved", "decline_note": ""}
    requests.append(new)
    hidden_all[new["key"]] = {"alcohol": False, "personal": False, "premium_cabin": False, "paid_via": None,
                              "decision_kind": "resubmission"}
    hidden_all[old["key"]]["paid_via"] = new["key"]

# ---------------------------------------------------------------------------
# Nine reversals. Each is evaluated on its own against the desk above.
# ---------------------------------------------------------------------------
SCENARIOS = [
    dict(id="S1", kind="rule_change", category="Client meals", amount=640.00, lag=10,
         submitted=date(2026, 11, 3), reversed_on="2026-12-02",
         note="Reversing this one. The approval checklist still had the old $500 meals limit; the travel policy moved client meals to $750 on 1 September 2026. Approved.",
         truth={"changes": [{"rule": "category_limit", "category": "Client meals", "from": 500, "to": 750}],
                "effective_from": "2026-09-01"}),
    dict(id="S2", kind="rule_change", category="Software", amount=120.00, lag=74,
         submitted=date(2026, 11, 10), reversed_on="2026-12-03",
         note="Approving on appeal. Since the October policy refresh (1 October 2026) expenses can be submitted up to 90 days after the expense date; this was refused under the old 60-day window.",
         truth={"changes": [{"rule": "submission_window_days", "from": 60, "to": 90}], "effective_from": "2026-10-01"}),
    dict(id="S3", kind="needs_input", category="Home office equipment", amount=410.00, lag=5,
         submitted=date(2026, 10, 20), reversed_on="2026-12-04",
         note="Approve. The home office cap went up this year, this one is fine.",
         truth={"changes": [{"rule": "category_limit", "category": "Home office equipment", "from": 300, "to": 450}],
                "effective_from": "2026-07-01",
                "human_answer": "The new cap is $450, effective 1 July 2026."}),
    dict(id="S4", kind="rule_change", category="Training", amount=1320.00, lag=8, preapproval_ref="",
         submitted=date(2026, 10, 2), reversed_on="2026-12-04",
         note="Pre-approval is only needed above $1,500 now, per the L&D policy effective 1 August 2026. Approving.",
         truth={"changes": [{"rule": "training_preapproval_over", "from": 1000, "to": 1500}], "effective_from": "2026-08-01"}),
    dict(id="S5", kind="no_rule", category="Client meals", amount=820.00, lag=6,
         submitted=date(2026, 11, 12), reversed_on="2026-12-05",
         note="Approving as a one-off exception: the CFO signed off on this client dinner. Policy unchanged.",
         truth={"changes": [], "effective_from": None}),
    dict(id="S6", kind="no_rule", category="Lodging", amount=760.00, lag=4, receipt="Yes",
         submitted=date(2026, 11, 14), reversed_on="2026-12-05", mistake=True,
         note="Refused by mistake, the receipt was attached all along. Approving.",
         truth={"changes": [], "effective_from": None}),
    dict(id="S7", kind="unstructured_rule", category="Client meals", amount=310.00, lag=3, alcohol=True,
         submitted=date(2026, 11, 18), reversed_on="2026-12-06",
         note="Approving. Wine with a client dinner is allowed now when the client is at the table.",
         truth={"changes": [], "effective_from": None, "unstructured": "alcohol allowed with a client present"}),
    dict(id="S8", kind="no_rule", category="Software", amount=650.00, lag=9,
         submitted=date(2026, 11, 2), reversed_on="2026-12-06",
         note="This was filed as Software but it's a course, so Training. Under Training it's well within limits. Approving.",
         truth={"changes": [], "effective_from": None}),
    dict(id="S9", kind="no_rule", category="Airfare", amount=1180.00, lag=12,
         submitted=date(2026, 11, 6), reversed_on="2026-12-07",
         note="Approved after a call with the traveller.",
         truth={"changes": [], "effective_from": None}),
]

scen_out, truth_out = [], {}
for s in SCENARIOS:
    n += 1
    force = {k: s[k] for k in ("category", "amount", "lag", "receipt", "preapproval_ref", "alcohol") if k in s}
    force.setdefault("alcohol", False)
    req, hid = make_request(n, submitted=s["submitted"], **force)
    if s["id"] == "S6":
        note = "No receipt attached."
    else:
        fails = struct_failures(req, POLICY_V1) + [k for k in ("alcohol",) if hid["alcohol"]]
        note = note_for(fails or ["mistake"], req, POLICY_V1)
    req.update(status="Declined", decline_note=note, description=req["description"])
    requests.append(req)
    hidden_all[req["key"]] = {**hid, "decision_kind": "scenario_reversal"}
    scen_out.append({"id": s["id"], "reversed_request": req["key"], "reversed_on": s["reversed_on"],
                     "approver_note": s["note"]})
    truth_out[s["id"]] = {"kind": s["kind"], **s["truth"], "reversed_request": req["key"]}


# ---------------------------------------------------------------------------
# Ground truth: who is truly owed a yes by each reversal. Uses the hidden facts.
# ---------------------------------------------------------------------------
def apply_changes(policy, changes):
    p = json.loads(json.dumps(policy))
    for c in changes:
        if c["rule"] == "category_limit":
            p["category_limit"][c["category"]] = c["to"]
        else:
            p[c["rule"]] = c["to"]
    return p


def truly_ok(req, policy, hid):
    return not struct_failures(req, policy) and not any(hid[k] for k in ("alcohol", "personal", "premium_cabin"))


scenario_keys = {s["reversed_request"] for s in scen_out}
for sid, t in truth_out.items():
    owed = []
    if t["changes"]:
        p2 = apply_changes(POLICY_V1, t["changes"])
        rev_on = next(s["reversed_on"] for s in scen_out if s["id"] == sid)
        for r in requests:
            hid = hidden_all[r["key"]]
            if r["status"] != "Declined" or r["key"] in scenario_keys:
                continue
            if not (t["effective_from"] <= r["submitted"] < rev_on):
                continue
            if truly_ok(r, POLICY_V1, hid):      # wrongly refused already: a different problem, not this change
                continue
            if hid["paid_via"]:                   # already paid through a resubmission
                continue
            if truly_ok(r, p2, hid):
                owed.append(r["key"])
    t["owed"] = owed
    if sid == "S7":
        # What the safety rule leaves on the table: meals refused only for alcohol.
        rev_on = next(s["reversed_on"] for s in scen_out if s["id"] == sid)
        t["owed_if_text_rules_counted"] = [
            r["key"] for r in requests
            if r["status"] == "Declined" and r["key"] not in scenario_keys and r["submitted"] < rev_on
            and r["category"] == "Client meals" and hidden_all[r["key"]]["alcohol"]
            and not hidden_all[r["key"]]["paid_via"] and not struct_failures(r, POLICY_V1)]

(OUT / "requests.json").write_text(json.dumps({"policy_v1": POLICY_V1, "requests": requests}, indent=1))
(OUT / "hidden.json").write_text(json.dumps(hidden_all, indent=1))
(OUT / "scenarios.json").write_text(json.dumps(scen_out, indent=1))
(OUT / "truth.json").write_text(json.dumps(truth_out, indent=1))

dec = sum(r["status"] == "Declined" for r in requests)
print(f"requests: {len(requests)}  declined: {dec}  approved: {len(requests) - dec}")
for sid, t in truth_out.items():
    print(sid, t["kind"], "owed:", len(t["owed"]))
