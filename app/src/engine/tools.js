// Input checks for the Rovo actions and MCP tools (DESIGN.md 9.3). Pure code:
// the same checks run for Rovo chat, for an external MCP client and for the
// live call on the Developers screen, so all three answer the same way.
//
// Rovo passes every input as a string, number, integer or boolean. Rich input
// (a rule change) arrives as a JSON string and is parsed here. Every function
// throws ToolInputError with a code a calling agent can act on.
import { RULE_KEYS, referenceCategory, findFieldRule } from './policy.js';
import { isIsoDate } from './format.js';

export class ToolInputError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const bad = (message) => { throw new ToolInputError('BAD_INPUT', message); };
const str = (v) => (v === undefined || v === null ? '' : String(v).trim());

/** An optional ISO date (YYYY-MM-DD), or null. */
export function parseDate(v, name) {
  const s = str(v);
  if (!s) return null;
  if (!isIsoDate(s)) bad(`${name} must be a date like 2026-09-01.`);
  return s;
}

/** An optional whole number between 1 and max, or the default. */
export function parseLimit(v, def = 25, max = 50) {
  const s = str(v);
  if (!s) return def;
  const n = Number(s);
  if (!Number.isInteger(n) || n < 1) bad(`limit must be a whole number from 1 to ${max}.`);
  return Math.min(n, max);
}

/** A request key on the configured project, upper-cased. */
export function parseKey(v, projectKey, name = 'key') {
  const s = str(v).toUpperCase();
  if (!s) bad(`${name} is required, for example ${projectKey}-27.`);
  if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(s)) bad(`${name} must be a request key such as ${projectKey}-27.`);
  if (!s.startsWith(`${projectKey}-`)) throw new ToolInputError('NOT_FOUND', `${s} is not on the ${projectKey} desk that Overturned reads.`);
  return s;
}

/** A batch id (B-2) or "latest". */
export function parseBatchId(v) {
  const s = str(v).toUpperCase();
  if (!s || s === 'LATEST') return 'latest';
  if (!/^B-\d+$/.test(s)) bad('batch must be a batch id such as B-2, or "latest".');
  return s;
}

// Plain words a person may use for each rule, checked in this order.
const RULE_WORDS = [
  ['submission_window_days', /\b(window|late|days?|submission|submitted)\b/i],
  ['receipt_required_over', /\breceipts?\b/i],
  ['training_preapproval_over', /\b(pre-?approval|reference|training)\b/i],
  ['category_limit', /\b(limit|cap|over|amount|maximum|max)\b/i],
];

/**
 * Reads a rule from an id ("category_limit") or plain words ("meals limit").
 * A category named in the words or in `category` narrows a category limit.
 * @returns { rule, category|null }
 */
export function matchRule(words, category, policy) {
  const w = str(words);
  if (!w) bad('rule is required: a rule id such as category_limit, or plain words such as "client meals limit".');
  const own = matchFieldRule(w, policy);
  if (own) return { rule: 'field_rule', id: own.id, category: own.category ?? null };
  const cats = Object.keys(policy.category_limit ?? {});
  const named = str(category) || cats.find((c) => w.toLowerCase().includes(c.toLowerCase()))
    || cats.find((c) => c.toLowerCase().split(/\s+/).some((part) => part.length > 3 && w.toLowerCase().includes(part)));
  const cat = named ? cats.find((c) => c.toLowerCase() === String(named).toLowerCase()) : null;
  if (str(category) && !cat) bad(`"${category}" is not a category on this desk. Categories: ${cats.join(', ')}.`);
  const byId = RULE_KEYS.find((k) => k === w.toLowerCase());
  const rule = byId ?? RULE_WORDS.find(([, re]) => re.test(w))?.[0] ?? (cat ? 'category_limit' : null);
  if (!rule) bad(`No rule matches "${w}". Rules: ${ruleList(policy)}.`);
  if (rule === 'training_preapproval_over') return { rule, category: referenceCategory(policy) };
  return { rule, category: rule === 'category_limit' ? cat : null };
}

// The rule ids a person or agent can name on this desk.
const ruleList = (policy) => [...RULE_KEYS.filter((k) => k !== 'field_rule'), ...(policy?.field_rules ?? []).map((fr) => fr.id)].join(', ');

