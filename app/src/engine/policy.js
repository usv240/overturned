// Policy rules over a request's own form fields, and the checks that decide
// whether a request meets them. Pure functions: no Forge calls, so the same
// code runs in the app, in the browser sandbox, on the public site and in the
// offline measurement (scripts/measure.mjs).
//
// A policy is a plain object:
// {
//   category_limit: { "Client meals": 500, ... },   // limit per category
//   receipt_required_over: 25,                     // receipt needed above this amount
//   submission_window_days: 60,                    // days from expense to submission
//   training_preapproval_over: 1000,               // reference needed above this amount ...
//   preapproval_category: "Training",              // ... in this category (default Training)
//   labels: { receipt, reference, window },        // optional wording for other desks
//   field_rules: [ ... ]                           // optional rules on any field, below
// }
//
// A field rule is a written threshold on one of the desk's own fields, for
// rules the four above cannot express (hotel nights, device age, notice given):
// {
//   id: "device_age",                 // letters, digits and _; unique in the policy
//   label: "Device age",              // how a person names it
//   field: "device_age_months",       // the request field holding a number, or ...
//   days: { from: "a", to: "b" },     // ... the days from one date field to another
//   op: "min" | "max",                // the value must be at least / at most the limit
//   limit: 36,
//   unit: "months",                   // "dollars", "days", or any plural word
//   category: "Laptop refresh"        // optional: the rule applies to this category only
// }
import { usd, usdRule, daysBetween, isIsoDate } from './format.js';

// The rule keys a proposal may change. Anything else is rejected.
export const RULE_KEYS = [
  'category_limit',
  'receipt_required_over',
  'submission_window_days',
  'training_preapproval_over',
  'field_rule',
];

const DEFAULT_LABELS = {
  receipt: 'receipt',
  reference: 'pre-approval reference',
  window: 'window',
};

export const labelsOf = (policy) => ({ ...DEFAULT_LABELS, ...(policy.labels ?? {}) });
export const referenceCategory = (policy) => policy.preapproval_category ?? 'Training';

// Is this request's status a refusal? An approval? Configurable per desk.
export const REFUSED_STATUSES = ['Declined', 'Refused', 'Rejected'];
export const APPROVED_STATUSES = ['Approved'];
export const isRefused = (r, refused = REFUSED_STATUSES) => refused.includes(r.status);
export const isApproved = (r, approved = APPROVED_STATUSES) => approved.includes(r.status);

// The fields a request needs for the rules to be checked at all.
function missingFields(request) {
  const out = [];
  if (!request.category) out.push('category');
  if (!Number.isFinite(Number(request.amount)) || request.amount === '' || request.amount === null) out.push('amount');
  if (!isIsoDate(request.expense_date)) out.push('expense date');
  if (!isIsoDate(request.submitted)) out.push('submitted on');
  return out;
}

// Every field-based rule a request breaks under a policy, each with a code and
// a reason written for a person. Never throws on bad data: a missing field is
// itself a reason.
export function failures(request, policy) {
  const missing = missingFields(request);
  if (missing.length) {
    return missing.map((f) => ({ rule: 'fields', code: 'missing_field', reason: `the ${f} field is empty` }));
  }
  const L = labelsOf(policy);
  const amount = Number(request.amount);
  const out = [];

  const limit = policy.category_limit?.[request.category];
  if (limit === undefined) {
    out.push({ rule: 'category_limit', code: 'no_limit', reason: `no limit is set for "${request.category}"` });
  } else if (amount > limit) {
    out.push({ rule: 'category_limit', code: 'over_limit', reason: `${usd(amount)} is over the ${usd(limit)} ${request.category.toLowerCase()} limit` });
  }

  if (amount > policy.receipt_required_over && request.receipt !== 'Yes') {
    out.push({ rule: 'receipt_required_over', code: 'missing_receipt', reason: `no ${L.receipt} on an expense over ${usd(policy.receipt_required_over)}` });
  }

  const lag = daysBetween(request.expense_date, request.submitted);
  if (lag > policy.submission_window_days) {
    out.push({ rule: 'submission_window_days', code: 'late', reason: `submitted ${lag} days after the expense; the ${L.window} is ${policy.submission_window_days}` });
  }

  const refCat = referenceCategory(policy);
  if (request.category === refCat
      && amount > policy.training_preapproval_over
      && !request.preapproval_ref) {
    out.push({ rule: 'training_preapproval_over', code: 'missing_reference', reason: `${refCat.toLowerCase()} over ${usd(policy.training_preapproval_over)} without a ${L.reference}` });
  }
  for (const fr of policy.field_rules ?? []) {
    const f = fieldRuleFailure(request, fr);
    if (f) out.push(f);
  }
  return out;
}

