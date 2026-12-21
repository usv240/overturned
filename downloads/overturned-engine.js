const CENTS = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const WHOLE = new Intl.NumberFormat("en-US");
const usd = (n) => `$${CENTS.format(Number(n))}`;
const usdRule = (n) => Number.isInteger(Number(n)) ? `$${WHOLE.format(Number(n))}` : usd(n);
const DAY_MS = 24 * 60 * 60 * 1e3;
const daysBetween = (fromIso, toIso) => Math.round((Date.parse(toIso) - Date.parse(fromIso)) / DAY_MS);
const isIsoDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dateWords$1 = (iso) => {
  if (!isIsoDate(iso)) return String(iso ?? "");
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
const RULE_KEYS = [
  "category_limit",
  "receipt_required_over",
  "submission_window_days",
  "training_preapproval_over",
  "field_rule"
];
const DEFAULT_LABELS = {
  receipt: "receipt",
  reference: "pre-approval reference",
  window: "window"
};
const labelsOf = (policy) => ({ ...DEFAULT_LABELS, ...policy.labels ?? {} });
const referenceCategory = (policy) => policy.preapproval_category ?? "Training";
const REFUSED_STATUSES = ["Declined", "Refused", "Rejected"];
const APPROVED_STATUSES = ["Approved"];
const isRefused = (r, refused = REFUSED_STATUSES) => refused.includes(r.status);
const isApproved = (r, approved = APPROVED_STATUSES) => approved.includes(r.status);
function missingFields(request) {
  const out = [];
  if (!request.category) out.push("category");
  if (!Number.isFinite(Number(request.amount)) || request.amount === "" || request.amount === null) out.push("amount");
  if (!isIsoDate(request.expense_date)) out.push("expense date");
  if (!isIsoDate(request.submitted)) out.push("submitted on");
  return out;
}
function failures(request, policy) {
  const missing = missingFields(request);
  if (missing.length) {
    return missing.map((f) => ({ rule: "fields", code: "missing_field", reason: `the ${f} field is empty` }));
  }
  const L = labelsOf(policy);
  const amount = Number(request.amount);
  const out = [];
  const limit = policy.category_limit?.[request.category];
  if (limit === void 0) {
    out.push({ rule: "category_limit", code: "no_limit", reason: `no limit is set for "${request.category}"` });
  } else if (amount > limit) {
    out.push({ rule: "category_limit", code: "over_limit", reason: `${usd(amount)} is over the ${usd(limit)} ${request.category.toLowerCase()} limit` });
  }
  if (amount > policy.receipt_required_over && request.receipt !== "Yes") {
    out.push({ rule: "receipt_required_over", code: "missing_receipt", reason: `no ${L.receipt} on an expense over ${usd(policy.receipt_required_over)}` });
  }
  const lag = daysBetween(request.expense_date, request.submitted);
  if (lag > policy.submission_window_days) {
    out.push({ rule: "submission_window_days", code: "late", reason: `submitted ${lag} days after the expense; the ${L.window} is ${policy.submission_window_days}` });
  }
  const refCat = referenceCategory(policy);
  if (request.category === refCat && amount > policy.training_preapproval_over && !request.preapproval_ref) {
    out.push({ rule: "training_preapproval_over", code: "missing_reference", reason: `${refCat.toLowerCase()} over ${usd(policy.training_preapproval_over)} without a ${L.reference}` });
  }
  for (const fr of policy.field_rules ?? []) {
    const f = fieldRuleFailure(request, fr);
    if (f) out.push(f);
  }
  return out;
}
const lower = (s) => s ? s[0].toLowerCase() + s.slice(1) : s;
function withUnit(n, unit) {
  if (unit === "dollars") return usdRule(n);
  const u = String(unit ?? "").trim();
  if (!u) return String(n);
  return `${n} ${Number(n) === 1 && /s$/.test(u) ? u.slice(0, -1) : u}`;
}
const fieldRuleApplies = (request, fr) => !fr.category || request.category === fr.category;
function fieldRuleValue(request, fr) {
  if (fr.days) {
    const a = request[fr.days.from];
    const b = request[fr.days.to];
    return isIsoDate(a) && isIsoDate(b) ? daysBetween(a, b) : null;
  }
  const v = request[fr.field];
  if (v === "" || v === null || v === void 0) return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
}
function fieldRuleFailure(request, fr) {
  if (!fieldRuleApplies(request, fr)) return null;
  const base = { rule: "field_rule", id: fr.id, label: fr.label };
  const v = fieldRuleValue(request, fr);
  if (v === null) {
    const what = fr.days ? `the ${fr.days.from} or ${fr.days.to} date` : `the ${fr.field} field`;
    return { ...base, code: "missing_field", reason: `${what} is empty, so the ${lower(fr.label)} rule cannot be checked` };
  }
  if (fr.op === "max" && v > fr.limit) {
    return { ...base, code: "over_max", reason: `${lower(fr.label)} is ${withUnit(v, fr.unit)}, over the limit of ${withUnit(fr.limit, fr.unit)}` };
  }
  if (fr.op === "min" && v < fr.limit) {
    return { ...base, code: "under_min", reason: `${lower(fr.label)} is ${withUnit(v, fr.unit)}, under the minimum of ${withUnit(fr.limit, fr.unit)}` };
  }
  return null;
}
const findFieldRule = (policy, id) => (policy?.field_rules ?? []).find((fr) => fr.id === id);
function applyChanges(policy, changes) {
  const next = structuredClone(policy);
  for (const c of changes) {
    if (c.rule === "category_limit") next.category_limit[c.category] = Number(c.to);
    else if (c.rule === "field_rule") {
      const fr = findFieldRule(next, c.id);
      if (!fr) throw new Error(`No rule of your own has the id ${c.id}.`);
      fr.limit = Number(c.to);
    } else next[c.rule] = Number(c.to);
  }
  return next;
}
function describeChange(c, policy = {}) {
  const L = labelsOf(policy);
  switch (c.rule) {
    case "category_limit":
      return `${c.category} limit: ${usdRule(c.from)} to ${usdRule(c.to)}`;
    case "receipt_required_over":
      return `${L.receipt[0].toUpperCase()}${L.receipt.slice(1)} threshold: ${usdRule(c.from)} to ${usdRule(c.to)}`;
    case "submission_window_days":
      return `Submission ${L.window}: ${c.from} to ${c.to} days`;
    // "pre-approval reference" names the document; the threshold is the pre-approval's.
    case "training_preapproval_over":
      return `${referenceCategory(policy)} ${L.reference.replace(/\s+reference$/i, "")} threshold: ${usdRule(c.from)} to ${usdRule(c.to)}`;
    case "field_rule": {
      const fr = findFieldRule(policy, c.id);
      if (!fr) return `${c.id}: ${c.from} to ${c.to}`;
      const scope = fr.category ? ` (${fr.category})` : "";
      return `${fr.label}${scope}, ${fr.op === "max" ? "at most" : "at least"}: ${withUnit(c.from, fr.unit)} to ${withUnit(c.to, fr.unit)}`;
    }
    default:
      return JSON.stringify(c);
  }
}
function touchedCategories(changes, policy) {
  const cats = /* @__PURE__ */ new Set();
  for (const c of changes) {
    if (c.rule === "category_limit") cats.add(c.category);
    else if (c.rule === "training_preapproval_over") cats.add(referenceCategory(policy));
    else if (c.rule === "field_rule" && findFieldRule(policy, c.id)?.category) cats.add(findFieldRule(policy, c.id).category);
    else return null;
  }
  return [...cats];
}
const EXPLAINS = {
  over_limit: /\b(cap|caps|limit|limits|above|over|exceeds?|exceeding|maximum)\b|\$\s?\d/i,
  no_limit: /\b(no limit|not covered|category)\b/i,
  missing_receipt: /\breceipts?\b/i,
  late: /\b(days?|late|window|deadline|submitted|after the)\b/i,
  missing_reference: /\b(pre-?approv\w*|reference|PA)\b/i,
  missing_field: /\b(missing|empty|blank)\b/i,
  // Rules of a desk's own (policy.field_rules): the generic words here, plus
  // the words of the rule's own name, checked in explainsRule below.
  over_max: /\b(cap|caps|limit|limits|above|over|exceeds?|exceeding|maximum|max|more than|too (many|much|long|high)|at most)\b/i,
  under_min: /\b(minimum|min|at least|under|below|less than|fewer than|too (few|short|soon|new|low|young)|not (yet|enough|old enough)|short of)\b/i
};
const STOP = /* @__PURE__ */ new Set(["the", "and", "for", "per", "from", "with", "days", "day", "since", "before", "after"]);
const nameWords = /* @__PURE__ */ new Map();
function namePattern(label) {
  if (!nameWords.has(label)) {
    const words = String(label ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));
    nameWords.set(label, words.length ? new RegExp(`\\b(${words.map((w) => `${w}s?`).join("|")})\\b`, "i") : null);
  }
  return nameWords.get(label);
}
function explainsRule(f, s) {
  if (EXPLAINS[f.code]?.test(s)) return true;
  if (f.rule !== "field_rule") return false;
  return Boolean(namePattern(f.label)?.test(s));
}
const COURTESY = /\b(please|resubmit|thanks|thank you|let us know|reach out|happy to help)\b/i;
const OTHER_REASON = new RegExp("\\b(" + [
  "alcohol\\w*|wine|beer|spirits|bar tab|personal|private|upgrade\\w*|business class|first class|premium|duplicate|already (paid|claimed|reimbursed)|not reimbursable|not a business|gift|family|spouse|entertainment|fine|penalty|tip over",
  "drinks?|cocktails?|bar (bill|charges?)|corporate card|corp card|company (card|amex|credit card)|p-?card|amex|direct(ly)? billed|billed (directly )?to the company|(client|customer|vendor|host) (paid|covered|picked up|settled)|paid by the (client|customer|vendor)|picked up (the|this) (bill|tab|cost)|already (settled|charged|covered|on the)|pay(ing)? twice|paid twice|double payment",
  "wines|beers|booze|liquor|bar (items?|drinks)|billed directw*|direct billw*|footed|(booked|flew|flown|seat) (in )?business|business (seat|fare|cabin)"
].join("|") + ")\\b", "i");
const BARE_REFUSAL = /^(so |sorry,? )?(i |we )?(can't|cannot|can not|won't|unable to) (approve|accept|reimburse|process)( (this|it|this one|as is|this as is))?( for now| at this time)?[,.!]?( sorry[.!]?)?$/i;
const REFUSAL_CUE = /\b(not|isn't|cannot|can't|no longer|outside (the )?policy|won't|unable)\b/i;
function sentences(note) {
  if (!note) return [];
  return String(note).replace(/\r/g, "").split(/(?<=[.!?;])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length > 0);
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function checkNote(note, before, extraTerms = []) {
  const terms = extraTerms.map((t) => String(t).trim()).filter(Boolean);
  const extra = terms.length ? new RegExp(`\\b(${terms.map(escapeRe).join("|")})`, "i") : null;
  const hits = [];
  for (const s of sentences(note)) {
    const stripped = s.replace(/^declined:?\s*/i, "");
    if (!stripped) continue;
    const other = OTHER_REASON.test(stripped) || extra && extra.test(stripped);
    if (other) {
      hits.push({ sentence: s, kind: "other_reason" });
      continue;
    }
    const explains = before.some((f) => explainsRule(f, stripped));
    if (explains) continue;
    if (COURTESY.test(stripped) || BARE_REFUSAL.test(stripped)) continue;
    if (REFUSAL_CUE.test(stripped)) hits.push({ sentence: s, kind: "unclear" });
  }
  return { hold: hits.some((h) => h.kind === "other_reason"), hits };
}
function holdReason(hits) {
  const first = hits.find((h) => h.kind === "other_reason") ?? hits[0];
  return `held for a person: the decline note also says "${first.sentence}"`;
}
const LANES = ["owed", "held", "notOwed", "handled"];
const paidKey = (r) => `${r.requester}|${r.category}|${Number(r.amount)}|${r.expense_date}`;
function paidIndex(all, approved) {
  const idx = /* @__PURE__ */ new Map();
  for (const o of all) {
    if (!isApproved(o, approved)) continue;
    const k = paidKey(o);
    if (!idx.has(k)) idx.set(k, []);
    idx.get(k).push(o);
  }
  return idx;
}
function redecideLanes(all, policy, change, reversal, opts = {}) {
  const refused = opts.refused ?? REFUSED_STATUSES;
  const approved = opts.approved ?? APPROVED_STATUSES;
  const useGuard = opts.guard !== false;
  const after = applyChanges(policy, change.changes);
  const paid = paidIndex(all, approved);
  const rows = [];
  for (const r of all) {
    if (!isRefused(r, refused) || r.key === reversal.key) continue;
    if (reversal.reversed_on && r.submitted >= reversal.reversed_on) continue;
    const before = failures(r, policy);
    const row = { key: r.key, before, after: [] };
    if (r.handled) {
      rows.push({ ...row, lane: "handled", code: "reopened_earlier", reason: `reopened in ${r.handled.batch}${r.handled.on ? ` on ${dateWords$1(r.handled.on)}` : ""}` });
      continue;
    }
    if (change.effective_from && r.submitted < change.effective_from) {
      rows.push({ ...row, lane: "notOwed", code: "before_effective", reason: `submitted ${r.submitted}, before the change applied on ${change.effective_from}` });
      continue;
    }
    if (before.length === 0) {
      rows.push({ ...row, lane: "notOwed", code: "outside_fields", reason: "its fields met the old policy, so it was refused for a reason the fields do not show; see the decline note" });
      continue;
    }
    const now = failures(r, after);
    if (now.length > 0) {
      rows.push({ ...row, after: now, lane: "notOwed", code: "still_refused", reason: `still refused: ${now.map((f) => f.reason).join("; ")}` });
      continue;
    }
    const later = (paid.get(paidKey(r)) ?? []).find((o) => o.key !== r.key && o.submitted >= r.submitted);
    if (later) {
      rows.push({ ...row, lane: "handled", code: "paid_later", reason: `already paid through ${later.key}` });
      continue;
    }
    const owed = { ...row, lane: "owed", code: "meets_updated_policy", reason: `refused because ${before.map((f) => f.reason).join("; ")}; meets the updated policy` };
    if (useGuard) {
      const g = checkNote(r.decline_note, before, opts.guardTerms ?? []);
      if (g.hits.length) owed.guard = g.hits;
      if (g.hold || g.hits.length && opts.holdUnclear) {
        rows.push({ ...owed, lane: "held", code: "note_other_reason", reason: holdReason(g.hits) });
        continue;
      }
    }
    rows.push(owed);
  }
  for (const [key, p] of Object.entries(opts.persons ?? {})) {
    const row = rows.find((x) => x.key === key);
    if (!row) continue;
    if (p.lane === "held" && row.lane === "owed") {
      Object.assign(row, { lane: "held", code: "held_by_person", reason: `held by ${p.by}: ${p.reason}` });
    } else if (p.lane === "owed" && row.lane === "held") {
      Object.assign(row, { lane: "owed", code: "released_by_person", reason: `released by ${p.by}: ${p.reason}` });
    }
  }
  const counts = Object.fromEntries(LANES.map((l) => [l, 0]));
  for (const row of rows) counts[row.lane] += 1;
  return { rows, counts };
}
class ToolInputError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
const bad = (message) => {
  throw new ToolInputError("BAD_INPUT", message);
};
const str = (v) => v === void 0 || v === null ? "" : String(v).trim();
function parseDate(v, name) {
  const s = str(v);
  if (!s) return null;
  if (!isIsoDate(s)) bad(`${name} must be a date like 2026-09-01.`);
  return s;
}
const ruleList = (policy) => [...RULE_KEYS.filter((k) => k !== "field_rule"), ...(policy?.field_rules ?? []).map((fr) => fr.id)].join(", ");
function parseChange(text, policy) {
  let c;
  try {
    c = typeof text === "string" ? JSON.parse(text) : text;
  } catch {
    bad('change must be JSON such as {"rule":"category_limit","category":"Client meals","to":750,"effectiveFrom":"2026-09-01"}.');
  }
  if (!c || typeof c !== "object" || Array.isArray(c)) bad("change must be one JSON object.");
  const own = c.rule === "field_rule" ? findFieldRule(policy, str(c.id)) : findFieldRule(policy, str(c.rule));
  if (c.rule === "field_rule" && !own) bad(`change.id must be one of this desk's own rules: ${(policy.field_rules ?? []).map((fr) => fr.id).join(", ") || "none are set"}.`);
  if (!own && !RULE_KEYS.includes(c.rule)) bad(`change.rule must be one of ${ruleList(policy)}.`);
  const to = Number(c.to);
  if (!Number.isFinite(to) || to < 0) bad(`change.to must be a number${own ? `, in ${own.unit ?? "the rule's own unit"}` : ", in dollars or days"}.`);
  const effective = parseDate(c.effectiveFrom ?? c.effective_from, "change.effectiveFrom");
  if (own) {
    if (own.limit === to) bad(`${own.label} is already ${to}.`);
    return { changes: [{ rule: "field_rule", id: own.id, from: own.limit, to }], effective_from: effective };
  }
  if (c.rule === "category_limit") {
    const cats = Object.keys(policy.category_limit ?? {});
    const cat = cats.find((x) => x.toLowerCase() === str(c.category).toLowerCase());
    if (!cat) bad(`change.category must be one of ${cats.join(", ")}.`);
    const from2 = policy.category_limit[cat];
    if (from2 === to) bad(`The ${cat} limit is already ${to}.`);
    return { changes: [{ rule: c.rule, category: cat, from: from2, to }], effective_from: effective };
  }
  const from = policy[c.rule];
  if (from === to) bad(`${c.rule} is already ${to}.`);
  return { changes: [{ rule: c.rule, from, to }], effective_from: effective };
}
const DEFAULT_COMMENT = "Your request {key} has been reopened under the updated policy: {change}, effective {effectiveFrom}. The team that handles your request will complete it. You do not need to do anything.";
const dateWords = (iso) => {
  if (!iso) return "now";
  const d = /* @__PURE__ */ new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
};
function commentText(template, { key, change, effectiveFrom }) {
  return (template || DEFAULT_COMMENT).replaceAll("{key}", key).replaceAll("{change}", change).replaceAll("{effectiveFrom}", dateWords(effectiveFrom));
}
function listHash(keys) {
  let h = 2166136261;
  for (const c of [...keys].sort().join(",")) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
const LANE_WORDS = { owed: "Now a yes", held: "Needs a person", notOwed: "Not owed", handled: "Already handled" };
const OPTIONS = { guard: true, holdUnclear: true };
function previewRedecision(desk, input) {
  const changeText = typeof input.change === "string" ? input.change : JSON.stringify(input.change);
  const change = parseChange(changeText, desk.policy_v1);
  const asOf = parseDate(input.asOf, "asOf") ?? (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const byKey = new Map(desk.requests.map((r) => [r.key, r]));
  const reversed = typeof input.reversed === "string" && input.reversed.trim() ? input.reversed.trim() : null;
  const cats = touchedCategories(change.changes, desk.policy_v1);
  const inScope = cats ? desk.requests.filter((r) => cats.includes(r.category)) : desk.requests;
  const { rows, counts } = redecideLanes(inScope, desk.policy_v1, change, { key: reversed, reversed_on: asOf }, OPTIONS);
  const sample = (lane) => rows.filter((x) => x.lane === lane).slice(0, 5).map((x) => {
    const r = byKey.get(x.key);
    return { key: r.key, requester: r.requester, category: r.category, amount: Number(r.amount), submitted: r.submitted, reason: x.reason };
  });
  const owed = rows.filter((x) => x.lane === "owed");
  return {
    change: change.changes.map((c) => describeChange(c, desk.policy_v1)).join("; "),
    effectiveFrom: change.effective_from,
    asOf,
    ...reversed ? { reversed } : {},
    lanes: Object.fromEntries(Object.entries(counts).map(([k, v]) => [LANE_WORDS[k] ?? k, v])),
    owedTotal: Math.round(owed.reduce((a, x) => a + Number(byKey.get(x.key).amount), 0) * 100) / 100,
    nowAYes: sample("owed"),
    needsAPerson: sample("held"),
    note: "Preview only; nothing changed. In the Overturned app a person confirms the rule on the reversal before anything is reopened."
  };
}
export {
  DEFAULT_COMMENT,
  commentText,
  dateWords$1 as dateWords,
  describeChange,
  failures,
  listHash,
  parseChange,
  parseDate,
  previewRedecision,
  redecideLanes,
  usd
};
