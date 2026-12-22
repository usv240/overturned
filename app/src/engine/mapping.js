// Reading a request from any desk's own fields (Setup, "Use your own desk").
//
// config.fields maps the engine's names to the desk's Jira field ids:
//   { category, amount, expense_date, submitted, receipt, preapproval_ref }
// category, amount and submitted are required. expense_date falls back to
// submitted. submitted may be the system field "created".
//
// config.fields.extra lists more Jira field ids, the ones the desk's own rules
// (policy.field_rules) read. Each is copied onto the request under its id: a
// number from a number or text field, a 'YYYY-MM-DD' day from a date field.
//
// An unmapped optional field turns its rule off in the safe direction: with no
// receipt field every request counts as having a receipt, so the receipt rule
// can never move a request into "Now a yes". The decline-note guard still runs.
//
// Pure: no Forge imports, shared with the tests.

export const ROLES = ['category', 'amount', 'expense_date', 'submitted', 'receipt', 'preapproval_ref'];
export const REQUIRED_ROLES = ['category', 'amount', 'submitted'];

/** The plain value of a Jira field: options, numbers, dates, text, arrays, ADF. */
export function plain(v) {
  if (v == null) return null;
  if (Array.isArray(v)) return v.length ? plain(v[0]) : null;
  if (typeof v === 'object') {
    if ('value' in v) return v.value;
    if ('name' in v) return v.name;
    if (v.type === 'doc') return adfToText(v);
    return null;
  }
  return v;
}

function adfToText(node) {
  if (!node) return '';
  if (node.type === 'text') return node.text ?? '';
  return (node.content ?? []).map(adfToText).join(node.type === 'paragraph' ? '' : ' ').trim();
}

/** 'YYYY-MM-DD' from a date, a datetime, or a Date-parsable string; else null. */
export function isoDay(v) {
  const s = plain(v);
  if (s == null || s === '') return null;
  if (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
}

/** A number from a number field or a text field such as "$1,204.50"; else null. */
export function money(v) {
  const s = plain(v);
  if (s == null || s === '') return null;
  if (typeof s === 'number') return s;
  const n = Number(String(s).replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) && /\d/.test(String(s)) ? n : null;
}

/** The yes-value for receipts: the configured text, or a true checkbox. */
function hasReceipt(v, yes) {
  if (v === true) return true;
  if (Array.isArray(v)) return v.some((x) => String(plain(x)).toLowerCase() === String(yes).toLowerCase());
  const s = plain(v);
  return s != null && String(s).trim().toLowerCase() === String(yes ?? 'Yes').trim().toLowerCase();
}

/** An extra field's value: a day for dates, a number otherwise, else null. */
export function extraValue(v) {
  const s = plain(v);
  if (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s.trim())) return isoDay(s.trim());
  return money(v);
}

/** The extra field ids a mapping reads, from config.fields.extra. */
export const extraIds = (map) => (Array.isArray(map?.extra) ? map.extra.filter((x) => typeof x === 'string' && x) : []);

/** The extra field ids a set of field rules reads. */
export const fieldRuleReads = (rules) => [...new Set((rules ?? []).flatMap((fr) => (fr.days ? [fr.days.from, fr.days.to] : [fr.field])).filter(Boolean))];

/**
 * The engine's request from one issue's fields. `fields` is issue.fields from
 * the Jira REST API; `map` is config.fields; `values` is config.values.
 */
export function toEngineRequest(key, status, fields, map, values = {}) {
  const f = map ?? {};
  const submitted = isoDay(fields[f.submitted]);
  return {
    key,
    status,
    category: plain(fields[f.category]) ?? null,
    amount: money(fields[f.amount]),
    expense_date: f.expense_date ? isoDay(fields[f.expense_date]) : submitted,
    submitted,
    receipt: f.receipt ? (hasReceipt(fields[f.receipt], values.receiptYes ?? 'Yes') ? 'Yes' : 'No') : 'Yes',
    preapproval_ref: f.preapproval_ref ? (plain(fields[f.preapproval_ref]) ?? '') : 'not checked',
    ...Object.fromEntries(extraIds(f).map((id) => [id, extraValue(fields[id])])),
  };
}

/** Field ids to request from Jira for a mapping. */
export function fieldIds(map) {
  return [...new Set([...ROLES.map((r) => map?.[r]), ...extraIds(map)].filter(Boolean))];
}

/** Problems with a mapping before it is saved, written for a person. */
export function mappingProblems(m) {
  const out = [];
  if (!m?.projectKey) out.push('Choose the service project.');
  for (const r of REQUIRED_ROLES) if (!m?.fields?.[r]) out.push(`Choose the ${ROLE_WORDS[r]} field.`);
  if (!m?.statuses?.refused?.length) out.push('Choose at least one status that means refused.');
  if (!m?.statuses?.approved?.length) out.push('Choose at least one status that means approved.');
  if (!m?.statuses?.redress) out.push('Choose the status reopened requests move to.');
  const both = (m?.statuses?.refused ?? []).filter((s) => (m?.statuses?.approved ?? []).includes(s));
  if (both.length) out.push(`${both.join(', ')} cannot mean both refused and approved.`);
  return out;
}

export const ROLE_WORDS = {
  category: 'category',
  amount: 'amount',
  expense_date: 'expense date',
  submitted: 'submitted on',
  receipt: 'receipt',
  preapproval_ref: 'pre-approval reference',
};

/**
 * What a sample of mapped requests says: how many the engine can check, the
 * categories seen, and which fields came back empty most often.
 */
export function sampleSummary(requests) {
  const empty = Object.fromEntries(['category', 'amount', 'submitted'].map((k) => [k, 0]));
  const cats = new Map();
  let complete = 0;
  for (const r of requests) {
    let ok = true;
    if (!r.category) { empty.category += 1; ok = false; } else cats.set(r.category, (cats.get(r.category) ?? 0) + 1);
    if (r.amount == null) { empty.amount += 1; ok = false; }
    if (!r.submitted) { empty.submitted += 1; ok = false; }
    if (ok) complete += 1;
  }
  return {
    read: requests.length,
    complete,
    categories: [...cats.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n })),
    empty,
  };
}

/**
 * Words this desk uses for reasons other than a field rule ("contractor",
 * "lease"), for the decline-note guard (config.guard.extraOtherReasonTerms).
 * Text with commas or new lines, or a list. Each 2 to 40 characters, at most 40.
 */
export function cleanGuardTerms(v) {
  const list = Array.isArray(v) ? v : String(v ?? '').split(/[,\n]+/);
  const out = [...new Set(list.map((t) => String(t).trim().toLowerCase()).filter(Boolean))];
  const bad = out.filter((t) => t.length < 2 || t.length > 40);
  if (bad.length) throw new Error(`Each word for another reason needs 2 to 40 characters: ${bad.join(', ')}.`);
  if (out.length > 40) throw new Error('List at most 40 words for other reasons.');
  return out;
}