// ---- field rules ------------------------------------------------------------

const lower = (s) => (s ? s[0].toLowerCase() + s.slice(1) : s);

/** "4 nights", "1 night", "$640.00" or "36 months" for a field rule's value. */
export function withUnit(n, unit) {
  if (unit === 'dollars') return usdRule(n);
  const u = String(unit ?? '').trim();
  if (!u) return String(n);
  return `${n} ${Number(n) === 1 && /s$/.test(u) ? u.slice(0, -1) : u}`;
}

/** Does this field rule apply to this request at all? */
export const fieldRuleApplies = (request, fr) => !fr.category || request.category === fr.category;

/** The number a field rule checks on a request, or null when it cannot be read. */
export function fieldRuleValue(request, fr) {
  if (fr.days) {
    const a = request[fr.days.from];
    const b = request[fr.days.to];
    return isIsoDate(a) && isIsoDate(b) ? daysBetween(a, b) : null;
  }
  const v = request[fr.field];
  if (v === '' || v === null || v === undefined) return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}

/**
 * The failure a field rule gives a request, or null when it passes or does not
 * apply. An empty value is itself a failure that no change can clear, so a
 * request the rule cannot be checked on never moves into "Now a yes".
 */
export function fieldRuleFailure(request, fr) {
  if (!fieldRuleApplies(request, fr)) return null;
  const base = { rule: 'field_rule', id: fr.id, label: fr.label };
  const v = fieldRuleValue(request, fr);
  if (v === null) {
    const what = fr.days ? `the ${fr.days.from} or ${fr.days.to} date` : `the ${fr.field} field`;
    return { ...base, code: 'missing_field', reason: `${what} is empty, so the ${lower(fr.label)} rule cannot be checked` };
  }
  if (fr.op === 'max' && v > fr.limit) {
    return { ...base, code: 'over_max', reason: `${lower(fr.label)} is ${withUnit(v, fr.unit)}, over the limit of ${withUnit(fr.limit, fr.unit)}` };
  }
  if (fr.op === 'min' && v < fr.limit) {
    return { ...base, code: 'under_min', reason: `${lower(fr.label)} is ${withUnit(v, fr.unit)}, under the minimum of ${withUnit(fr.limit, fr.unit)}` };
  }
  return null;
}

export const findFieldRule = (policy, id) => (policy?.field_rules ?? []).find((fr) => fr.id === id);

const ID_RE = /^[a-z][a-z0-9_]{0,39}$/;

/** A rule id from a label: "Device age" -> "device_age". */
export const fieldRuleId = (label) => String(label ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'r_$1').slice(0, 40) || 'rule';

/**
 * Problems with a list of field rules, written for a person. `fields` is the
 * list of request fields the desk has, when known; then every field a rule
 * reads must be on it.
 */
export function fieldRuleProblems(list, fields = null) {
  const out = [];
  const seen = new Set();
  for (const fr of list ?? []) {
    const name = String(fr?.label ?? '').trim() || 'A rule';
    if (!String(fr?.label ?? '').trim()) out.push('Every rule of your own needs a name.');
    if (!ID_RE.test(String(fr?.id ?? ''))) out.push(`${name}: the id must start with a letter and use only a-z, 0-9 and _.`);
    if (seen.has(fr?.id)) out.push(`${name}: two rules share the id ${fr.id}.`);
    seen.add(fr?.id);
    if (!['min', 'max'].includes(fr?.op)) out.push(`${name}: choose at most or at least.`);
    if (!Number.isFinite(Number(fr?.limit)) || fr?.limit === '' || fr?.limit === null) out.push(`${name}: the limit needs a number.`);
    const reads = fr?.days ? [fr.days.from, fr.days.to] : [fr?.field];
    if (reads.some((x) => !x)) out.push(`${name}: choose the ${fr?.days ? 'two date fields' : 'field'} it reads.`);
    else if (fr?.days && fr.days.from === fr.days.to) out.push(`${name}: the two date fields must differ.`);
    else if (fields) for (const x of reads) if (!fields.includes(x)) out.push(`${name}: ${x} is not a field on this desk.`);
  }
  return out;
}

export const MAX_FIELD_RULES = 5;