/**
 * A rule of the desk's own by its id ("device_age"), or by plain words that
 * contain every word of its name ("device age rule", "the Device Age minimum").
 */
export function matchFieldRule(words, policy) {
  const list = policy?.field_rules ?? [];
  if (!list.length) return null;
  const w = str(words).toLowerCase();
  const byId = list.find((fr) => fr.id === w);
  if (byId) return byId;
  const tokens = new Set(w.split(/[^a-z0-9]+/).filter(Boolean));
  return list.find((fr) => {
    const name = fr.label.toLowerCase().split(/[^a-z0-9]+/).filter((x) => x.length > 2);
    return name.length > 0 && name.every((x) => tokens.has(x) || tokens.has(`${x}s`));
  }) ?? null;
}

/**
 * A rule change from JSON text, checked against the current policy.
 * Accepts {"rule","category","to","effectiveFrom"} (effective_from also works).
 * @returns { changes: [{ rule, category?, from, to }], effective_from }
 */
export function parseChange(text, policy) {
  let c;
  try { c = typeof text === 'string' ? JSON.parse(text) : text; } catch { bad('change must be JSON such as {"rule":"category_limit","category":"Client meals","to":750,"effectiveFrom":"2026-09-01"}.'); }
  if (!c || typeof c !== 'object' || Array.isArray(c)) bad('change must be one JSON object.');
  // A rule of the desk's own may be named by its id: {"rule":"device_age","to":30}.
  const own = c.rule === 'field_rule' ? findFieldRule(policy, str(c.id)) : findFieldRule(policy, str(c.rule));
  if (c.rule === 'field_rule' && !own) bad(`change.id must be one of this desk's own rules: ${(policy.field_rules ?? []).map((fr) => fr.id).join(', ') || 'none are set'}.`);
  if (!own && !RULE_KEYS.includes(c.rule)) bad(`change.rule must be one of ${ruleList(policy)}.`);
  const to = Number(c.to);
  if (!Number.isFinite(to) || to < 0) bad(`change.to must be a number${own ? `, in ${own.unit ?? 'the rule\'s own unit'}` : ', in dollars or days'}.`);
  const effective = parseDate(c.effectiveFrom ?? c.effective_from, 'change.effectiveFrom');
  if (own) {
    if (own.limit === to) bad(`${own.label} is already ${to}.`);
    return { changes: [{ rule: 'field_rule', id: own.id, from: own.limit, to }], effective_from: effective };
  }
  if (c.rule === 'category_limit') {
    const cats = Object.keys(policy.category_limit ?? {});
    const cat = cats.find((x) => x.toLowerCase() === str(c.category).toLowerCase());
    if (!cat) bad(`change.category must be one of ${cats.join(', ')}.`);
    const from = policy.category_limit[cat];
    if (from === to) bad(`The ${cat} limit is already ${to}.`);
    return { changes: [{ rule: c.rule, category: cat, from, to }], effective_from: effective };
  }
  const from = policy[c.rule];
  if (from === to) bad(`${c.rule} is already ${to}.`);
  return { changes: [{ rule: c.rule, from, to }], effective_from: effective };
}

/** Hearing note inputs: stance, text (1,200 characters at most) and hold keys. */
export function parseHearingNote({ stance, text, holdKeys }, projectKey) {
  const st = str(stance).toLowerCase();
  if (!['for', 'against', 'conclusion'].includes(st)) bad('stance must be for, against or conclusion.');
  const t = str(text);
  if (!t) bad('text is required.');
  if (t.length > 1200) bad(`text is ${t.length} characters; the most is 1,200.`);
  const keys = str(holdKeys) ? [...new Set(str(holdKeys).split(/[\s,]+/).filter(Boolean).map((k) => k.toUpperCase()))] : [];
  const valid = keys.filter((k) => new RegExp(`^${projectKey}-\\d+$`).test(k));
  return { stance: st, text: t, holdKeys: valid, invalidKeys: keys.filter((k) => !valid.includes(k)) };
}

/** Trims a list to n and says whether more were left out. */
export const firstN = (list, n) => ({ rows: list.slice(0, n), more: list.length > n });