/**
 * A desk's own rules, checked for saving: at most five, each reading a field
 * the desk has (when `fields` is known), each category one the policy limits.
 * Returns { field_rules } or {} for none; throws with every problem at once.
 */
export function cleanFieldRules(list, categories, fields = null) {
  if (!Array.isArray(list) || !list.length) return {};
  if (list.length > MAX_FIELD_RULES) throw new Error(`A desk can have at most ${MAX_FIELD_RULES} rules of its own.`);
  const problems = fieldRuleProblems(list, fields);
  for (const fr of list) if (fr?.category && !categories.includes(fr.category)) problems.push(`${fr.label}: ${fr.category} has no limit in this policy, so the rule would never apply.`);
  if (problems.length) throw new Error(problems.join(' '));
  return { field_rules: list.map(cleanFieldRule) };
}

/** A field rule cleaned to its stored shape, numbers as numbers. */
export function cleanFieldRule(fr) {
  return {
    id: String(fr.id), label: String(fr.label).trim(),
    ...(fr.days ? { days: { from: String(fr.days.from), to: String(fr.days.to) } } : { field: String(fr.field) }),
    op: fr.op, limit: Number(fr.limit),
    ...(String(fr.unit ?? '').trim() ? { unit: String(fr.unit).trim() } : {}),
    ...(fr.category ? { category: String(fr.category) } : {}),
  };
}

// The current value of one change's rule in a policy.
export function currentValue(policy, change) {
  if (change.rule === 'field_rule') return findFieldRule(policy, change.id)?.limit;
  return change.rule === 'category_limit' ? policy.category_limit?.[change.category] : policy[change.rule];
}

// A copy of the policy with the proposed changes applied.
export function applyChanges(policy, changes) {
  const next = structuredClone(policy);
  for (const c of changes) {
    if (c.rule === 'category_limit') next.category_limit[c.category] = Number(c.to);
    else if (c.rule === 'field_rule') {
      const fr = findFieldRule(next, c.id);
      if (!fr) throw new Error(`No rule of your own has the id ${c.id}.`);
      fr.limit = Number(c.to);
    } else next[c.rule] = Number(c.to);
  }
  return next;
}

// A short description of one change, for the screen, Rovo and the requester's
// comment: "Client meals limit: $500 to $750", "Receipt threshold: $25 to $50",
// "Training pre-approval threshold: $1,000 to $1,500". Each names the rule as a
// noun, then the old and new values.
export function describeChange(c, policy = {}) {
  const L = labelsOf(policy);
  switch (c.rule) {
    case 'category_limit': return `${c.category} limit: ${usdRule(c.from)} to ${usdRule(c.to)}`;
    case 'receipt_required_over': return `${L.receipt[0].toUpperCase()}${L.receipt.slice(1)} threshold: ${usdRule(c.from)} to ${usdRule(c.to)}`;
    case 'submission_window_days': return `Submission ${L.window}: ${c.from} to ${c.to} days`;
    // "pre-approval reference" names the document; the threshold is the pre-approval's.
    case 'training_preapproval_over': return `${referenceCategory(policy)} ${L.reference.replace(/\s+reference$/i, '')} threshold: ${usdRule(c.from)} to ${usdRule(c.to)}`;
    case 'field_rule': {
      const fr = findFieldRule(policy, c.id);
      if (!fr) return `${c.id}: ${c.from} to ${c.to}`;
      const scope = fr.category ? ` (${fr.category})` : '';
      return `${fr.label}${scope}, ${fr.op === 'max' ? 'at most' : 'at least'}: ${withUnit(c.from, fr.unit)} to ${withUnit(c.to, fr.unit)}`;
    }
    default: return JSON.stringify(c);
  }
}

// Which failure codes a change to this rule can clear.
export const CODES_BY_RULE = {
  category_limit: ['over_limit'],
  receipt_required_over: ['missing_receipt'],
  submission_window_days: ['late'],
  training_preapproval_over: ['missing_reference'],
  field_rule: ['over_max', 'under_min'],
};

/** The categories a change can touch, or null when it can touch any request. */
export function touchedCategories(changes, policy) {
  const cats = new Set();
  for (const c of changes) {
    if (c.rule === 'category_limit') cats.add(c.category);
    else if (c.rule === 'training_preapproval_over') cats.add(referenceCategory(policy));
    else if (c.rule === 'field_rule' && findFieldRule(policy, c.id)?.category) cats.add(findFieldRule(policy, c.id).category);
    else return null; // window, receipt and unscoped rules of the desk's own apply to every category
  }
  return [...cats];
}
